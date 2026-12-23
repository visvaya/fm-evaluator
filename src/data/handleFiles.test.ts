// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { IMPORT_LIMITS } from '@/config/importLimits';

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

const { processImportedFilesBatchMock, processorMock } = vi.hoisted(() => {
  return {
    processImportedFilesBatchMock: vi.fn().mockResolvedValue({
      cancelled: false,
      errors: [],
      failedFiles: [],
      importedFiles: [],
      nonRetryableErrors: [],
      processedCount: 0,
      structureHashes: new Map()
    }),
    processorMock: {
      attributes: [],
      detectedFileLanguages: [] as string[],
      forgetBulkFormatSettings: vi.fn(),
      fileStack: [] as Record<string, unknown>[],
      parseHTML: vi.fn().mockResolvedValue({}),
      stats: []
    }
  };
});

vi.mock('./dataProcessor', () => ({
  processor: processorMock
}));

vi.mock('./importRuntime', async (importOriginal) => {
  const actual = await importOriginal<typeof import('./importRuntime')>();
  return {
    ...actual,
    // The real one waits up to 2 s for parsed collections that these mocks never produce, which
    // outlived the test and touched window after teardown.
    continueImportAfterParsing: vi.fn().mockResolvedValue(undefined),
    processImportedFilesBatch: processImportedFilesBatchMock
  };
});

vi.mock('../lib/legacyActionBridge', () => ({
  continueImportFlowProcessing: vi.fn()
}));

// The first import of handleFiles transforms its whole module graph; under machine load that took
// longer than the default test timeout, so the import is warmed once with its own hook timeout.
const MODULE_IMPORT_TIMEOUT_MS = 60_000;

const html = (name: string, body = '') =>
  new File([`<table>${body}</table>`], name, { type: 'text/html' });

