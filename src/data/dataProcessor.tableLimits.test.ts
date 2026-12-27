// @vitest-environment jsdom
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { silenceConsole } from '../test/silenceConsole';

import { processor } from './dataProcessor';
import { isImportTableLimitError } from './importErrors';

// The guards are the same at any limit; small limits keep the test tables small.
const { COLUMN_LIMIT, ROW_LIMIT } = vi.hoisted(() => ({ COLUMN_LIMIT: 2, ROW_LIMIT: 2 }));

vi.mock('@/config/importLimits', async (importOriginal) => {
  const actual = await importOriginal<{ IMPORT_LIMITS: Record<string, number> }>();
  return {
    IMPORT_LIMITS: {
      ...actual.IMPORT_LIMITS,
      importColumnCount: COLUMN_LIMIT,
      importRowCount: ROW_LIMIT
    }
  };
});

const PUBLIC_DIR = path.join(fileURLToPath(import.meta.url), '..', '..', '..', 'public');

function tableWithRows(count: number): string {
  const rows = '<tr><td>1</td><td>Player</td></tr>'.repeat(count);
  return `<table><tr><th>UID</th><th>Name</th></tr>${rows}</table>`;
}

describe('DataProcessor.parseHTML table limits and detected language', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    silenceConsole('warn', '[DataProcessor] WorkerParser not found');
    vi.stubGlobal('fetch', async (input: string) => {
      const body = await readFile(path.join(PUBLIC_DIR, input), 'utf8');
      return new Response(body, { headers: { 'Content-Type': 'application/json' }, status: 200 });
    });
    processor.fileStack = [];
    processor.detectedFileLanguages = [];
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('rejects a table over the row limit without recording the detected language', async () => {
    const html = tableWithRows(ROW_LIMIT + 1);

    const rejection: unknown = await processor
      .parseHTML(html, null, false, new File([html], 'rows.html'))
      .then(
        () => null,
        (error: unknown) => error
      );

    expect(isImportTableLimitError(rejection)).toBe(true);
    expect(rejection).toHaveProperty('message', 'import_too_many_rows');
    expect(processor.detectedFileLanguages).toEqual([]);
    expect(processor.fileStack).toEqual([]);
  });

  it.each([
    ['', undefined],
    [' with a pre-mapped column map', { 0: 'basic_uid', 1: 'basic_name' }]
  ])(
    'rejects a table over the column limit%s before reading its headers',
    async (_name, preMappedColumnMap) => {
      const html = `<table><tr>${'<th>Name</th>'.repeat(COLUMN_LIMIT + 1)}</tr></table>`;
      const normalizeHeader = vi.spyOn(processor, 'normalizeHeader');

      await expect(
        processor.parseHTML(html, null, false, new File([html], 'columns.html'), preMappedColumnMap)
      ).rejects.toMatchObject({ code: 'import-table-limit', message: 'import_too_many_columns' });

      expect(normalizeHeader).not.toHaveBeenCalled();
      expect(processor.detectedFileLanguages).toEqual([]);
      expect(processor.fileStack).toEqual([]);
    }
  );

  it('records the detected language after a successful parse', async () => {
    const html = tableWithRows(ROW_LIMIT);

    await processor.parseHTML(html, null, false, new File([html], 'ok.html'));

    expect(processor.detectedFileLanguages).toHaveLength(1);
    expect(processor.fileStack).toHaveLength(1);
  });

  it('returns the structure hash and leaves recording the import to the caller', async () => {
    const html = tableWithRows(ROW_LIMIT);
    const recordFile = vi.fn().mockResolvedValue(undefined);
    const metaWindow = window as unknown as { fileMetaHelper?: { recordFile: typeof recordFile } };
    metaWindow.fileMetaHelper = { recordFile };

    const result = await processor
      .parseHTML(html, null, false, new File([html], 'ok.html'))
      .finally(() => {
        delete metaWindow.fileMetaHelper;
      });

    expect(result.structureHash).toEqual(expect.any(String));
    expect(recordFile).not.toHaveBeenCalled();
  });
});
