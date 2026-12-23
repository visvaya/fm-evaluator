// @vitest-environment jsdom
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

const {
  attachFileStackDragDropMock,
  changePageMock,
  getFilteredDataMock,
  MockDataTransfer,
  processImportedFilesBatchMock,
  processorMock,
  renderActiveFileStackStateMock,
  reorderFileStackItemsMock,
  runAnalysisMock,
  scheduleTableRenderMock
} = vi.hoisted(() => {
  class MockDataTransferImpl {
    private _files: File[] = [];
    items = { add: (f: File) => this._files.push(f) };
    get files() {
      return this._files;
    }
  }
  return {
    attachFileStackDragDropMock: vi.fn(),
    changePageMock: vi.fn(),
    getFilteredDataMock: vi.fn(() => Array.from({ length: 40 }, () => ({}))),
    MockDataTransfer: MockDataTransferImpl,
    processImportedFilesBatchMock: vi.fn().mockResolvedValue({
      cancelled: false,
      errors: [],
      failedFiles: [],
      filesWithErrors: new Map(),
      importedFiles: [],
      loadedTypes: [],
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
    },
    renderActiveFileStackStateMock: vi.fn(),
    reorderFileStackItemsMock: vi.fn(),
    runAnalysisMock: vi.fn(),
    scheduleTableRenderMock: vi.fn()
  };
});

vi.mock('../ui/tableOrchestrator', () => ({
  changePage: changePageMock,
  runAnalysis: runAnalysisMock,
  scheduleTableRender: scheduleTableRenderMock
}));

vi.mock('../ui/filterData', () => ({
  getFilteredData: getFilteredDataMock
}));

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

vi.mock('../ui/dragDrop', () => ({
  setupFileStackDragAndDrop: vi.fn()
}));

vi.mock('../ui/fileStackCards', () => ({
  fileStackTypeLabels: { modal: {} },
  renderFileStackCards: vi.fn(() => '<div class="file-card"></div>')
}));

vi.mock('../ui/fileStackState', () => ({
  reorderFileStackItems: reorderFileStackItemsMock
}));

vi.mock('../ui/fileStackUi', () => ({
  attachFileStackDragDrop: attachFileStackDragDropMock,
  renderActiveFileStackState: renderActiveFileStackStateMock
}));

vi.mock('../lib/legacyActionBridge', () => ({
  continueImportFlowProcessing: vi.fn(),
  rerunCurrentAnalysis: vi.fn()
}));

// The first import of handleFiles transforms its whole module graph; under machine load that took
// longer than the default test timeout, so the import is warmed once with its own hook timeout.
const MODULE_IMPORT_TIMEOUT_MS = 60_000;

describe('handleFiles pagination bridge', () => {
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
    (global as any).DataTransfer = MockDataTransfer;
    document.body.innerHTML = `
      <select id="position-select"><option value="BEST">BEST</option></select>
      <select id="engine-select"><option value="FMTweak">FMTweak</option></select>
      <input id="rows-per-page" type="number" value="10" />
      <input id="page-number" type="number" value="1" />
      <button id="page-first"></button>
      <button id="page-prev"></button>
      <button id="page-next"></button>
      <button id="page-last"></button>
      <div id="retry-error-container" class="hidden"><button id="retry-files-btn"></button></div>
      <div id="file-stack-modal"></div>
      <div id="merge-mode-selection-modal" class="hidden"></div>
    `;
    (window as any).persistUIState = vi.fn();
  });

  it('routes page button clicks through imported changePage', async () => {
    await import('./handleFiles');

    document.getElementById('page-next')?.dispatchEvent(new MouseEvent('click', { bubbles: true }));

    expect(changePageMock).toHaveBeenCalledWith('next');
  });

  it('uses imported getFilteredData and scheduleTableRender for page input changes', async () => {
    const { store } = await import('../store/tableStore');
    store.rowsPerPage = 10;
    await import('./handleFiles');

    const pageNumberInput = document.getElementById('page-number') as HTMLInputElement;
    pageNumberInput.value = '3';
    pageNumberInput.dispatchEvent(new Event('blur', { bubbles: true }));

    expect(getFilteredDataMock).toHaveBeenCalled();
    expect(scheduleTableRenderMock).toHaveBeenCalled();
    expect(store.currentPage).toBe(3);
  });

  it('routes engine and position changes through imported runAnalysis', async () => {
    await import('./handleFiles');

    document
      .getElementById('position-select')
      ?.dispatchEvent(new Event('change', { bubbles: true }));
    document.getElementById('engine-select')?.dispatchEvent(new Event('change', { bubbles: true }));

    expect(runAnalysisMock).toHaveBeenCalledTimes(2);
  });

  it('routes file-stack modal reorder through shared file stack helpers', async () => {
    processorMock.fileStack = [
      { name: 'a.html', type: 'attr' },
      { name: 'b.html', type: 'stats' }
    ];
    let reorderCallback: null | ((from: number, to: number) => void) = null;
    attachFileStackDragDropMock.mockImplementation((_containerId, onReorder) => {
      reorderCallback = onReorder;
    });

    const module = await import('./handleFiles');
    module.renderFileStackModal();
    reorderCallback?.(0, 1);

    expect(renderActiveFileStackStateMock).toHaveBeenCalled();
    expect(attachFileStackDragDropMock).toHaveBeenCalledWith(
      'file-stack-modal',
      expect.any(Function)
    );
    expect(reorderFileStackItemsMock).toHaveBeenCalledWith(processorMock, 0, 1);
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
        nonRetryableErrors: [],
        processedCount: 1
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
        filesWithErrors: new Map(),
        importedFiles: [],
        loadedTypes: [],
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
      filesWithErrors: new Map([[error, rowLimited]]),
      importedFiles: [],
      loadedTypes: [],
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
      filesWithErrors: new Map(),
      importedFiles: [accepted],
      loadedTypes: ['attr'],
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
      filesWithErrors: new Map([[error, rejected]]),
      importedFiles: [accepted],
      loadedTypes: ['attr'],
      nonRetryableErrors: [],
      processedCount: 2,
      structureHashes: new Map()
    });
    const module = await import('./handleFiles');
    const { takePendingImportNotices } = await import('../lib/importNotices');

    await module.handleFiles([accepted, rejected]);

    expect(takePendingImportNotices()).toEqual({
      canRetry: true,
      notices: [error]
    });
  });

  it('retries duplicate files through exported retryFailedFiles with force flag', async () => {
    processorMock.fileStack = [{ name: 'duplicate.html', type: 'attr' }];
    const addAudit = vi.fn();
    const auditWindow = window as unknown as { addAudit?: typeof addAudit };
    auditWindow.addAudit = addAudit;
    const finishedRuns = () =>
      addAudit.mock.calls.filter(([event]) => event === 'files_processing_finished').length;
    const module = await import('./handleFiles');
    const { useTableStore } = await import('../store/useTableStore');

    await module.handleFiles([
      new File(['<table></table>'], 'duplicate.html', { type: 'text/html' })
    ]);

    expect(useTableStore.getState().importStatus.canRetry).toBe(true);
    expect(document.getElementById('retry-error-container')?.classList.contains('hidden')).toBe(
      false
    );

    // Retrying triggers handleFiles again with force=true, bypassing duplicate check
    processImportedFilesBatchMock.mockClear();
    module.retryFailedFiles();
    // The retry starts handleFiles without returning its promise. Wait until the retried run has
    // finished, so it cannot touch window after the test environment is torn down.
    await vi.waitFor(() => expect(finishedRuns()).toBe(2));

    expect(processImportedFilesBatchMock).toHaveBeenCalledTimes(1);
    delete auditWindow.addAudit;
  });
});