describe('handleFiles', () => {
  beforeAll(async () => {
    await import('./handleFiles');
  }, MODULE_IMPORT_TIMEOUT_MS);

  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    processorMock.attributes = [];
    processorMock.detectedFileLanguages = [];
    processorMock.fileStack = [];
    processorMock.parseHTML = vi.fn().mockResolvedValue({});
    processorMock.stats = [];
    Reflect.deleteProperty(window, 'fileMetaHelper');
    document.body.innerHTML = `
      <div id="retry-error-container" class="hidden"><button id="retry-files-btn"></button></div>
    `;
  });

  it('keeps "apply to all" and the detected languages for one batch only', async () => {
    processorMock.detectedFileLanguages = ['en', 'en'];
    const calls: unknown[] = [];
    processorMock.forgetBulkFormatSettings.mockImplementation(() => calls.push('forget'));
    processImportedFilesBatchMock.mockImplementationOnce(() => {
      calls.push([...processorMock.detectedFileLanguages]);
      return Promise.resolve({
        cancelled: false,
        errors: [],
        failedFiles: [],
        importedFiles: [],
        nonRetryableErrors: [],
        processedCount: 1,
        structureHashes: new Map()
      });
    });
    const { handleFiles } = await import('./handleFiles');

    await handleFiles([new File(['<table></table>'], 'one.html')]);

    expect(calls).toEqual(['forget', [], 'forget']);
  });

  it('audits the cut cells of the files imported in this run only', async () => {
    const cutCells = [{ column: 'Notes', count: 2 }];
    processorMock.fileStack = [{ cutCells, name: 'earlier.html', type: 'attr' }];
    processImportedFilesBatchMock.mockImplementationOnce(() => {
      processorMock.fileStack.unshift({ cutCells, name: 'long.html', type: 'stats' });
      return Promise.resolve({
        cancelled: false,
        errors: [],
        failedFiles: [],
        importedFiles: [],
        nonRetryableErrors: [],
        processedCount: 1,
        structureHashes: new Map()
      });
    });
    const addAudit = vi.fn();
    const auditWindow = window as unknown as { addAudit?: typeof addAudit };
    auditWindow.addAudit = addAudit;
    const module = await import('./handleFiles');

    await module.handleFiles([new File(['<table></table>'], 'long.html', { type: 'text/html' })]);

    expect(addAudit.mock.calls.filter(([event]) => event === 'file_cells_cut')).toEqual([
      ['file_cells_cut', { columns: cutCells, limitChars: 10_000, name: 'long.html' }, 'warn']
    ]);
    delete auditWindow.addAudit;
  });

  it('rejects a file over the import size limit with a clear message and no retry', async () => {
    const oversized = new File(['<table></table>'], 'oversized.html', { type: 'text/html' });
    Object.defineProperty(oversized, 'size', { value: IMPORT_LIMITS.importFileSizeBytes + 1 });
    const addAudit = vi.fn();
    const auditWindow = window as unknown as { addAudit?: typeof addAudit };
    auditWindow.addAudit = addAudit;
    const i18nWindow = window as unknown as { i18n?: { t: typeof translate } };
    i18nWindow.i18n = { t: translate };
    const module = await import('./handleFiles');
    const { useTableStore } = await import('../store/useTableStore');

    await module.handleFiles([oversized]);

    expect(processImportedFilesBatchMock).not.toHaveBeenCalled();
    expect(useTableStore.getState().importStatus).toMatchObject({
      canRetry: false,
      details: [
        translate('import_file_too_large', 'ui', {
          file: 'oversized.html',
          limit: IMPORT_LIMITS.importFileSizeBytes / (1024 * 1024)
        })
      ],
      kind: 'error'
    });
    expect(document.getElementById('retry-error-container')?.classList.contains('hidden')).toBe(
      true
    );
    expect(addAudit).toHaveBeenCalledWith(
      'file_too_large',
      {
        limitBytes: IMPORT_LIMITS.importFileSizeBytes,
        name: 'oversized.html',
        size: IMPORT_LIMITS.importFileSizeBytes + 1
      },
      'warn'
    );
    delete auditWindow.addAudit;
    delete i18nWindow.i18n;
  });

  it('keeps an oversized file refusal in the final status of a mixed selection', async () => {
    const oversized = new File(['<table></table>'], 'oversized.html', { type: 'text/html' });
    Object.defineProperty(oversized, 'size', { value: IMPORT_LIMITS.importFileSizeBytes + 1 });
    const valid = new File(['<table></table>'], 'valid.html', { type: 'text/html' });
    const addAudit = vi.fn();
    const auditWindow = window as unknown as { addAudit?: typeof addAudit };
    auditWindow.addAudit = addAudit;
    const i18nWindow = window as unknown as { i18n?: { t: typeof translate } };
    i18nWindow.i18n = { t: translate };
    const module = await import('./handleFiles');
    const { useTableStore } = await import('../store/useTableStore');

    await module.handleFiles([oversized, valid]);

    expect(processImportedFilesBatchMock).toHaveBeenCalledTimes(1);
    expect(processImportedFilesBatchMock.mock.calls[0]?.[0]).toMatchObject({ files: [valid] });
    expect(useTableStore.getState().importStatus).toMatchObject({
      canRetry: false,
      details: [
        translate('import_file_too_large', 'ui', {
          file: 'oversized.html',
          limit: IMPORT_LIMITS.importFileSizeBytes / (1024 * 1024)
        })
      ],
      kind: 'error'
    });
    expect(addAudit).toHaveBeenCalledWith(
      'files_processing_finished',
      { errors: 1, processed: 0 },
      'warn'
    );
    delete auditWindow.addAudit;
    delete i18nWindow.i18n;
  });

  it('lists every oversized file refusal when all selected files are rejected', async () => {
    const first = new File(['<table></table>'], 'first.html', { type: 'text/html' });
    Object.defineProperty(first, 'size', { value: IMPORT_LIMITS.importFileSizeBytes + 1 });
    const second = new File(['<table></table>'], 'second.html', { type: 'text/html' });
    Object.defineProperty(second, 'size', { value: IMPORT_LIMITS.importFileSizeBytes + 2 });
    const i18nWindow = window as unknown as { i18n?: { t: typeof translate } };
    i18nWindow.i18n = { t: translate };
    const module = await import('./handleFiles');
    const { useTableStore } = await import('../store/useTableStore');

    await module.handleFiles([first, second]);

    expect(processImportedFilesBatchMock).not.toHaveBeenCalled();
    expect(useTableStore.getState().importStatus).toMatchObject({
      canRetry: false,
      details: [
        translate('import_file_too_large', 'ui', {
          file: 'first.html',
          limit: IMPORT_LIMITS.importFileSizeBytes / (1024 * 1024)
        }),
        translate('import_file_too_large', 'ui', {
          file: 'second.html',
          limit: IMPORT_LIMITS.importFileSizeBytes / (1024 * 1024)
        })
      ],
      kind: 'error'
    });
    expect(document.getElementById('retry-error-container')?.classList.contains('hidden')).toBe(
      true
    );
    delete i18nWindow.i18n;
  });

  it('does not offer retry for a file rejected by the row limit', async () => {
    const rowLimited = new File(['<table></table>'], 'rows.html', { type: 'text/html' });
    const error = 'rows.html: too many rows';
    processImportedFilesBatchMock.mockResolvedValueOnce({
      cancelled: false,
      errors: [error],
      failedFiles: [],
      importedFiles: [],
      nonRetryableErrors: [error],
      processedCount: 1,
      structureHashes: new Map()
    });
    const module = await import('./handleFiles');
    const { useTableStore } = await import('../store/useTableStore');

    await module.handleFiles([rowLimited]);

    expect(useTableStore.getState().importStatus).toMatchObject({
      canRetry: false,
      details: [error],
      kind: 'error'
    });
    expect(document.getElementById('retry-error-container')?.classList.contains('hidden')).toBe(
      true
    );
  });

  it('records file metadata only for files whose parse succeeded', async () => {
    const accepted = new File(['<table></table>'], 'accepted.html', { type: 'text/html' });
    const rejected = new File(['<table></table>'], 'rejected.html', { type: 'text/html' });
    const recordFile = vi.fn().mockResolvedValue(undefined);
    const isDuplicateOrClaim = vi.fn().mockResolvedValue(false);
    const metaWindow = window as unknown as {
      fileMetaHelper?: {
        isDuplicateOrClaim: typeof isDuplicateOrClaim;
        recordFile: typeof recordFile;
        releaseClaim: () => void;
      };
    };
    metaWindow.fileMetaHelper = { isDuplicateOrClaim, recordFile, releaseClaim: vi.fn() };
    processImportedFilesBatchMock.mockResolvedValueOnce({
      cancelled: false,
      errors: ['rejected.html: too many rows'],
      failedFiles: [rejected],
      importedFiles: [accepted],
      nonRetryableErrors: [],
      processedCount: 2,
      structureHashes: new Map([[accepted, 'hash-accepted']])
    });
    const module = await import('./handleFiles');

    await module.handleFiles([accepted, rejected]);

    expect(recordFile).toHaveBeenCalledTimes(1);
    expect(recordFile).toHaveBeenCalledWith(accepted, 'hash-accepted');
    delete metaWindow.fileMetaHelper;
  });

  it('keeps a retryable failure message for the final status of a mixed selection', async () => {
    const accepted = new File(['<table></table>'], 'accepted.html', { type: 'text/html' });
    const rejected = new File(['<table></table>'], 'rejected.html', { type: 'text/html' });
    const error = 'rejected.html: parse failed';
    processImportedFilesBatchMock.mockResolvedValueOnce({
      cancelled: false,
      errors: [error],
      failedFiles: [rejected],
      importedFiles: [accepted],
      nonRetryableErrors: [],
      processedCount: 2,
      structureHashes: new Map()
    });
    const module = await import('./handleFiles');
    const { takePendingImportNotices } = await import('../lib/importNotices');

    await module.handleFiles([accepted, rejected]);

    expect(takePendingImportNotices()).toEqual({
      canRetry: true,
      notices: [error],
      retryFiles: [rejected]
    });
  });

  it('does not offer retry for a duplicate, which a retry would load twice', async () => {
    processorMock.fileStack = [{ name: 'duplicate.html', type: 'attr' }];
    const module = await import('./handleFiles');
    const { useTableStore } = await import('../store/useTableStore');

    await module.handleFiles([
      new File(['<table></table>'], 'duplicate.html', { type: 'text/html' })
    ]);
    processImportedFilesBatchMock.mockClear();
    module.retryFailedFiles();

    expect(useTableStore.getState().importStatus).toMatchObject({
      canRetry: false,
      kind: 'error'
    });
    expect(document.getElementById('retry-error-container')?.classList.contains('hidden')).toBe(
      true
    );
    expect(processImportedFilesBatchMock).not.toHaveBeenCalled();
  });

  /** A loaded `report.html`, with the real content checks installed. */
  async function loadReport() {
    const { createFileMetaHelper } = await import('../uploadMeta');
    const fileMetaHelper = createFileMetaHelper();
    Object.assign(window, { fileMetaHelper });
    processorMock.fileStack = [
      { file: html('report.html', 'loaded'), name: 'report.html', type: 'attr' }
    ];
    return fileMetaHelper;
  }

  it('offers retry for a file refused by name whose content is not loaded', async () => {
    await loadReport();
    const module = await import('./handleFiles');
    const { useTableStore } = await import('../store/useTableStore');
    const changed = html('report.html', 'changed');

    await module.handleFiles([changed]);

    expect(useTableStore.getState().importStatus).toMatchObject({ canRetry: true, kind: 'error' });
    module.retryFailedFiles();
    await vi.waitFor(() => expect(processImportedFilesBatchMock).toHaveBeenCalled());
    expect(processImportedFilesBatchMock.mock.calls[0]?.[0]).toMatchObject({ files: [changed] });
  });

  it('keeps that retry in the final status when another file is imported', async () => {
    await loadReport();
    const module = await import('./handleFiles');
    const { takePendingImportNotices } = await import('../lib/importNotices');

    await module.handleFiles([html('report.html', 'changed'), html('other.html', 'other')]);

    expect(takePendingImportNotices().canRetry).toBe(true);
  });

  it.each([
    ['the loaded file', [html('report.html', 'loaded')]],
    ['also selected under another name', [html('report.html', 'new'), html('copy.html', 'new')]]
  ])('does not offer retry when the refused content is %s', async (_case, files) => {
    await loadReport();
    const module = await import('./handleFiles');
    const { takePendingImportNotices } = await import('../lib/importNotices');
    const { useTableStore } = await import('../store/useTableStore');

    await module.handleFiles(files);
    processImportedFilesBatchMock.mockClear();
    module.retryFailedFiles();

    expect(useTableStore.getState().importStatus.canRetry).toBe(false);
    expect(takePendingImportNotices().canRetry).toBe(false);
    expect(processImportedFilesBatchMock).not.toHaveBeenCalled();
  });

  it('does not offer that retry when contents cannot be compared', async () => {
    await loadReport();
    vi.spyOn(crypto, 'subtle', 'get').mockReturnValue(undefined!);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const module = await import('./handleFiles');
    const { useTableStore } = await import('../store/useTableStore');

    await module.handleFiles([html('report.html', 'loaded')]);
    vi.restoreAllMocks();

    expect(useTableStore.getState().importStatus.canRetry).toBe(false);
  });

  it('retries the files of the status that offers it, not of the latest selection', async () => {
    await loadReport();
    const module = await import('./handleFiles');
    const { continueImportFlowProcessing } = await import('../lib/importFlowBridge');
    Object.assign(processorMock, { mergeData: vi.fn(), mergedData: [{ Name: 'Player', UID: 1 }] });
    const changed = html('report.html', 'changed');
    // The first run's final status waits, as it does behind the language choice.
    await module.handleFiles([changed, html('other.html', 'other')]);
    await module.handleFiles([
      new File([new Uint8Array(IMPORT_LIMITS.importFileSizeBytes + 1)], 'huge.html')
    ]);
    processImportedFilesBatchMock.mockClear();

    continueImportFlowProcessing();
    module.retryFailedFiles();

    await vi.waitFor(() => expect(processImportedFilesBatchMock).toHaveBeenCalled());
    expect(processImportedFilesBatchMock.mock.calls[0]?.[0]).toMatchObject({ files: [changed] });
  });

  it('keeps the claim of a file that another run is still importing', async () => {
    const fileMetaHelper = await loadReport();
    const running = html('report.html', 'running');
    await fileMetaHelper.isDuplicateOrClaim(running, () => []);
    const module = await import('./handleFiles');

    await module.handleFiles([running]);

    const copy = html('copy.html', 'running');
    expect(await fileMetaHelper.isDuplicateOrClaim(copy, () => [])).toBe(true);
  });
});
