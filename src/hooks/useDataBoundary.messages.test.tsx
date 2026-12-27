// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { setLocale } from '@/i18n';
import { useTableStore } from '@/store/useTableStore';
import { loadCatalogs } from '@/test/loadCatalogs';

import { useDataBoundary } from './useDataBoundary';

vi.mock('../lib/importOnceStarted', () => ({
  importOnceStarted: vi.fn().mockResolvedValue(undefined)
}));

const filesOf = (count: number): File[] =>
  Array.from(
    { length: count },
    (_value, index) => new File(['<table></table>'], `file-${index}.html`, { type: 'text/html' })
  );

async function processingMessage(files: File[]): Promise<string> {
  let processFiles: ReturnType<typeof useDataBoundary>['processFiles'] | undefined;
  const Probe = () => {
    processFiles = useDataBoundary().processFiles;
    return null;
  };
  const root = createRoot(document.createElement('div'));
  act(() => root.render(<Probe />));
  await act(async () => {
    await processFiles?.(files);
  });
  const message = useTableStore.getState().importStatus.message;
  act(() => root.unmount());
  return message;
}

describe('useDataBoundary processing status text', () => {
  beforeAll(() => loadCatalogs('pl'));

  beforeEach(() => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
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

  it.each([
    [1, 'Processing 1 file...'],
    [2, 'Processing 2 files...']
  ])('falls back to English for %i files while no catalog is loaded', async (count, expected) => {
    vi.stubGlobal('i18n', { currentLanguage: 'pl', t: (key: string) => key });

    expect(await processingMessage(filesOf(count))).toBe(expected);
  });
});
