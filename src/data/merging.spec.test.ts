// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { createCleanValue } from './cleanValue';
import { mergeProcessorData } from './mergeData';
import { parseFeet } from './parseFeet';
import { parsePositions } from './parsePositions';

import type { ColumnSchema } from './mergeStatRows';
import type { PlayerRow } from './playerRow';

import '@/schema/schemaRegistry.js';

/** The worked examples of docs/domain/merging.md, computed by hand from the rules there. */

declare global {
  interface Window {
    SchemaRegistry: new () => ColumnSchema;
  }
}

const schemaRegistry = new window.SchemaRegistry();

type FileType = 'attr' | 'both' | 'stats';
interface ListedFile {
  parsedData: PlayerRow[];
  type: FileType;
}

const file = (type: FileType, ...parsedData: PlayerRow[]): ListedFile => ({ parsedData, type });

const isRow = (value: unknown): value is PlayerRow => typeof value === 'object' && value !== null;

/** Merges a file list, the highest file first, as the app collects it. */
function merge(mode: 'combine' | 'overwrite', fileStack: ListedFile[]): PlayerRow[] {
  const rowsOf = (kind: 'attr' | 'stats') =>
    fileStack
      .toReversed()
      .flatMap(({ parsedData, type }) => (type === kind || type === 'both' ? parsedData : []));
  const merged: unknown[] = mergeProcessorData(
    {
      attributes: rowsOf('attr'),
      cleanValue: createCleanValue(new Map()),
      fileStack,
      parseFeet,
      parsePositions,
      schemaRegistry,
      stats: rowsOf('stats')
    },
    mode === 'combine'
  );
  return merged.filter(isRow);
}

const MODES = ['overwrite', 'combine'] as const;

/** The player combined from one statistics file per row, the highest first. */
const played = (rows: PlayerRow[]) =>
  merge(
    'combine',
    rows.map((row) => file('stats', { UID: '7', ...row }))
  )[0];

const byUid = (merged: PlayerRow[]) =>
  merged.toSorted((left, right) =>
    JSON.stringify(left.UID).localeCompare(JSON.stringify(right.UID))
  );

describe('identity of a player', () => {
  it.each(MODES)('joins rows by UID, whatever the name, in %s mode', (mode) => {
    const merged = merge(mode, [
      file('attr', { Name: 'J. Kowalski', Pac: 12, UID: '7' }),
      file('stats', { Mins: 900, Name: 'Jan Kowalski', UID: '7' })
    ]);

    expect(merged).toHaveLength(1);
    expect(merged[0]).toMatchObject({ Mins: 900, Name: 'J. Kowalski', Pac: 12 });
  });

  it.each(MODES)('keeps two UIDs with one name apart in %s mode', (mode) => {
    const merged = merge(mode, [
      file('attr', { Name: 'Jan', UID: '1' }, { Name: 'Jan', UID: '2' })
    ]);

    expect(merged).toHaveLength(2);
  });

  it.each(MODES)('leaves out a row without a UID in %s mode', (mode) => {
    expect(merge(mode, [file('attr', { Name: 'Jan' })])).toEqual([]);
  });
});

describe('rates without a divisor', () => {
  it('takes the rate of the highest file when no file has minutes', () => {
    expect(
      played([
        { 'Int/90': '2.00', Mins: 0 },
        { 'Int/90': '1.00', Mins: 0 }
      ])
    ).toMatchObject({ 'Int/90': '2.00' });
  });

  it('derives no percentage from zero attempts', () => {
    const merged = played([
      { Mins: 900, 'Pas %': '-', 'Pas A': 0, 'Ps C': 0 },
      { Mins: 900, 'Pas %': '-', 'Pas A': 0, 'Ps C': 0 }
    ]);

    expect(merged?.['Pas %']).not.toBe('NaN');
  });

  it('counts completed passes only where the attempts are known', () => {
    expect(
      played([
        { Mins: 900, 'Pas %': '50', 'Pas A': 20, 'Ps C': 10 },
        { Mins: 900, 'Pas %': '-', 'Pas A': '-', 'Ps C': 5 }
      ])
    ).toMatchObject({ 'Pas %': '50.0' });
  });
});

describe('a rate column without a number', () => {
  it.each([
    ['abc', 'def'],
    ['-', 'N/A']
  ])('takes the newest of the cells %s and %s', (older, newer) => {
    // The first row is the highest file, so the newest.
    const merged = played([
      { 'Int/90': newer, Mins: 900 },
      { 'Int/90': older, Mins: 900 }
    ]);

    expect(merged?.['Int/90']).toBe(newer);
  });
});

