// @vitest-environment jsdom
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import '@/data/goldenLegacyGlobals';
import { processor } from '@/data/dataProcessor';

import { silenceConsole } from '../test/silenceConsole';

import { FileStackManager } from './fileStack';

const PUBLIC_DIR = path.join(fileURLToPath(import.meta.url), '..', '..', '..', 'public');

async function importHtml(name: string, rows: string, append: boolean): Promise<void> {
  const html = `<table>${rows}</table>`;
  await processor.parseHTML(html, null, append, new File([html], name));
}

/** A file with both an attribute and statistics, so it lands in both collections. */
async function importExport(name: string, goals: number, append: boolean): Promise<void> {
  await importHtml(
    name,
    `<tr><th>UID</th><th>Name</th><th>Fin</th><th>Gls</th><th>Mins</th></tr>
    <tr><td>1</td><td>Jan</td><td>10</td><td>${goals}</td><td>900</td></tr>`,
    append
  );
}

function merged(mergeMode: boolean): unknown {
  processor.mergeData(mergeMode);
  return processor.mergedData[0];
}

describe('DataProcessor with several files', () => {
  beforeEach(async () => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    silenceConsole('warn', '[DataProcessor] WorkerParser not found');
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

  it('lets the file moved to the top win in replace mode', () => {
    new FileStackManager().reorder(2, 0);

    expect(merged(false)).toMatchObject({ Gls: 1 });
  });

  it('lets the newest upload win in replace mode', () => {
    expect(merged(false)).toMatchObject({ Gls: 4 });
  });

  it('only lays the fields of a basic-only file over the other rows', async () => {
    await importHtml(
      'basic.html',
      '<tr><th>UID</th><th>Name</th><th>Club</th></tr><tr><td>1</td><td>Jan</td><td>Legia</td></tr>',
      true
    );

    expect(merged(false)).toMatchObject({ Club: 'Legia', Fin: 10, Gls: 4, Mins: 900 });
  });

  it.each([
    ['replace', false],
    ['combine', true]
  ])(
    'takes a shared column from the higher statistics file in %s mode',
    async (_mode, mergeMode) => {
      processor.fileStack = [];
      processor.attributes = [];
      processor.stats = [];
      await importHtml(
        'attributes.html',
        `<tr><th>UID</th><th>Name</th><th>Club</th><th>Fin</th><th>Pac</th><th>Acc</th></tr>
      <tr><td>1</td><td>Jan</td><td>Legia</td><td>10</td><td>11</td><td>12</td></tr>`,
        false
      );
      await importHtml(
        'statistics.html',
        `<tr><th>UID</th><th>Name</th><th>Club</th><th>Gls</th><th>Ast</th><th>Mins</th></tr>
      <tr><td>1</td><td>Jan</td><td>Lech</td><td>3</td><td>2</td><td>900</td></tr>`,
        true
      );

      expect(processor.fileStack.map(({ type }): unknown => type)).toEqual(['stats', 'attr']);
      expect(merged(mergeMode)).toMatchObject({ Club: 'Lech', Fin: 10, Gls: 3 });
    }
  );

  it('keeps the players of a basic-only file that is alone', async () => {
    processor.fileStack = [];
    await importHtml(
      'basic.html',
      '<tr><th>UID</th><th>Name</th><th>Club</th></tr><tr><td>1</td><td>Jan</td><td>Legia</td></tr>',
      false
    );

    expect(merged(false)).toMatchObject({ Club: 'Legia', UID: '1' });
  });
});
