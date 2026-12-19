// Phase 5E: handleFiles + file management migrated from app/main.js
import { getEls } from '../config/columns';
import { IMPORT_LIMITS } from '../config/importLimits';
import { t, getCurrentLanguage } from '../lib/i18nBridge';
import { addPendingImportNotices, dropPendingImportNotices } from '../lib/importNotices';
import { continueImportFlowProcessing, rerunCurrentAnalysis } from '../lib/legacyActionBridge';
import { persistUIState } from '../lib/uiBridge';
import { store } from '../store/tableStore';
import { useTableStore } from '../store/useTableStore';
import { fileStackTypeLabels, renderFileStackCards } from '../ui/fileStackCards';
import {
  getExistingFileStackNames,
  getFileStackItems,
  hasFileStackItems,
  shouldAppendToFileStack
} from '../ui/fileStackRuntime';
import { reorderFileStackItems } from '../ui/fileStackState';
import { attachFileStackDragDrop, renderActiveFileStackState } from '../ui/fileStackUi';
import { getFilteredData } from '../ui/filterData';
import { changePage, runAnalysis, scheduleTableRender } from '../ui/tableOrchestrator';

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

// Lazy DOM accessor – calls getEls() on each property access to handle DOM not ready at module load
const els = new Proxy({} as any, { get: (_: any, p: string) => (getEls() as any)[p] });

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

const FILE_SIZE_LIMIT_MIB = Math.round(IMPORT_LIMITS.importFileSizeBytes / (1024 * 1024));

let failedFiles: File[] = [];
// Names of files whose import is still running (for example waiting for a format choice). A second
// selection of the same file counts as a duplicate until the first import ends.
const fileNamesInImport = new Set<string>();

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

function retryFailedFiles() {
  if (!failedFiles || failedFiles.length === 0) return;
  handleFiles(createFailedFilesTransfer(failedFiles).files, true);
}

function createFailedFilesTransfer(files: File[]): DataTransfer {
  const dataTransfer = new DataTransfer();
  files.forEach((file) => {
    dataTransfer.items.add(file);
  });
  return dataTransfer;
}

function wireRetryButton(onRetry: () => void): void {
  const retryContainer = document.querySelector('#retry-error-container');
  const retryBtn = document.querySelector('#retry-files-btn');
  if (!retryContainer || !retryBtn?.parentNode) {
    return;
  }

  retryContainer.classList.remove('hidden');
  const newRetryBtn = retryBtn.cloneNode(true);
  retryBtn.parentNode.replaceChild(newRetryBtn, retryBtn);
  newRetryBtn.addEventListener('click', onRetry);
}

