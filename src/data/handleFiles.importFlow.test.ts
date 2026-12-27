// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { IMPORT_LIMITS } from '@/config/importLimits';

import { silenceConsole } from '../test/silenceConsole';

import { createImportCancelledError, createImportTableLimitError } from './importErrors';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function hasUi(value: unknown): value is { ui: unknown } {
  return typeof value === 'object' && value !== null && 'ui' in value;
}

function readUiMessages(): Record<string, string> {
  const raw = readFileSync(
    path.join(
      fileURLToPath(import.meta.url),
      '..',
      '..',
      '..',
      'public',
      'i18n',
      'messages',
      'en.json'
    ),
    'utf8'
  );
  const parsed = JSON.parse(raw) as unknown;
  const messages: Record<string, string> = {};
  if (!hasUi(parsed)) return messages;
  const { ui } = parsed;
  if (!isRecord(ui)) return messages;
  for (const [key, value] of Object.entries(ui)) {
    if (typeof value === 'string') messages[key] = value;
  }
  return messages;
}

const EN_MESSAGES = readUiMessages();

function translate(
  key: string,
  _category?: string,
  params: Record<string, number | string> = {}
): string {
  const template = EN_MESSAGES[key];
  if (template === undefined) return key;
  return template.replaceAll(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

const SIZE_LIMIT_MIB = IMPORT_LIMITS.importFileSizeBytes / (1024 * 1024);

function oversizedFile(name: string): File {
  const file = new File(['<table></table>'], name, { type: 'text/html' });
  Object.defineProperty(file, 'size', { value: IMPORT_LIMITS.importFileSizeBytes + 1 });
  return file;
}

const { processorMock } = vi.hoisted(() => {
  return {
    processorMock: {
      attributes: [] as unknown[],
      detectedFileLanguages: [] as string[],
      forgetBulkFormatSettings: vi.fn(),
      fileStack: [] as Record<string, unknown>[],
      mergeData: vi.fn(),
      mergedData: [] as Record<string, unknown>[],
      parseHTML: vi.fn(),
      stats: [] as unknown[]
    }
  };
});

vi.mock('./dataProcessor', () => ({ processor: processorMock }));

async function loadImportFlow() {
  const { registerLegacyActionBridge } = await import('../lib/legacyActionBridge');
  const { continueImportFlowProcessing } = await import('../lib/importFlowBridge');
  registerLegacyActionBridge({ continueImportFlow: continueImportFlowProcessing });
  const handleFilesModule = await import('./handleFiles');
  const { useTableStore } = await import('../store/useTableStore');
  return {
    handleFiles: handleFilesModule.handleFiles,
    retryFailedFiles: handleFilesModule.retryFailedFiles,
    useTableStore
  };
}

describe('handleFiles import flow', () => {
  afterEach(() => {
    delete (window as unknown as { addAudit?: unknown }).addAudit;
    vi.unstubAllGlobals();
  });

  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    processorMock.attributes = [{}];
    processorMock.detectedFileLanguages = [];
    processorMock.fileStack = [];
    processorMock.mergeData = vi.fn(() => {
      processorMock.mergedData = [{ Name: 'Imported Player', UID: 1 }];
    });
    processorMock.mergedData = [];
    processorMock.parseHTML = vi.fn().mockResolvedValue({ type: 'attr' });
    processorMock.stats = [];
    document.body.innerHTML = `
      <div id="retry-error-container" class="hidden"><button id="retry-files-btn"></button></div>
    `;
    (window as unknown as { i18n?: { t: typeof translate } }).i18n = { t: translate };
    delete (window as unknown as { fileMetaHelper?: unknown }).fileMetaHelper;
  });

  it('keeps an oversized file refusal in the final success status of a mixed selection', async () => {
    const oversized = oversizedFile('oversized.html');
    const valid = new File(['<table></table>'], 'valid.html', { type: 'text/html' });
    const recordFile = vi.fn().mockResolvedValue(undefined);
    const isDuplicateOrClaim = vi.fn().mockResolvedValue(false);
    (window as unknown as { fileMetaHelper?: unknown }).fileMetaHelper = {
      isDuplicateOrClaim,
      recordFile,
      releaseClaim: vi.fn()
    };
    const addAudit = vi.fn();
    (window as unknown as { addAudit?: typeof addAudit }).addAudit = addAudit;
    const { handleFiles, useTableStore } = await loadImportFlow();
    const oversizedMessage = translate('import_file_too_large', 'ui', {
      file: 'oversized.html',
      limit: SIZE_LIMIT_MIB
    });

    processorMock.parseHTML = vi.fn().mockResolvedValue({ structureHash: 'hash-1', type: 'attr' });

    await handleFiles([oversized, valid]);

    expect(recordFile).toHaveBeenCalledTimes(1);
    expect(recordFile).toHaveBeenCalledWith(valid, 'hash-1');
    expect(useTableStore.getState().data).toEqual([
      expect.objectContaining({ name: 'Imported Player', uid: '1' })
    ]);
    expect(useTableStore.getState().importStatus).toEqual({
      canRetry: false,
      details: [oversizedMessage],
      kind: 'success',
      message: translate('imported_player_rows', 'ui', { count: 1 })
    });
    expect(addAudit).toHaveBeenCalledWith(
      'files_processing_finished',
      { errors: 1, processed: 0 },
      'warn'
    );
  });

  it('shows the files read before the remaining ones were cancelled', async () => {
    processorMock.parseHTML = vi
      .fn()
      .mockResolvedValueOnce({ type: 'attr' })
      .mockRejectedValueOnce(createImportCancelledError());
    const { handleFiles, useTableStore } = await loadImportFlow();

    await handleFiles([
      new File(['<table></table>'], 'first.html'),
      new File(['<table></table>'], 'second.html')
    ]);

    expect(useTableStore.getState().data).toEqual([
      expect.objectContaining({ name: 'Imported Player', uid: '1' })
    ]);
    expect(useTableStore.getState().importStatus.details).toEqual([
      translate('import_remaining_cancelled')
    ]);
  });

  it('stops offering a retry of a file that a later run imported', async () => {
    silenceConsole('error', '[handleFiles] Error processing file:');
    Object.assign(window, { i18n: { currentLanguage: 'en', t: translate } });
    // The first run waits for the language choice, with its retry still pending.
    vi.stubGlobal('showLanguageChoiceModal', vi.fn());
    processorMock.parseHTML = vi
      .fn()
      .mockRejectedValueOnce(new Error('parse failed'))
      .mockImplementationOnce(() => {
        processorMock.detectedFileLanguages.push('de');
        return Promise.resolve({ type: 'attr' });
      })
      .mockResolvedValue({ type: 'attr' });
    const { handleFiles, useTableStore } = await loadImportFlow();

    await handleFiles([
      new File(['<table></table>'], 'broken.html'),
      new File(['<table></table>'], 'german.html')
    ]);
    await handleFiles([new File(['<table></table>'], 'broken.html')]);

    expect(useTableStore.getState().importStatus).toMatchObject({
      canRetry: false,
      kind: 'success'
    });
    expect(useTableStore.getState().importStatus.retryFiles).toBeUndefined();
  });

  it('keeps the earlier errors and their retry when the rest is cancelled', async () => {
    const consoleError = silenceConsole('error', '[handleFiles] Error processing file:');
    processorMock.parseHTML = vi
      .fn()
      .mockRejectedValueOnce(new Error('parse failed'))
      .mockRejectedValueOnce(createImportCancelledError());
    const { handleFiles, useTableStore } = await loadImportFlow();

    await handleFiles([
      new File(['<table></table>'], 'broken.html'),
      new File(['<table></table>'], 'second.html')
    ]);

    expect(useTableStore.getState().importStatus).toMatchObject({
      canRetry: true,
      details: [translate('import_remaining_cancelled'), 'broken.html: parse failed'],
      kind: 'error'
    });
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('[handleFiles] Error processing file:'),
      expect.any(String),
      expect.any(Error)
    );
  });

  it('marks the running import as processing in any interface language', async () => {
    const { handleFiles, useTableStore } = await loadImportFlow();
    const kinds: string[] = [];
    const stop = useTableStore.subscribe(({ importStatus }) => kinds.push(importStatus.kind));

    await handleFiles([new File(['<table></table>'], 'first.html')]);
    stop();

    expect(kinds[0]).toBe('processing');
  });

  it('imports the valid file when the selection also has an oversized and a duplicate file', async () => {
    processorMock.fileStack = [{ name: 'duplicate.html', type: 'attr' }];
    const oversized = oversizedFile('oversized.html');
    const duplicate = new File(['<table></table>'], 'duplicate.html', { type: 'text/html' });
    const valid = new File(['<table></table>'], 'valid.html', { type: 'text/html' });
    const recordFile = vi.fn().mockResolvedValue(undefined);
    const isDuplicateOrClaim = vi.fn((file: File) => Promise.resolve(file === duplicate));
    (window as unknown as { fileMetaHelper?: unknown }).fileMetaHelper = {
      isDuplicateOrClaim,
      recordFile,
      releaseClaim: vi.fn()
    };
    const addAudit = vi.fn();
    (window as unknown as { addAudit?: typeof addAudit }).addAudit = addAudit;
    const { handleFiles, useTableStore } = await loadImportFlow();

    await handleFiles([oversized, duplicate, valid]);

    expect(recordFile).toHaveBeenCalledTimes(1);
    expect(recordFile).toHaveBeenCalledWith(valid, undefined);
    expect(isDuplicateOrClaim).toHaveBeenCalledWith(valid, expect.any(Function));
    expect(useTableStore.getState().data).toEqual([
      expect.objectContaining({ name: 'Imported Player', uid: '1' })
    ]);
    expect(useTableStore.getState().importStatus).toEqual({
      canRetry: false,
      details: [
        translate('import_file_too_large', 'ui', {
          file: 'oversized.html',
          limit: SIZE_LIMIT_MIB
        }),
        translate('import_duplicate_name', 'ui', { file: 'duplicate.html' })
      ],
      kind: 'success',
      message: translate('imported_player_rows', 'ui', { count: 1 })
    });
    expect(addAudit).toHaveBeenCalledWith(
      'file_too_large',
      {
        limitBytes: IMPORT_LIMITS.importFileSizeBytes,
        name: 'oversized.html',
        size: IMPORT_LIMITS.importFileSizeBytes + 1
      },
      'warn'
    );
    expect(addAudit).toHaveBeenCalledWith(
      'file_duplicate_name',
      { name: 'duplicate.html' },
      'warn'
    );
    expect(addAudit).toHaveBeenCalledWith(
      'files_processing_finished',
      { errors: 1, processed: 0 },
      'warn'
    );
  });

  it('lists a duplicate refusal next to the errors when no file imports', async () => {
    const consoleError = silenceConsole('error', '[handleFiles] Error processing file:');
    processorMock.fileStack = [{ name: 'duplicate.html', type: 'attr' }];
    const duplicate = new File(['<table></table>'], 'duplicate.html', { type: 'text/html' });
    const rowLimited = new File(['<table></table>'], 'rows.html', { type: 'text/html' });
    const rowLimitMessage = 'The table has 50001 rows; the import limit is 50000 rows.';
    processorMock.parseHTML = vi
      .fn()
      .mockRejectedValue(createImportTableLimitError(rowLimitMessage));
    (window as unknown as { addAudit?: () => void }).addAudit = vi.fn();
    const { handleFiles, useTableStore } = await loadImportFlow();

    await handleFiles([duplicate, rowLimited]);

    expect(useTableStore.getState().importStatus).toMatchObject({
      details: [
        translate('import_duplicate_name', 'ui', { file: 'duplicate.html' }),
        `rows.html: ${rowLimitMessage}`
      ],
      kind: 'error'
    });
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('[handleFiles] Error processing file:'),
      expect.any(String),
      expect.any(Error)
    );
  });

  it('refuses a file whose import of the same name is still running', async () => {
    const first = new File(['<table></table>'], 'players.html', { type: 'text/html' });
    const again = new File(['<table></table>'], 'players.html', { type: 'text/html' });
    const firstParse = Promise.withResolvers<unknown>();
    processorMock.parseHTML = vi
      .fn()
      .mockImplementationOnce(() => firstParse.promise)
      .mockResolvedValue({ type: 'attr' });
    (window as unknown as { addAudit?: () => void }).addAudit = vi.fn();
    const { handleFiles, useTableStore } = await loadImportFlow();

    const firstRun = handleFiles([first]);
    await vi.waitFor(() => {
      expect(processorMock.parseHTML).toHaveBeenCalledTimes(1);
    });
    await handleFiles([again]);

    expect(processorMock.parseHTML).toHaveBeenCalledTimes(1);
    expect(useTableStore.getState().importStatus).toMatchObject({
      details: [translate('import_duplicate_name', 'ui', { file: 'players.html' })],
      kind: 'error'
    });
    firstParse.resolve({ type: 'attr' });
    await firstRun;
  });

  it('parses a second selection only after the running one, appending to it', async () => {
    const first = new File(['<table></table>'], 'players.html', { type: 'text/html' });
    const other = new File(['<table></table>'], 'other.html', { type: 'text/html' });
    const firstParse = Promise.withResolvers<unknown>();
    processorMock.parseHTML = vi
      .fn()
      .mockImplementation(async (_html, _type, _append, file?: File) => {
        if (file === first) await firstParse.promise;
        processorMock.fileStack = [{ file, name: file?.name }, ...processorMock.fileStack];
        return { type: 'attr' };
      });
    (window as unknown as { addAudit?: () => void }).addAudit = vi.fn();
    const { handleFiles } = await loadImportFlow();

    const firstRun = handleFiles([first]);
    const secondRun = handleFiles([other]);
    await vi.waitFor(() => {
      expect(processorMock.parseHTML).toHaveBeenCalledTimes(1);
    });
    firstParse.resolve(undefined);
    await Promise.all([firstRun, secondRun]);

    expect(processorMock.parseHTML.mock.calls.map((call) => call[2] as unknown)).toEqual([
      false,
      true
    ]);
  });

  it('imports every picked file when the caller clears its live list', async () => {
    const picked = [
      new File(['<table>a</table>'], 'a.html', { type: 'text/html' }),
      new File(['<table>b</table>'], 'b.html', { type: 'text/html' })
    ];
    (window as unknown as { fileMetaHelper?: unknown }).fileMetaHelper = {
      isDuplicateOrClaim: vi.fn().mockResolvedValue(false),
      recordFile: vi.fn().mockResolvedValue(undefined),
      releaseClaim: vi.fn()
    };
    (window as unknown as { addAudit?: () => void }).addAudit = vi.fn();
    const { handleFiles } = await loadImportFlow();

    const run = handleFiles(picked);
    picked.length = 0;
    await run;

    expect(processorMock.parseHTML).toHaveBeenCalledTimes(2);
  });

  it('imports a file again once its earlier import of the same name has ended', async () => {
    const consoleError = silenceConsole('error', '[handleFiles] Error processing file:');
    const first = new File(['<table></table>'], 'players.html', { type: 'text/html' });
    const again = new File(['<table></table>'], 'players.html', { type: 'text/html' });
    processorMock.parseHTML = vi
      .fn()
      .mockRejectedValueOnce(new Error('parse failed'))
      .mockResolvedValue({ type: 'attr' });
    (window as unknown as { addAudit?: () => void }).addAudit = vi.fn();
    const { handleFiles } = await loadImportFlow();

    await handleFiles([first]);
    await handleFiles([again]);

    expect(processorMock.parseHTML).toHaveBeenCalledTimes(2);
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('[handleFiles] Error processing file:'),
      expect.any(String),
      expect.any(Error)
    );
  });

  it('refuses the second file of the same name in one selection', async () => {
    const first = new File(['<table></table>'], 'players.html', { type: 'text/html' });
    const second = new File(['<table></table>'], 'players.html', { type: 'text/html' });
    (window as unknown as { addAudit?: () => void }).addAudit = vi.fn();
    const { handleFiles, useTableStore } = await loadImportFlow();

    await handleFiles([first, second]);

    expect(processorMock.parseHTML).toHaveBeenCalledTimes(1);
    expect(useTableStore.getState().importStatus).toMatchObject({
      details: [translate('import_duplicate_name', 'ui', { file: 'players.html' })],
      kind: 'success'
    });
  });

  it('lets a file pass whose name was freed by a content duplicate in the same selection', async () => {
    const copy = new File(['<table>a</table>'], 'players.html', { type: 'text/html' });
    const other = new File(['<table>b</table>'], 'players.html', { type: 'text/html' });
    (window as unknown as { fileMetaHelper?: unknown }).fileMetaHelper = {
      isDuplicateOrClaim: vi.fn().mockResolvedValueOnce(true).mockResolvedValue(false),
      recordFile: vi.fn().mockResolvedValue(undefined),
      releaseClaim: vi.fn()
    };
    (window as unknown as { addAudit?: () => void }).addAudit = vi.fn();
    const { handleFiles } = await loadImportFlow();

    await handleFiles([copy, other]);

    expect(processorMock.parseHTML).toHaveBeenCalledTimes(1);
    expect(processorMock.parseHTML.mock.calls[0]?.[3]).toBe(other);
  });

  it('releases the content claims of its files when the run ends', async () => {
    const valid = new File(['<table></table>'], 'valid.html', { type: 'text/html' });
    const releaseClaim = vi.fn();
    (window as unknown as { fileMetaHelper?: unknown }).fileMetaHelper = {
      isDuplicateOrClaim: vi.fn().mockResolvedValue(false),
      recordFile: vi.fn().mockResolvedValue(undefined),
      releaseClaim
    };
    (window as unknown as { addAudit?: () => void }).addAudit = vi.fn();
    const { handleFiles } = await loadImportFlow();

    await handleFiles([valid]);

    expect(releaseClaim).toHaveBeenCalledWith(valid);
  });

  it('does not offer retry when the selected file is rejected by the row limit', async () => {
    const consoleError = silenceConsole('error', '[handleFiles] Error processing file:');
    const rowLimited = new File(['<table></table>'], 'rows.html', { type: 'text/html' });
    const rowLimitMessage = 'The table has 50001 rows; the import limit is 50000 rows.';
    processorMock.parseHTML = vi
      .fn()
      .mockRejectedValue(createImportTableLimitError(rowLimitMessage));
    const addAudit = vi.fn();
    (window as unknown as { addAudit?: typeof addAudit }).addAudit = addAudit;
    const { handleFiles, useTableStore } = await loadImportFlow();

    await handleFiles([rowLimited]);

    expect(useTableStore.getState().importStatus).toMatchObject({
      canRetry: false,
      details: [`rows.html: ${rowLimitMessage}`],
      kind: 'error'
    });
    expect(document.getElementById('retry-error-container')?.classList.contains('hidden')).toBe(
      true
    );
    expect(addAudit).toHaveBeenCalledWith(
      'files_processing_finished',
      { errors: 1, processed: 1 },
      'warn'
    );
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('[handleFiles] Error processing file:'),
      expect.any(String),
      expect.any(Error)
    );
  });

  it('keeps a retryable parse error and its retry in the final success status of a mixed selection', async () => {
    const consoleError = silenceConsole('error', '[handleFiles] Error processing file:');
    const broken = new File(['<table></table>'], 'broken.html', { type: 'text/html' });
    const valid = new File(['<table></table>'], 'valid.html', { type: 'text/html' });
    processorMock.parseHTML = vi.fn().mockImplementation((_html, _type, _append, file?: File) => {
      if (file?.name === 'broken.html') return Promise.reject(new Error('parse failed'));
      return Promise.resolve({ type: 'attr' });
    });
    const addAudit = vi.fn();
    const auditWindow = window as unknown as { addAudit?: typeof addAudit };
    auditWindow.addAudit = addAudit;
    const { handleFiles, useTableStore } = await loadImportFlow();

    await handleFiles([broken, valid]);

    expect(useTableStore.getState().importStatus).toEqual({
      canRetry: true,
      retryFiles: [broken],
      details: ['broken.html: parse failed'],
      kind: 'success',
      message: translate('imported_player_rows', 'ui', { count: 1 })
    });
    expect(document.getElementById('retry-error-container')?.classList.contains('hidden')).toBe(
      false
    );
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('[handleFiles] Error processing file:'),
      expect.any(String),
      expect.any(Error)
    );
  });

  it('retries only the failed files, not a duplicate skipped in the same selection', async () => {
    const consoleError = silenceConsole('error', '[handleFiles] Error processing file:');
    processorMock.fileStack = [{ name: 'duplicate.html', type: 'attr' }];
    const duplicate = new File(['<table></table>'], 'duplicate.html', { type: 'text/html' });
    const broken = new File(['<table></table>'], 'broken.html', { type: 'text/html' });
    processorMock.parseHTML = vi
      .fn()
      .mockRejectedValueOnce(new Error('parse failed'))
      .mockResolvedValue({ type: 'attr' });
    const addAudit = vi.fn();
    const auditWindow = window as unknown as { addAudit?: typeof addAudit };
    auditWindow.addAudit = addAudit;
    const finishedRuns = () =>
      addAudit.mock.calls.filter(([event]) => event === 'files_processing_finished').length;
    const { handleFiles, retryFailedFiles } = await loadImportFlow();

    await handleFiles([duplicate, broken]);

    expect(document.getElementById('retry-error-container')?.classList.contains('hidden')).toBe(
      false
    );

    retryFailedFiles();
    await vi.waitFor(() => expect(finishedRuns()).toBe(2));

    expect(
      processorMock.parseHTML.mock.calls.map((call) => {
        const file: unknown = call[3];
        return file instanceof File ? file.name : undefined;
      })
    ).toEqual(['broken.html', 'broken.html']);
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('[handleFiles] Error processing file:'),
      expect.any(String),
      expect.any(Error)
    );
  });
});