describe('overwrite mode', () => {
  it('replaces the whole row of a lower file of the same kind', () => {
    const [merged] = merge('overwrite', [
      file('stats', { Gls: 5, Mins: 900, UID: '7' }),
      file('stats', { Ast: 2, Gls: 3, Mins: 1800, UID: '7' })
    ]);

    expect(merged).toMatchObject({ Gls: 5, Mins: 900 });
    expect(merged).not.toHaveProperty('Ast');
  });

  it('lays a higher file over a lower one of the other kind column by column', () => {
    const [merged] = merge('overwrite', [
      file('attr', { Club: 'New', Pac: 12, UID: '7' }),
      file('stats', { Club: 'Old', Gls: 3, UID: '7' })
    ]);

    expect(merged).toMatchObject({ Club: 'New', Gls: 3, Pac: 12 });
  });
});

describe('combine mode', () => {
  it('adds totals and computes the rate from them', () => {
    // 9 goals in 2700 minutes
    expect(
      played([
        { Gls: 5, 'Gls/90': '0.50', Mins: 900 },
        { Gls: 4, 'Gls/90': '0.20', Mins: 1800 }
      ])
    ).toMatchObject({ Gls: 9, 'Gls/90': '0.30', Mins: 2700 });
  });

  it('weighs a rate by minutes', () => {
    // (7.0 * 900 + 8.5 * 1800) / 2700
    expect(
      played([
        { Mins: 900, statistic_average_rating: 7 },
        { Mins: 1800, statistic_average_rating: 8.5 }
      ])
    ).toMatchObject({ statistic_average_rating: '8.00' });
  });

  it('computes a percentage from the summed parts', () => {
    // 90 of 150 passes, not the mean of 80% and 20%
    expect(
      played([
        { Mins: 900, 'Pas %': '80', 'Pas A': 100, 'Ps C': 80 },
        { Mins: 900, 'Pas %': '20', 'Pas A': 50, 'Ps C': 10 }
      ])
    ).toMatchObject({ 'Pas %': '60.0' });
  });

  it('counts only the minutes of the files that have a column', () => {
    const merged = played([{ Mins: 900, xA: 3, 'xA/90': '0.30' }, { Mins: 1800 }]);

    expect(merged).toMatchObject({ Mins: 2700, statMinutes: { xA: 900 }, xA: 3, 'xA/90': '0.30' });
  });

  it('counts a "-" cell as zero over the minutes of its file', () => {
    // 3 goals in 2700 minutes
    const merged = played([
      { Gls: 3, 'Gls/90': '0.30', Mins: 900 },
      { Gls: '-', 'Gls/90': '-', Mins: 1800 }
    ]);

    expect(merged).toMatchObject({ Gls: 3, 'Gls/90': '0.10' });
    expect(merged).not.toHaveProperty('statMinutes');
  });

  it('takes an attribute from the highest file with a value', () => {
    const [merged] = merge('combine', [
      file('attr', { Pac: 15, Str: '-', UID: '7' }),
      file('attr', { Pac: 12, Str: 9, UID: '7' })
    ]);

    expect(merged).toMatchObject({ Pac: 15, Str: 9 });
  });

  it('takes a range, its bounds and its text from one file', () => {
    const [merged] = merge('combine', [
      file('attr', { Pac: '10-12', UID: '7', basic_transfer_value: 1600 }),
      file('attr', {
        Pac: 14,
        UID: '7',
        basic_transfer_value: 22_000,
        basic_transfer_value_high: 35_000,
        basic_transfer_value_low: 9000
      })
    ]);

    expect(merged).toMatchObject({ Pac: '10-12', basic_transfer_value: 1600 });
    expect(merged).not.toHaveProperty('basic_transfer_value_low');
    expect(merged).not.toHaveProperty('basic_transfer_value_high');
  });

  it('changes no rate and doubles the totals when the same rows come twice', () => {
    const row = { Gls: 5, 'Gls/90': '0.50', Mins: 900, 'Pas A': 100, 'Pas %': '80.0', 'Ps C': 80 };

    expect(played([row, row])).toMatchObject({
      Gls: 10,
      'Gls/90': '0.50',
      Mins: 1800,
      'Pas %': '80.0'
    });
  });

  it('gives the same player whatever the order of the rows in a file', () => {
    const rows = [
      { Gls: 1, 'Gls/90': '0.10', Mins: 900, UID: '1' },
      { Gls: 2, 'Gls/90': '0.20', Mins: 900, UID: '2' }
    ];
    const lower = file('stats', { Gls: 4, 'Gls/90': '0.20', Mins: 1800, UID: '1' });

    expect(byUid(merge('combine', [file('stats', ...rows.toReversed()), lower]))).toEqual(
      byUid(merge('combine', [file('stats', ...rows), lower]))
    );
  });
});
