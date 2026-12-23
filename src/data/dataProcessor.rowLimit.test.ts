// @vitest-environment jsdom
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import './goldenLegacyGlobals';
import { silenceConsole } from '../test/silenceConsole';

import { processor } from './dataProcessor';
import { isImportRowLimitError } from './importErrors';

// The guard is the same at any limit; a small limit keeps the test table small.
const { ROW_LIMIT } = vi.hoisted(() => ({ ROW_LIMIT: 2 }));

vi.mock('@/config/importLimits', async (importOriginal) => {
  const actual = await importOriginal<{ IMPORT_LIMITS: Record<string, number> }>();
  return {
    IMPORT_LIMITS: { ...actual.IMPORT_LIMITS, importRowCount: ROW_LIMIT }
  };
});

const PUBLIC_DIR = path.join(fileURLToPath(import.meta.url), '..', '..', '..', 'public');

function tableWithRows(count: number): string {
  const rows = '<tr><td>1</td><td>Player</td></tr>'.repeat(count);
  return `<table><tr><th>UID</th><th>Name</th></tr>${rows}</table>`;
}

describe('DataProcessor.parseHTML row limit and detected language', () => {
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

    expect(isImportRowLimitError(rejection)).toBe(true);
    expect(rejection).toHaveProperty('message', 'import_too_many_rows');
    expect(processor.detectedFileLanguages).toEqual([]);
    expect(processor.fileStack).toEqual([]);
  });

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
