// @vitest-environment jsdom
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { processor } from '@/data/dataProcessor';

import { showImportedRows } from './importedRows';

const APP_DIR = path.join(fileURLToPath(import.meta.url), '..', '..', '..');

async function importRows(html: string) {
  processor.fileStack = [];
  await processor.parseHTML(html, null, false, new File([html], 'players.html'));
  processor.mergeData(true);
  return showImportedRows(processor.mergedData);
}

describe('showImportedRows', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    vi.stubGlobal('fetch', async (input: string) => {
      const body = await readFile(path.join(APP_DIR, 'public', input), 'utf8');
      return new Response(body, { headers: { 'Content-Type': 'application/json' }, status: 200 });
    });
  });

  afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
  });

  it('shows the cells of an export under the names the views read', async () => {
    const html = await readFile(
      path.join(APP_DIR, 'goldens', 'fixtures', 'fm-export-pl.html'),
      'utf8'
    );

    const rows = await importRows(html);

    expect(rows.find(({ uid }) => uid === '2000218701')).toMatchObject({
      age: 18,
      mins: 1740,
      position: 'P/OP (Ś)',
      value: '35 tys.\u00A0€ - 120 tys.\u00A0€',
      wage: 6250
    });
  });

  it('keeps a cell the export leaves empty missing and a zero a zero', async () => {
    const rows = await importRows(
      '<table><tr><th>UID</th><th>Name</th><th>DoB</th><th>Mins</th><th>Preferred Foot</th></tr>' +
        '<tr><td>1</td><td>Empty</td><td></td><td>-</td><td></td></tr>' +
        '<tr><td>2</td><td>Filled</td><td>3.4.2005 (21 years old)</td><td>0</td><td>Left</td></tr></table>'
    );
    // The processor keeps earlier files, so the rows of this one are read by their UID.
    const empty = rows.find(({ uid }) => uid === '1');
    const filled = rows.find(({ uid }) => uid === '2');

    const { age, foot, mins, value, wage } = empty ?? {};
    expect([age, mins, value, wage]).toEqual([undefined, undefined, undefined, undefined]);
    expect(foot || undefined).toBeUndefined();
    expect(empty?.position).toBeUndefined();
    expect(filled).toMatchObject({ age: 21, foot: 'Left', mins: 0 });
  });
});
