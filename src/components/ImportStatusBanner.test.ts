// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useTableStore } from '@/store/useTableStore';

import { silenceConsole } from '../test/silenceConsole';

import { ImportStatusBanner } from './ImportStatusBanner';

const { MockDataTransfer, processorMock } = vi.hoisted(() => {
  class MockDataTransferImpl {
    private addedFiles: File[] = [];
    items = { add: (file: File) => this.addedFiles.push(file) };
    get files() {
      return this.addedFiles;
    }
  }
  return {
    MockDataTransfer: MockDataTransferImpl,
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

vi.mock('@/hooks/useUiText', () => ({
  useUiText: () => (key: string) => key
}));

vi.mock('../data/dataProcessor', () => ({ processor: processorMock }));

vi.mock('../ui/tableOrchestrator', () => ({
  changePage: vi.fn(),
  runAnalysis: vi.fn(),
  scheduleTableRender: vi.fn()
}));

vi.mock('../ui/filterData', () => ({
  getFilteredData: vi.fn(() => [])
}));

vi.mock('../ui/dragDrop', () => ({
  setupFileStackDragAndDrop: vi.fn()
}));

vi.mock('../ui/fileStackCards', () => ({
  fileStackTypeLabels: { modal: {} },
  renderFileStackCards: vi.fn(() => '')
}));

vi.mock('../ui/fileStackState', () => ({
  reorderFileStackItems: vi.fn()
}));

vi.mock('../ui/fileStackUi', () => ({
  attachFileStackDragDrop: vi.fn(),
  renderActiveFileStackState: vi.fn()
}));

describe('ImportStatusBanner', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    vi.stubGlobal('DataTransfer', MockDataTransfer);
    processorMock.attributes = [{}];
    processorMock.detectedFileLanguages = [];
    processorMock.fileStack = [];
    processorMock.mergedData = [];
    processorMock.parseHTML = vi.fn();
    processorMock.stats = [];
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('lists the details of a successful import under its message', () => {
    useTableStore.setState({
      importStatus: {
        canRetry: false,
        details: ['long.html: cells were cut'],
        kind: 'success',
        message: 'Imported 5 player rows.'
      }
    });

    act(() => {
      root.render(createElement(ImportStatusBanner));
    });

    const status = container.querySelector('#upload-status-text');
    expect(status?.querySelector('li')?.textContent).toBe('long.html: cells were cut');
    expect(container.querySelector('#error-log')?.className).toBe('hidden');
  });

  it('keeps the details of an error in the error log only', () => {
    useTableStore.setState({
      importStatus: {
        canRetry: false,
        details: ['broken.html: no table'],
        kind: 'error',
        message: 'Import completed with errors.'
      }
    });

    act(() => {
      root.render(createElement(ImportStatusBanner));
    });

    expect(container.querySelector('#upload-status-text li')).toBeNull();
    expect(container.querySelector('#error-log')?.textContent).toBe('broken.html: no table');
  });

  it('retries only the failed file once with force from the final status of a mixed selection', async () => {
    const consoleError = silenceConsole('error', '[handleFiles] Error processing file:');
    const { continueImportFlowProcessing } = await import('../lib/importFlowBridge');
    const { registerLegacyActionBridge } = await import('../lib/legacyActionBridge');
    registerLegacyActionBridge({ continueImportFlow: continueImportFlowProcessing });
    const { handleFiles } = await import('../data/handleFiles');
    const addAudit = vi.fn();
    vi.stubGlobal('addAudit', addAudit);
    const finishedRuns = () =>
      addAudit.mock.calls.filter(([event]) => event === 'files_processing_finished').length;
    const broken = new File(['<table>broken</table>'], 'broken.html', { type: 'text/html' });
    const valid = new File(['<table>valid</table>'], 'valid.html', { type: 'text/html' });
    processorMock.mergeData = vi.fn(() => {
      processorMock.mergedData = [{ Name: 'Imported Player', UID: 1 }];
    });
    processorMock.parseHTML = vi
      .fn()
      .mockRejectedValueOnce(new Error('parse failed'))
      .mockResolvedValue({ type: 'attr' });

    await handleFiles([broken, valid]);

    expect(useTableStore.getState().importStatus).toEqual({
      canRetry: true,
      retryFiles: [broken],
      details: ['broken.html: parse failed'],
      kind: 'success',
      message: 'Imported 1 player rows.'
    });

    act(() => {
      root.render(createElement(ImportStatusBanner));
    });

    expect(container.querySelector('#retry-error-container')?.classList.contains('hidden')).toBe(
      false
    );
    const retryButton = container.querySelector<HTMLButtonElement>('#retry-files-btn');
    expect(retryButton?.classList.contains('hidden')).toBe(false);
    expect(container.querySelector('#upload-status-text li')?.textContent).toBe(
      'broken.html: parse failed'
    );

    // A retry without force would refuse the failed file as a duplicate again.
    processorMock.fileStack = [{ name: 'broken.html', type: 'attr' }];
    const parseCallsBeforeRetry = processorMock.parseHTML.mock.calls.length;
    act(() => {
      retryButton?.dispatchEvent(new MouseEvent('click', { bubbles: true }));
    });
    await act(() => vi.waitFor(() => expect(finishedRuns()).toBe(2)));

    expect(
      processorMock.parseHTML.mock.calls.slice(parseCallsBeforeRetry).map((call) => {
        const file: unknown = call[3];
        return file instanceof File ? file.name : undefined;
      })
    ).toEqual(['broken.html']);
    expect(consoleError).toHaveBeenCalledWith(
      expect.stringContaining('[handleFiles] Error processing file:'),
      expect.any(String),
      expect.any(Error)
    );
  });
});
