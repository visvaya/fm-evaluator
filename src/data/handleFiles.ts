// Phase 5E: handleFiles + file management migrated from app/main.js
import { IMPORT_LIMITS } from '../config/importLimits';
import { t, getCurrentLanguage } from '../lib/i18nBridge';
import {
  addPendingImportNotices,
  dropPendingImportNotices,
  dropPendingRetriesOf
} from '../lib/importNotices';
import { continueImportFlowProcessing } from '../lib/legacyActionBridge';
import { useTableStore } from '../store/useTableStore';
import {
  getExistingFileStackNames,
  getFileStackItems,
  shouldAppendToFileStack
} from '../ui/fileStackRuntime';

import { processor } from './dataProcessor';
import { filesWithCutCells } from './importedCellText';
import {
  applyPostImportLanguageDecision,
  continueImportAfterParsing,
  getDominantDetectedLanguage,
  prepareImportedFiles,
  recordImportedFilesMetadata,
  processImportedFilesBatch,
  resolvePostImportLanguageDecision
} from './importRuntime';

import type { FileMetaHelper } from '../uploadMeta';

function setLanguage(lang: string) {
  return (window as any).setLanguage?.(lang);
}
function showLanguageChoiceModal(detected: string, current: string) {
  return (window as any).showLanguageChoiceModal?.(detected, current);
}
function addAudit(event: string, data?: Record<string, unknown>, level?: string): void {
  (window as any).addAudit?.(event, data, level);
}

function auditCutCells(importedNames: ReadonlySet<string>): void {
  for (const { cutCells, name } of filesWithCutCells(processor.fileStack)) {
    if (importedNames.has(name)) {
      addAudit(
        'file_cells_cut',
        { columns: cutCells, limitChars: IMPORT_LIMITS.cellTextLengthChars, name },
        'warn'
      );
    }
  }
}

// Duplicates are judged against the files still loaded, so a removed file can be imported again.
function loadedFiles(): File[] {
  return getFileStackItems<{ file?: File | null }>(processor).flatMap((entry) =>
    entry.file ? [entry.file] : []
  );
}

const FILE_SIZE_LIMIT_MIB = Math.round(IMPORT_LIMITS.importFileSizeBytes / (1024 * 1024));

// Names of files whose import is still running (for example waiting for a format choice). A second
// selection of the same file counts as a duplicate until the first import ends.
const fileNamesInImport = new Set<string>();
// Parsing is serialized: two overlapping batches would each decide from a stack the other is about to
// change, and the second would replace the first one's players. Refusals are still reported at once.
let parseQueue: Promise<unknown> = Promise.resolve();

/** Checks a name against loaded and running imports and claims it for this run when it is free. */
function isNameDuplicateOrClaim(
  name: string,
  loadedNames: ReadonlySet<string | undefined>,
  claimedNames: string[]
): boolean {
  if (loadedNames.has(name) || fileNamesInImport.has(name)) return true;
  fileNamesInImport.add(name);
  claimedNames.push(name);
  return false;
}

/** Frees a name this run claimed for a file it then refused, so another file of that name can pass. */
function releaseNameClaim(name: string, claimedNames: string[]): void {
  const index = claimedNames.indexOf(name);
  if (index === -1) return;
  claimedNames.splice(index, 1);
  fileNamesInImport.delete(name);
}

/**
 * Of the files refused by name, those whose content no loaded or running import holds: only they can
 * be retried without loading the same players twice. A file that cannot be checked is left out.
 */
async function withNewContent(files: readonly File[], metaHelper: FileMetaHelper): Promise<File[]> {
  // Without hashing every file would look new.
  if (!crypto.subtle) return [];
  const verdicts = await Promise.all(
    files.map(async (file) => {
      try {
        return !(await metaHelper.isDuplicateOrClaim(file, loadedFiles));
      } catch (error) {
        console.warn('[FileMeta] Duplicate check failed', error);
        return false;
      }
    })
  );
  // Claimed only so that two copies of one content do not both pass. A refused file claimed nothing
  // here: a claim under it belongs to another run.
  const fresh = files.filter((_file, index) => verdicts[index]);
  fresh.forEach((file) => metaHelper.releaseClaim(file));
  return fresh;
}

/** Imports again the files of the status that offers the retry. */
export function retryFailedFiles() {
  const { retryFiles } = useTableStore.getState().importStatus;
  if (retryFiles) void handleFiles([...retryFiles], true);
}