export async function handleFiles(files: any, force = false) {
  if (!files || files.length === 0) return;
  addAudit('files_processing_started', { count: files.length }, 'info');

  const loadingOverlay = document.querySelector('#loading-overlay');
  let processedCount = 0;
  const errors: string[] = [];
  const refusalMessages: string[] = [];
  failedFiles = []; // Reset at start to capture duplicates
  const claimedFileNames: string[] = [];
  const metaHelper =
    (window as unknown as { fileMetaHelper?: FileMetaHelper }).fileMetaHelper ?? null;
  let admittedFiles: File[] = [];
  let noticesAdded = false;

  const updateUIState = (type, visible, message = '', _extraClasses = []) => {
    if (!visible) {
      if (type === 'error') {
        return;
      }

      useTableStore.getState().clearImportStatus();
      return;
    }

    if (type === 'error') {
      useTableStore.getState().setImportStatus({
        canRetry: failedFiles.length > 0,
        details: message ? message.split('<br>') : [],
        kind: 'error',
        message: 'Import completed with errors.'
      });
      return;
    }

    useTableStore.getState().setImportStatus({
      canRetry: false,
      details: [],
      kind: message.toLowerCase().includes('przetwarz') ? 'processing' : 'info',
      message
    });
  };

  try {
    // Check for duplicate files (name + content hash when available)
    const existingFileNames = getExistingFileStackNames(processor);
    const preflight = await prepareImportedFiles({
      files,
      force,
      isKnownDuplicateHash: metaHelper ? (file) => metaHelper.isDuplicateOrClaim(file) : undefined,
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
          updateUIState('error', true, refusalMessages.join('<br>'));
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
        refusalMessages.push(duplicateMessages[reason]);
        updateUIState('error', true, refusalMessages.join('<br>'));
        addAudit(duplicateAuditEvents[reason], { name: file.name }, 'warn');
      }
    });
    const newFiles = preflight.newFiles;
    admittedFiles = newFiles;
    failedFiles.push(...preflight.failedFiles);

    if (newFiles.length === 0) {
      // Keep the error status set by duplicate or size rejection; show info only if none was rejected.
      if (preflight.rejectedFiles.length === 0) {
        updateUIState('status', true, 'Wszystkie pliki zostały już wczytane.');
      }

      // Only failures a retry can bypass (duplicates) get the retry button.
      if (failedFiles.length > 0) {
        wireRetryButton(retryFailedFiles);
      }
      return;
    }

    const plural =
      newFiles.length === 1 ? '' : (getCurrentLanguage() || 'en') === 'pl' ? 'ów' : 's';
    updateUIState('status', true, t('processing_files', 'ui', { count: newFiles.length, plural }));
    updateUIState('error', false);
    const retryContainer = document.querySelector('#retry-error-container');
    if (retryContainer) retryContainer.classList.add('hidden');
    if (loadingOverlay) (loadingOverlay as HTMLElement).style.display = 'flex';

    // Helper function to update status with progress
    const updateStatus = (message, currentFile = null, totalFiles = null) => {
      let statusMsg = message;
      if (currentFile !== null && totalFiles !== null && totalFiles > 1) {
        statusMsg = `[${currentFile}/${totalFiles}] ${message}`;
      }
      updateUIState('status', true, statusMsg);
    };

    // Store files for potential retry
    // failedFiles = []; // Initialized at start
    const batchResult = await processImportedFilesBatch({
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
    processedCount = batchResult.processedCount;
    errors.push(...batchResult.errors);
    refusalMessages.push(...batchResult.nonRetryableErrors);
    failedFiles.push(...batchResult.failedFiles);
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

    // If user cancelled processing (Cancel All), stop here and keep status visible
    if (batchResult.cancelled) {
      updateStatus('Anulowano przetwarzanie pozostałych plików');
      return;
    }

    // Display errors if any occurred
    if (errors.length > 0) {
      updateUIState('status', true, 'Wystąpiły błędy podczas wczytywania plików.');
      // Duplicate refusals are not import errors, but the user still needs to see them here.
      updateUIState('error', true, [...new Set([...refusalMessages, ...errors])].join('<br>'));

      // Show retry button if there are failed files
      if (failedFiles.length > 0) {
        wireRetryButton(() => {
          handleFiles(createFailedFilesTransfer(failedFiles).files);
        });
      }

      // Continue only if at least one file from this batch succeeded
      if (batchResult.importedFiles.length === 0) {
        return;
      }
    }

    // Keep preflight and non-retryable refusals visible in the final import status, which replaces
    // the error status even when another file in the same selection imported successfully.
    addPendingImportNotices(refusalMessages);
    noticesAdded = true;

    // Check if file languages differ from interface language
    const detectedFileLang = getDominantDetectedLanguage(processor);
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
    if (noticesAdded) dropPendingImportNotices(refusalMessages);
    console.error('[handleFiles] Unexpected error:', error);
    addAudit('files_unexpected_error', { error: String(error) }, 'error');
    updateUIState(
      'error',
      true,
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

// Handle single type prompt buttons
const btnProcessNow = document.querySelector('#btn-process-now');
const singleTypePrompt = document.querySelector('#single-type-prompt');

if (btnProcessNow) {
  btnProcessNow.addEventListener('click', () => {
    // Get selected merge mode
    const mergeModeRadio = document.querySelector('input[name="merge-mode"]:checked');
    const mergeMode = mergeModeRadio
      ? (mergeModeRadio as HTMLInputElement).value === 'true'
      : false;
    useTableStore.getState().setMergeMode(mergeMode ? 'merge' : 'replace');

    continueImportFlowProcessing();
    if (singleTypePrompt) {
      singleTypePrompt.classList.add('hidden');
    }
    els.step1?.classList.add('hidden');
    els.step2?.classList.remove('hidden');
  });
}

(window as any).commitConfig = function () {
  const cEngine = (document.querySelector('#central-engine-select') as HTMLSelectElement)?.value;
  const cPos = (document.querySelector('#central-position-select') as HTMLSelectElement)?.value;
  if (!cPos) return;

  const engineSelect = document.querySelector('#engine-select') as HTMLSelectElement;
  const posSelect = document.querySelector('#position-select') as HTMLSelectElement;

  if (engineSelect) engineSelect.value = cEngine;
  if (posSelect) posSelect.value = cPos;

  rerunCurrentAnalysis(cEngine, cPos);

  els.centralZone?.classList.add('opacity-0', 'pointer-events-none');
  setTimeout(() => {
    els.centralZone?.classList.add('hidden');
    els.headerControls?.classList.remove('hidden');
    // Always show header upload controls to allow adding more files
    const headerUploadControls = document.querySelector('#header-upload-controls');
    if (headerUploadControls) {
      headerUploadControls.classList.remove('hidden');
    }
  }, 500);
};

// Handle additional files upload after analysis started
// File Management Modal handlers
const manageFilesBtn = document.querySelector('#manage-files-btn');
const fileManagementModal = document.querySelector('#file-management-modal');
const closeFileManagementModal = document.querySelector('#close-file-management-modal');
const filesInputModal = document.querySelector('#files-input-modal');
const dropAreaModal = document.querySelector('#drop-area-modal');

function preventDefaults(e) {
  e.preventDefault();
  e.stopPropagation();
}

if (manageFilesBtn) {
  manageFilesBtn.addEventListener('click', () => {
    if (fileManagementModal) {
      fileManagementModal.classList.remove('hidden');
      // Render file stack in modal
      renderFileStackModal();
    }
  });
}

if (closeFileManagementModal) {
  closeFileManagementModal.addEventListener('click', () => {
    if (fileManagementModal) {
      fileManagementModal.classList.add('hidden');
    }
  });
}

// Setup file input and drag-drop for modal
if (filesInputModal) {
  filesInputModal.addEventListener('change', (e) => {
    handleFiles((e.target as HTMLInputElement).files);
  });
}

if (dropAreaModal) {
  ['dragenter', 'dragover', 'dragleave', 'drop'].forEach((eventName) => {
    dropAreaModal.addEventListener(eventName, preventDefaults, false);
  });

  let modalDragCounter = 0;

  dropAreaModal.addEventListener('dragenter', (e) => {
    // Only highlight if dragging files from file system (not from page elements)
    const hasFiles = (e as DragEvent).dataTransfer?.types?.includes('Files');
    if (!hasFiles) return;

    modalDragCounter++;
    dropAreaModal.classList.add('dragover');
  });

  dropAreaModal.addEventListener('dragleave', (_event) => {
    modalDragCounter--;
    if (modalDragCounter === 0) {
      dropAreaModal.classList.remove('dragover');
    }
  });

  dropAreaModal.addEventListener('dragover', (e) => {
    // Only highlight if dragging files from file system (not from page elements)
    const hasFiles = (e as DragEvent).dataTransfer?.types?.includes('Files');
    if (!hasFiles) return;

    dropAreaModal.classList.add('dragover');
  });

  dropAreaModal.addEventListener('drop', async (e) => {
    modalDragCounter = 0;
    dropAreaModal.classList.remove('dragover');

    if ((e as DragEvent).dataTransfer.files.length > 0) {
      await handleFiles((e as DragEvent).dataTransfer.files);
      renderFileStackModal();
    }
  });
}

// Also handle files input change in modal
if (filesInputModal) {
  filesInputModal.addEventListener('change', async (e) => {
    await handleFiles((e.target as HTMLInputElement).files);
    renderFileStackModal();
  });
}

export function renderFileStackModal() {
  const fileStackModal = document.querySelector('#file-stack-modal');
  if (!fileStackModal) return;

  if (!hasFileStackItems(processor)) {
    fileStackModal.innerHTML =
      '<p class="text-sm text-gray-500 font-mono">Brak wczytanych plików.</p>';
    const mergeModeSelectionModal = document.querySelector('#merge-mode-selection-modal');
    if (mergeModeSelectionModal) mergeModeSelectionModal.classList.add('hidden');
    return;
  }

  renderActiveFileStackState(
    fileStackModal as HTMLElement,
    renderFileStackCards(getFileStackItems(processor), {
      typeLabels: fileStackTypeLabels.modal
    })
  );

  // Show merge mode selection
  const mergeModeSelectionModal = document.querySelector('#merge-mode-selection-modal');
  if (mergeModeSelectionModal && hasFileStackItems(processor)) {
    mergeModeSelectionModal.classList.remove('hidden');
  }

  // Setup drag and drop
  attachFileStackDragDrop('file-stack-modal', (from, to) => {
    reorderFileStackItems(processor, from, to);
    renderFileStackModal();
    scheduleTableRender();
  });
}

const _mergeStatusText = document.querySelector('#merge-status-text');

document.querySelector('#position-select')?.addEventListener('change', () => runAnalysis());
document.querySelector('#engine-select')?.addEventListener('change', () => runAnalysis());
const rowsPerPageInput = document.querySelector('#rows-per-page');
const handleRowsPerPageChange = (e: any) => {
  let value = Math.max(1, Math.min(1000, Math.floor(+(e.target as HTMLInputElement).value) || 10));
  if (value < 1) value = 1;
  if (value > 1000) value = 1000;
  (e.target as HTMLInputElement).value = value.toString();
  store.rowsPerPage = value;
  store.currentPage = 1;
  persistUIState();
  scheduleTableRender();
};
rowsPerPageInput?.addEventListener('change', handleRowsPerPageChange);
rowsPerPageInput?.addEventListener('blur', handleRowsPerPageChange);
rowsPerPageInput?.addEventListener('keypress', (e: Event) => {
  if ((e as KeyboardEvent).key === 'Enter') {
    (e as KeyboardEvent).preventDefault();
    handleRowsPerPageChange(e);
  }
});
rowsPerPageInput?.addEventListener(
  'wheel',
  (e: Event) => {
    if (document.activeElement !== rowsPerPageInput) return;
    (e as WheelEvent).preventDefault();
    const delta = (e as WheelEvent).deltaY < 0 ? 1 : -1;
    const newValue = Math.max(
      1,
      Math.min(1000, (+(rowsPerPageInput as HTMLInputElement).value || 10) + delta)
    );
    (rowsPerPageInput as HTMLInputElement).value = newValue.toString();
    handleRowsPerPageChange({ target: rowsPerPageInput });
  },
  { passive: false }
);

const pageNumberInput = document.querySelector('#page-number');
const handlePageNumberChange = (e: any) => {
  const filteredLength = getFilteredData().length;
  const max = filteredLength === 0 ? 0 : Math.ceil(filteredLength / store.rowsPerPage);
  if (max === 0) {
    store.currentPage = 0;
    scheduleTableRender();
    return;
  }
  let value = Math.max(1, Math.min(max, Math.floor(+(e.target as HTMLInputElement).value) || 1));
  if (value < 1) value = 1;
  if (value > max) value = max;
  (e.target as HTMLInputElement).value = value.toString();
  store.currentPage = value;
  persistUIState();
  scheduleTableRender();
};
pageNumberInput?.addEventListener('blur', handlePageNumberChange);
pageNumberInput?.addEventListener('keypress', (e: Event) => {
  if ((e as KeyboardEvent).key === 'Enter') {
    (e as KeyboardEvent).preventDefault();
    handlePageNumberChange(e);
  }
});
pageNumberInput?.addEventListener(
  'wheel',
  (e: Event) => {
    if (document.activeElement !== pageNumberInput) return;
    (e as WheelEvent).preventDefault();
    const filteredLength = getFilteredData().length;
    const max = filteredLength === 0 ? 0 : Math.ceil(filteredLength / store.rowsPerPage);
    if (max === 0) return;
    const delta = (e as WheelEvent).deltaY < 0 ? 1 : -1;
    const newValue = Math.max(
      1,
      Math.min(max, (+(pageNumberInput as HTMLInputElement).value || 1) + delta)
    );
    (pageNumberInput as HTMLInputElement).value = newValue.toString();
    handlePageNumberChange({ target: pageNumberInput });
  },
  { passive: false }
);

['first', 'prev', 'next', 'last'].forEach((d) =>
  document.getElementById(`page-${d}`)?.addEventListener('click', () => changePage(d))
);
