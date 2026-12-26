// @vitest-environment jsdom
// Wage ranges of an imported file against single wages: sorting and filtering compare amounts of
// one period, whatever period each cell is written in.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { beforeAll, describe, expect, it, vi } from 'vitest';
import * as z from 'zod';

import { defaultSettings } from '@/config/settingsModel';
import { store } from '@/store/tableStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useTableStore } from '@/store/useTableStore';

import '../data/goldenLegacyGlobals';
import { processor } from '../data/dataProcessor';

import { getFilteredData, getSortedData } from './filterData';

import type { Player } from './types';

const PUBLIC_DIR = path.join(fileURLToPath(import.meta.url), '..', '..', '..', 'public');
const WAGES = [
  ['weekly range', '£1K - £2K p/w'],
  ['monthly range', '£2K - £3K p/m'],
  ['weekly single', '£500 p/w'],
  ['yearly single', '£40,000 p/a']
];
const HTML = `<table><tr><th>UID</th><th>Name</th><th>Wage</th></tr>${WAGES.map(
  ([name, wage], uid) => `<tr><td>${uid + 1}</td><td>${name}</td><td>${wage}</td></tr>`
).join('')}</table>`;

const ROW = z.looseObject({
  basic_name: z.string(),
  basic_wage: z.number(),
  basic_wage_display: z.string().optional()
});

const FILE = z.looseObject({ parsedData: z.array(ROW) });
const NAMED = z.array(z.looseObject({ name: z.string() }));

const names = (rows: unknown) => NAMED.parse(rows).map((row) => row.name);

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  // No worker here: the import says so and parses on this thread.
  vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  vi.stubGlobal('fetch', async (input: string) => {
    const body = await readFile(path.join(PUBLIC_DIR, input), 'utf8');
    return new Response(body, { headers: { 'Content-Type': 'application/json' }, status: 200 });
  });
  processor.fileStack = [];
  await processor.parseHTML(HTML, null, false, new File([HTML], 'wages.html'));
  const [file] = z.array(FILE).parse(processor.fileStack);
  const imported = file?.parsedData ?? [];
  // The table shows a range as its text and a single wage as its number.
  useTableStore.setState({
    data: z.array(z.custom<Player>()).parse(
      imported.map((row) => ({
        ...row,
        name: row.basic_name,
        passesFilters: true,
        wage: row.basic_wage_display ?? row.basic_wage
      }))
    )
  });
  useSettingsStore.setState({ settings: { ...defaultSettings, minMins: null } });
});

describe('wage ranges of an imported file', () => {
  it('sorts them among single wages by the yearly amount', () => {
    store.currentSort = { col: 'wage', dir: 'desc' };
    expect(names(getSortedData(useTableStore.getState().data))).toEqual([
      'weekly range',
      'yearly single',
      'monthly range',
      'weekly single'
    ]);
  });

  it.each([
    [{ min: 50_000 }, ['weekly range']],
    [{ max: 36_000 }, ['monthly range', 'weekly single']],
    [{ max: 110_000, min: 20_000 }, WAGES.map(([name]) => name)]
  ])('filters them by %o a year', (filter, expected) => {
    store.activeFilters = { wage: filter };
    store.filterDirty = true;
    expect(names(getFilteredData())).toEqual(expected);
  });
});