export async function handleFiles(files: FileList | File[] | null, force = false) {
  // Copied now: the caller may reset the input that owns a live FileList while this run is waiting.
  const selected = [...(files ?? [])];
  if (selected.length === 0) return;
  addAudit('files_processing_started', { count: selected.length }, 'info');

  const loadingOverlay = document.querySelector('#loading-overlay');
  let processedCount = 0;
  const errors: string[] = [];
  const refusalMessages: string[] = [];
  const nameRefusals: { file: File; message: string }[] = [];
  const retryableRefusals: string[] = [];
  let retryableErrors: string[] = [];
  const failedFiles: File[] = [];
  const claimedFileNames: string[] = [];
  const metaHelper =
    (window as unknown as { fileMetaHelper?: FileMetaHelper }).fileMetaHelper ?? null;
  let admittedFiles: File[] = [];
  let noticesAdded = false;

  const updateUIState = (kind: 'error' | 'info' | 'processing', message: string) => {
    if (kind === 'error') {
      useTableStore.getState().setImportStatus({
        canRetry: failedFiles.length > 0,
        ...(failedFiles.length > 0 && { retryFiles: [...failedFiles] }),
        details: message ? message.split('<br>') : [],
        kind,
        message: 'Import completed with errors.'
      });
      return;
    }

    useTableStore.getState().setImportStatus({ canRetry: false, details: [], kind, message });
  };

  try {
    // Check for duplicate files (name + content hash when available)
    const existingFileNames = getExistingFileStackNames(processor);
    const preflight = await prepareImportedFiles({
      files: selected,
      force,
      isKnownDuplicateHash: metaHelper
        ? (file) => metaHelper.isDuplicateOrClaim(file, loadedFiles)
        : undefined,
      isKnownDuplicateName: (file) =>
        isNameDuplicateOrClaim(file.name, existingFileNames, claimedFileNames),
      onDuplicateHashCheckFailed: (file, error) => {
        console.warn('[FileMeta] Duplicate check failed', error);
        addAudit('file_duplicate_check_failed', { error: String(error), name: file.name }, 'warn');
      },
      onFileRejected: (file, reason) => {
        if (reason === 'file-too-large') {
          const message = t('import_file_too_large', 'ui', {
            file: file.name,
            limit: FILE_SIZE_LIMIT_MIB
          });
          // Carry the refusal into the batch result so a mixed selection still reports it.
          errors.push(message);
          refusalMessages.push(message);
          updateUIState('error', refusalMessages.join('<br>'));
          addAudit(
            'file_too_large',
            { limitBytes: IMPORT_LIMITS.importFileSizeBytes, name: file.name, size: file.size },
            'warn'
          );
          return;
        }

        const duplicateMessages = {
          'duplicate-hash': `Plik "${file.name}" (hash) został już wczytany. Pominięto duplikat.`,
          'duplicate-name': `Plik "${file.name}" został już wczytany. Pominięto duplikat.`
        } as const;
        const duplicateAuditEvents = {
          'duplicate-hash': 'file_duplicate_hash',
          'duplicate-name': 'file_duplicate_name'
        } as const;

        if (reason === 'duplicate-hash') releaseNameClaim(file.name, claimedFileNames);
        if (reason === 'duplicate-name')
          nameRefusals.push({ file, message: duplicateMessages[reason] });
        refusalMessages.push(duplicateMessages[reason]);
        updateUIState('error', refusalMessages.join('<br>'));
        addAudit(duplicateAuditEvents[reason], { name: file.name }, 'warn');
      }
    });
    const newFiles = preflight.newFiles;
    admittedFiles = newFiles;
    if (metaHelper && nameRefusals.length > 0) {
      const retryable = await withNewContent(
        nameRefusals.map(({ file }) => file),
        metaHelper
      );
      failedFiles.push(...retryable);
      retryableRefusals.push(
        ...nameRefusals.filter(({ file }) => retryable.includes(file)).map(({ message }) => message)
      );
      // Posted again, now that the retry is known.
      updateUIState('error', refusalMessages.join('<br>'));
    }
    // Every file was refused; the status set by the refusals stays.
    if (newFiles.length === 0) return;

    const plural =
      newFiles.length === 1 ? '' : (getCurrentLanguage() || 'en') === 'pl' ? 'ów' : 's';
    updateUIState('processing', t('processing_files', 'ui', { count: newFiles.length, plural }));
    if (loadingOverlay) (loadingOverlay as HTMLElement).style.display = 'flex';

    // Helper function to update status with progress
    const updateStatus = (message, currentFile = null, totalFiles = null) => {
      let statusMsg = message;
      if (currentFile !== null && totalFiles !== null && totalFiles > 1) {
        statusMsg = `[${currentFile}/${totalFiles}] ${message}`;
      }
      updateUIState('processing', statusMsg);
    };

    const batch = parseQueue.then(async () => {
      // "Apply to all" and the detected languages belong to this batch only.
      processor.forgetBulkFormatSettings();
      processor.detectedFileLanguages = [];
      const result = await processImportedFilesBatch({
        files: newFiles,
        onParseError: (file, error) => {
          console.error('[handleFiles] Error processing file:', file.name, error);
          addAudit('file_parse_error', { error: String(error), name: file.name }, 'error');
        },
        onReadError: (file) => {
          console.error(`[handleFiles] FileReader error for ${file.name}`);
          addAudit('file_read_error', { name: file.name }, 'error');
        },
        onStatus: updateStatus,
        parseHTML: processor.parseHTML.bind(processor),
        shouldAppendAtIndex: (index) => shouldAppendToFileStack(processor, index)
      });
      processor.forgetBulkFormatSettings();
      // Read before the next batch resets the list.
      return { ...result, detectedFileLang: getDominantDetectedLanguage(processor) };
    });
    parseQueue = batch.catch(() => undefined);
    const batchResult = await batch;
    processedCount = batchResult.processedCount;
    errors.push(...batchResult.errors);
    refusalMessages.push(...batchResult.nonRetryableErrors);
    retryableErrors = batchResult.errors.filter(
      (error) => !batchResult.nonRetryableErrors.includes(error)
    );
    failedFiles.push(...batchResult.failedFiles);
    dropPendingRetriesOf(batchResult.importedFiles);
    auditCutCells(new Set(newFiles.map((file) => file.name)));

    // Record metadata (content hash) for dedup only after a successful parse, so a rejected file
    // can be retried instead of being reported as a duplicate.
    if (metaHelper && batchResult.importedFiles.length > 0) {
      await recordImportedFilesMetadata({
        files: batchResult.importedFiles,
        onRecordError: (_file, error) => {
          console.warn('[FileMeta] Failed to record file', error);
        },
        recordFile: (file) => metaHelper.recordFile(file, batchResult.structureHashes.get(file))
      });
    }

    // "Cancel all" is reported with the refusals, so it stays in whatever status ends the run.
    const nothingRead = batchResult.importedFiles.length === 0;
    if (batchResult.cancelled) {
      const message = t('import_remaining_cancelled', 'ui');
      if (nothingRead && errors.length === 0 && refusalMessages.length === 0) {
        updateUIState('info', message);
        return;
      }
      refusalMessages.push(message);
    }

    // Display errors if any occurred
    if (errors.length > 0 || (batchResult.cancelled && nothingRead)) {
      updateUIState('info', 'Wystąpiły błędy podczas wczytywania plików.');
      // Duplicate refusals are not import errors, but the user still needs to see them here.
      updateUIState('error', [...new Set([...refusalMessages, ...errors])].join('<br>'));

      // Continue only if at least one file from this batch succeeded
      if (nothingRead) {
        return;
      }
    }

    // Keep preflight refusals and retryable and non-retryable errors visible in the final import
    // status, which replaces the error status even when another file in the selection imported.
    addPendingImportNotices(
      refusalMessages.filter((message) => !retryableRefusals.includes(message)),
      [...retryableErrors, ...retryableRefusals],
      failedFiles
    );
    noticesAdded = true;

    // Check if file languages differ from interface language
    const { detectedFileLang } = batchResult;
    if (detectedFileLang) {
      const languageDecision = resolvePostImportLanguageDecision({
        currentLanguage: getCurrentLanguage(),
        detectedLanguage: detectedFileLang,
        localStorageLike: localStorage,
        sessionStorageLike: sessionStorage
      });
      const handled = await applyPostImportLanguageDecision(languageDecision, {
        continueImport: () =>
          continueImportAfterParsing({ onContinue: continueImportFlowProcessing, processor }),
        setLanguage,
        showChoiceModal: showLanguageChoiceModal
      });
      if (handled) return;
    }

    // Continue with normal processing
    await continueImportAfterParsing({
      onContinue: continueImportFlowProcessing,
      processor
    });
  } catch (error) {
    // This run will not reach its final status, so its notices must not show on a later one.
    if (noticesAdded) {
      dropPendingImportNotices(refusalMessages);
      dropPendingImportNotices(retryableErrors, failedFiles);
    }
    console.error('[handleFiles] Unexpected error:', error);
    addAudit('files_unexpected_error', { error: String(error) }, 'error');
    updateUIState(
      'error',
      `Błąd: ${error.message || 'Nieoczekiwany błąd podczas przetwarzania plików'}`
    );
  } finally {
    claimedFileNames.forEach((name) => fileNamesInImport.delete(name));
    admittedFiles.forEach((file) => metaHelper?.releaseClaim(file));
    // Always hide loading overlay, even if there was an error
    if (loadingOverlay) (loadingOverlay as HTMLElement).style.display = 'none';
    addAudit(
      'files_processing_finished',
      { errors: errors.length, processed: processedCount },
      errors.length > 0 ? 'warn' : 'info'
    );
  }
}
