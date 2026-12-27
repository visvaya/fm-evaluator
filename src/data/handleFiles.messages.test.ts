// @vitest-environment jsdom
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { setLocale } from '@/i18n';
import { useTableStore } from '@/store/useTableStore';
import { loadCatalogs } from '@/test/loadCatalogs';

const { processImportedFilesBatchMock, processorMock } = vi.hoisted(() => ({
  processImportedFilesBatchMock: vi.fn(),
  processorMock: {
    attributes: [] as unknown[],
    detectedFileLanguages: [] as string[],
    forgetBulkFormatSettings: vi.fn(),
    fileStack: [] as Record<string, unknown>[],
    parseHTML: vi.fn(),
    stats: [] as unknown[]
  }
}));

vi.mock('./dataProcessor', () => ({ processor: processorMock }));

vi.mock('./importRuntime', async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    continueImportAfterParsing: vi.fn().mockResolvedValue(undefined),
    processImportedFilesBatch: processImportedFilesBatchMock
  };
});

import { handleFiles } from './handleFiles';

const filesOf = (count: number): File[] =>
  Array.from(
    { length: count },
    (_value, index) => new File(['<table></table>'], `file-${index}.html`, { type: 'text/html' })
  );

async function processingMessage(files: File[]): Promise<string> {
  const messages: string[] = [];
  const stop = useTableStore.subscribe(({ importStatus }) => {
    if (importStatus.kind === 'processing') messages.push(importStatus.message);
  });
  await handleFiles(files);
  stop();
  return messages[0] ?? '';
}

describe('handleFiles processing status text', () => {
  beforeAll(() => loadCatalogs('pl'));

  beforeEach(() => {
    processImportedFilesBatchMock.mockReset().mockResolvedValue({
      cancelled: false,
      errors: [],
      failedFiles: [],
      importedFiles: [],
      nonRetryableErrors: [],
      processedCount: 0,
      structureHashes: new Map()
    });
    processorMock.detectedFileLanguages = [];
    processorMock.fileStack = [];
    delete (window as unknown as { fileMetaHelper?: unknown }).fileMetaHelper;
    document.body.innerHTML = '';
  });

  it.each([
    [1, 'Przetwarzanie 1 pliku...'],
    [2, 'Przetwarzanie 2 plików...'],
    [5, 'Przetwarzanie 5 plików...']
  ])('uses Polish plural forms for %i files', async (count, expected) => {
    await setLocale('pl');

    expect(await processingMessage(filesOf(count))).toBe(expected);
  });

  it.each([
    [1, 'Processing 1 file...'],
    [2, 'Processing 2 files...'],
    [5, 'Processing 5 files...']
  ])('uses English plural forms for %i files', async (count, expected) => {
    await setLocale('en');

    expect(await processingMessage(filesOf(count))).toBe(expected);
  });
});
