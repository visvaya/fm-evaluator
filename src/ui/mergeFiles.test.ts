// @vitest-environment jsdom
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import '@/data/goldenLegacyGlobals';
import { processor } from '@/data/dataProcessor';

import { FileStackManager } from './fileStack';

const PUBLIC_DIR = path.join(fileURLToPath(import.meta.url), '..', '..', '..', 'public');

/** A file with both an attribute and statistics, so it lands in both collections. */
async function importExport(name: string, goals: number, append: boolean): Promise<void> {
  const html = `<table>
    <tr><th>UID</th><th>Name</th><th>Fin</th><th>Gls</th><th>Mins</th></tr>
    <tr><td>1</td><td>Jan</td><td>10</td><td>${goals}</td><td>900</td></tr>
  </table>`;
  await processor.parseHTML(html, null, append, new File([html], name));
}

function merged(mergeMode: boolean): unknown {
  processor.mergeData(mergeMode);
  return processor.mergedData[0];
}

describe('DataProcessor with several files', () => {
  beforeEach(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (input: string) => {
      const body = await readFile(path.join(PUBLIC_DIR, input), 'utf8');
      return new Response(body, { headers: { 'Content-Type': 'application/json' }, status: 200 });
    });
    vi.stubGlobal('processor', processor);
    processor.fileStack = [];
    await importExport('first.html', 1, false);
    await importExport('second.html', 2, true);
    await importExport('third.html', 4, true);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('counts every file once in combine mode and forgets a removed file', async () => {
    expect(merged(true)).toMatchObject({ Gls: 7, Mins: 2700 });

    await new FileStackManager().remove(0);

    expect(merged(true)).toMatchObject({ Gls: 3, Mins: 1800 });
  });

  it('lets the newest upload win in replace mode', () => {
    expect(merged(false)).toMatchObject({ Gls: 4 });
  });
});
