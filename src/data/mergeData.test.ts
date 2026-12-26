// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { createCleanValue } from './cleanValue';
import { deriveProcessorStats } from './deriveStats';
import { mergeProcessorData } from './mergeData';

import type { ColumnSchema } from './mergeStatRows';
import type { PlayerRow } from './playerRow';

import '@/schema/schemaRegistry.js';

declare global {
  interface Window {
    SchemaRegistry: new () => ColumnSchema;
  }
}

const schemaRegistry = new window.SchemaRegistry();

const plainNumber = (value: unknown) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isNaN(parsed) ? null : parsed;
};

const mergeAttributeRows = (attributes: PlayerRow[]): unknown[] =>
  mergeProcessorData(
    {
      attributes,
      cleanValue: plainNumber,
      fileStack: [],
      parseFeet: () => ({ left: 3, right: 4 }),
      parsePositions: (position) => [position].filter(Boolean).map(String),
      schemaRegistry,
      stats: []
    },
    true
  );

describe('mergeProcessorData money range bounds', () => {
  const single = { UID: '7', basic_transfer_value: 1600 };
  const ranged = {
    UID: '7',
    basic_transfer_value: 22_000,
    basic_transfer_value_high: 35_000,
    basic_transfer_value_low: 9000
  };

  it('drops the bounds of a range when the value comes from another export', () => {
    const [merged] = mergeAttributeRows([ranged, single]);
    expect(merged).toMatchObject({ basic_transfer_value: 1600 });
    expect(merged).not.toHaveProperty('basic_transfer_value_low');
    expect(merged).not.toHaveProperty('basic_transfer_value_high');
  });

  it('keeps the bounds of a value that only a statistics export supplies', () => {
    const [merged] = mergeProcessorData(
      {
        attributes: [],
        cleanValue: plainNumber,
        fileStack: [],
        parseFeet: () => ({ left: 3, right: 4 }),
        parsePositions: (position) => [position].filter(Boolean).map(String),
        schemaRegistry,
        stats: [{ ...ranged, Mins: '900' }]
      },
      true
    ) as unknown[];
    expect(merged).toMatchObject({
      basic_transfer_value_high: 35_000,
      basic_transfer_value_low: 9000
    });
  });

  it('drops the bounds when a single value equals the midpoint of a later range', () => {
    const [merged] = mergeAttributeRows([ranged, { UID: '7', basic_transfer_value: 22_000 }]);
    expect(merged).not.toHaveProperty('basic_transfer_value_low');
  });

  const statRow = (value: number) => ({
    ...ranged,
    Mins: '900',
    basic_transfer_value: value,
    basic_transfer_value_high: value + 1000,
    basic_transfer_value_low: value - 1000
  });

  it('takes money and its bounds from the newest of several statistics rows', () => {
    const [merged] = mergeProcessorData(
      {
        attributes: [],
        cleanValue: plainNumber,
        fileStack: [],
        parseFeet: () => ({ left: 3, right: 4 }),
        parsePositions: (position) => [position].filter(Boolean).map(String),
        schemaRegistry,
        stats: [statRow(10_000), statRow(20_000), statRow(30_000)]
      },
      true
    ) as unknown[];
    expect(merged).toMatchObject({
      basic_transfer_value: 30_000,
      basic_transfer_value_low: 29_000
    });
  });

  it('drops statistics bounds when a normal merge takes the attribute value', () => {
    const [merged] = mergeProcessorData(
      {
        attributes: [single],
        cleanValue: plainNumber,
        fileStack: [],
        parseFeet: () => ({ left: 3, right: 4 }),
        parsePositions: (position) => [position].filter(Boolean).map(String),
        schemaRegistry,
        stats: [ranged]
      },
      false
    ) as unknown[];
    expect(merged).toMatchObject({ basic_transfer_value: 1600 });
    expect(merged).not.toHaveProperty('basic_transfer_value_low');
  });

  it('shows the range text, not the midpoint, after a combine', () => {
    const row = {
      ...ranged,
      basic_transfer_value_display: '9K - 35K',
      basic_wage: 1500,
      basic_wage_display: '1K - 2K',
      'Transfer Value': 22_000,
      Wage: 1500
    };

    expect(mergeAttributeRows([row])[0]).toMatchObject(row);
  });

  it('keeps the bounds of the export the value comes from', () => {
    const [merged] = mergeAttributeRows([single, ranged]);
    expect(merged).toMatchObject(ranged);
  });
});

describe('mergeProcessorData', () => {
  it('aggregates merge-mode raw stats before deriving per-90 values', () => {
    const merged = mergeProcessorData(
      {
        attributes: [{ UID: '7', Name: 'Jan', Position: 'ST', 'Sec. Position': '' }],
        cleanValue: (value) => {
          if (value === null || value === undefined || value === '') {
            return null;
          }
          const parsed = Number(value);
          return Number.isNaN(parsed) ? null : parsed;
        },
        fileStack: [],
        parseFeet: () => ({ left: 3, right: 4 }),
        parsePositions: (position) => [position].filter(Boolean).map(String),
        schemaRegistry,
        stats: [
          {
            UID: '7',
            Mins: '90',
            Gls: '1',
            'Gls/90': '1.00',
            'Pas %': '80',
            'Ps C': '20',
            'Pas A': '25'
          },
          {
            UID: '7',
            Mins: '180',
            Gls: '2',
            'Gls/90': '1.00',
            'Pas %': '50',
            'Ps C': '15',
            'Pas A': '30'
          }
        ]
      },
      true
    );

    expect(merged).toHaveLength(1);
    expect(merged[0]).toEqual(
      expect.objectContaining({
        UID: '7',
        Gls: 3,
        'Gls/90': '1.00',
        'Pas %': '63.6',
        leftFootValue: 3,
        rightFootValue: 4
      })
    );
  });

  it('sums Ast (not the non-existent "As") across merged files', () => {
    const merged = mergeProcessorData(
      {
        attributes: [{ UID: '9', Name: 'Kasia', Position: 'AMC', 'Sec. Position': '' }],
        cleanValue: (value) => {
          if (value === null || value === undefined || value === '') return null;
          const parsed = Number(value);
          return Number.isNaN(parsed) ? null : parsed;
        },
        fileStack: [],
        parseFeet: () => ({ left: 3, right: 4 }),
        parsePositions: (position) => [position].filter(Boolean).map(String),
        schemaRegistry,
        stats: [
          { UID: '9', Ast: '2', Mins: '90' },
          { UID: '9', Ast: '3', Mins: '90' }
        ]
      },
      true
    );

    expect(merged[0]).toEqual(expect.objectContaining({ Ast: 5 }));
  });

  it('divides OP-KP % by Pas A, matching the single-file derivation formula', () => {
    const merged = mergeProcessorData(
      {
        attributes: [{ UID: '11', Name: 'Piotr', Position: 'MC', 'Sec. Position': '' }],
        cleanValue: (value) => {
          if (value === null || value === undefined || value === '') return null;
          const parsed = Number(value);
          return Number.isNaN(parsed) ? null : parsed;
        },
        fileStack: [],
        parseFeet: () => ({ left: 3, right: 4 }),
        parsePositions: (position) => [position].filter(Boolean).map(String),
        schemaRegistry,
        stats: [
          { 'OP-KP %': '10', 'OP-KP': '10', 'Pas A': '20', UID: '11' },
          { 'OP-KP %': '10', 'OP-KP': '10', 'Pas A': '20', UID: '11' }
        ]
      },
      true
    );

    // OP-KP summed = 20, Pas A summed = 40 -> 20/40*100 = 50.0
    expect(merged[0]).toEqual(expect.objectContaining({ 'OP-KP %': '50.0' }));
  });

  it('sums a stat column that only appears in the second file, not the first', () => {
    const merged = mergeProcessorData(
      {
        attributes: [{ UID: '17', Name: 'Marek', Position: 'DC', 'Sec. Position': '' }],
        cleanValue: (value) => {
          if (value === null || value === undefined || value === '') return null;
          const parsed = Number(value);
          return Number.isNaN(parsed) ? null : parsed;
        },
        fileStack: [],
        parseFeet: () => ({ left: 3, right: 4 }),
        parsePositions: (position) => [position].filter(Boolean).map(String),
        schemaRegistry,
        stats: [
          // First file lacks 'Itc' entirely - it only shows up in file two.
          { UID: '17', Mins: '90', Gls: '1' },
          { UID: '17', Mins: '90', Gls: '1', Itc: '5' }
        ]
      },
      true
    );

    // Previously the schema was read only from statList[0], so any column
    // absent from the first file (but present in a later one) was dropped
    // entirely, silently losing data the merge should have summed.
    expect(merged[0]).toEqual(expect.objectContaining({ Itc: 5 }));
  });

  it('keeps Division/Based In as text with the real cleanValue (regression: false "numeric" detection)', () => {
    // The real cleanValue (src/data/cleanValue.ts) returns the original
    // string for unparseable text instead of null, so a plain
    // `value !== null && !Number.isNaN(value)` check misclassifies any
    // string as numeric (Number.isNaN('Premier League') is false, since
    // Number.isNaN only ever returns true for the literal NaN value) and
    // corrupts it into the string "NaN" via `value * mins`.
    const merged = mergeProcessorData(
      {
        attributes: [{ UID: '23', Name: 'Kuba', Position: 'MC', 'Sec. Position': '' }],
        cleanValue: createCleanValue(new Map()),
        fileStack: [],
        parseFeet: () => ({ left: 3, right: 4 }),
        parsePositions: (position) => [position].filter(Boolean).map(String),
        schemaRegistry,
        stats: [
          { UID: '23', Division: 'Premier League', Mins: '90', 'Based In': 'ENG' },
          { UID: '23', Division: 'Premier League', Mins: '90', 'Based In': 'ENG' }
        ]
      },
      true
    );

    expect(merged[0]).toEqual(
      expect.objectContaining({ 'Based In': 'ENG', Division: 'Premier League' })
    );
  });

  it('averages a numeric stat across rows even when the first row is blank, with the real cleanValue', () => {
    // Aggregation used to be decided from statList[0] alone: a blank first
    // value (cleanValue('') === null) made the key look non-numeric, so the
    // two real values that followed were never averaged - only the raw
    // last value was kept.
    const merged = mergeProcessorData(
      {
        attributes: [{ UID: '25', Name: 'Wojtek', Position: 'GK', 'Sec. Position': '' }],
        cleanValue: createCleanValue(new Map()),
        fileStack: [],
        parseFeet: () => ({ left: 3, right: 4 }),
        parsePositions: (position) => [position].filter(Boolean).map(String),
        schemaRegistry,
        stats: [
          { UID: '25', Mins: '90', 'Sv %': '' },
          { UID: '25', Mins: '90', 'Sv %': '80' },
          { UID: '25', Mins: '90', 'Sv %': '60' }
        ]
      },
      true
    );

    // Minutes-weighted average of the two real values: (80*90 + 60*90) / 180 = 70.00
    expect(merged[0]?.['Sv %']).toBe('70.00');
  });

  it('does not let a "-"/"N/A" placeholder attribute value shadow a real value in a later row', () => {
    // cleanValue.ts's MISSING_SYMBOLS set treats '-', 'N/A', 'Unknown',
    // 'Nieznana' etc. as absent, not just ''. hasMeaningfulValue must go
    // through cleanValue(value) !== null, not a plain trim()-empty check,
    // or these placeholders keep shadowing a real value from a later file.
    const merged = mergeProcessorData(
      {
        attributes: [
          {
            UID: '29',
            Division: '-',
            Name: 'Bartek',
            Position: 'MC',
            'Sec. Position': '',
            'Based In': 'N/A'
          },
          { UID: '29', 'Based In': 'ITA', Division: 'Serie A' }
        ],
        cleanValue: createCleanValue(new Map()),
        fileStack: [],
        parseFeet: () => ({ left: 3, right: 4 }),
        parsePositions: (position) => [position].filter(Boolean).map(String),
        schemaRegistry,
        stats: [{ UID: '29', Mins: '90' }]
      },
      true
    );

    expect(merged[0]).toEqual(expect.objectContaining({ 'Based In': 'ITA', Division: 'Serie A' }));
  });

  it('does not let a blank first attribute value shadow a real value in a later row', () => {
    const merged = mergeProcessorData(
      {
        attributes: [
          // First file has the Division key but blank (e.g. general info
          // export without club data yet); second file has the real value.
          { UID: '27', Division: '', Name: 'Adam', Position: 'DC', 'Sec. Position': '' },
          { UID: '27', Division: 'Serie A' }
        ],
        cleanValue: createCleanValue(new Map()),
        fileStack: [],
        parseFeet: () => ({ left: 3, right: 4 }),
        parsePositions: (position) => [position].filter(Boolean).map(String),
        schemaRegistry,
        stats: [{ UID: '27', Mins: '90' }]
      },
      true
    );

    expect(merged[0]?.Division).toBe('Serie A');
  });

  it('picks up an attribute column (e.g. Division) that only appears in the second attribute file', () => {
    const merged = mergeProcessorData(
      {
        attributes: [
          { UID: '19', Name: 'Ewa', Position: 'MC', 'Sec. Position': '' },
          { UID: '19', Division: 'Premier League', 'Based In': 'ENG' }
        ],
        cleanValue: (value) => {
          if (value === null || value === undefined || value === '') return null;
          const parsed = Number(value);
          return Number.isNaN(parsed) ? null : parsed;
        },
        fileStack: [],
        parseFeet: () => ({ left: 3, right: 4 }),
        parsePositions: (position) => [position].filter(Boolean).map(String),
        schemaRegistry,
        stats: [{ UID: '19', Mins: '90' }]
      },
      true
    );

    // Previously only the first attribute row's keys were copied onto the
    // merged player, so Division/Based In arriving in a later attribute
    // file were silently lost - LDC would then fall back to the neutral
    // 1.000 multiplier for that player without any indication why.
    expect(merged[0]).toEqual(
      expect.objectContaining({ 'Based In': 'ENG', Division: 'Premier League' })
    );
  });

  it('does not let a row missing a stat drag its weighted average toward zero', () => {
    const merged = mergeProcessorData(
      {
        attributes: [{ UID: '21', Name: 'Tomek', Position: 'GK', 'Sec. Position': '' }],
        cleanValue: (value) => {
          if (value === null || value === undefined || value === '') return null;
          const parsed = Number(value);
          return Number.isNaN(parsed) ? null : parsed;
        },
        fileStack: [],
        parseFeet: () => ({ left: 3, right: 4 }),
        parsePositions: (position) => [position].filter(Boolean).map(String),
        schemaRegistry,
        stats: [
          // 'Sv %' only present in the second row. Previously totalMins
          // (180) was used as the denominator for both rows, treating the
          // first row's missing value as 0 and halving the true average.
          { UID: '21', Mins: '90' },
          { UID: '21', Mins: '90', 'Sv %': '80' }
        ]
      },
      true
    );

    // Weighted average over only the row that actually has 'Sv %': 80.
    expect(merged[0]?.['Sv %']).toBe('80.00');
  });

  it('minute-weights Poss Won/90 instead of dropping it (no raw season total exists)', () => {
    const merged = mergeProcessorData(
      {
        attributes: [{ UID: '13', Name: 'Ola', Position: 'DC', 'Sec. Position': '' }],
        cleanValue: (value) => {
          if (value === null || value === undefined || value === '') return null;
          const parsed = Number(value);
          return Number.isNaN(parsed) ? null : parsed;
        },
        fileStack: [],
        parseFeet: () => ({ left: 3, right: 4 }),
        parsePositions: (position) => [position].filter(Boolean).map(String),
        schemaRegistry,
        stats: [
          { Mins: '90', 'Poss Won/90': '4.00', UID: '13' },
          { Mins: '90', 'Poss Won/90': '6.00', UID: '13' }
        ]
      },
      true
    );

    // No raw "Poss Won" source exists, so this falls to the generic
    // minutes-weighted-average path: (4*90 + 6*90) / 180 = 5.00.
    expect(merged[0]?.['Poss Won/90']).toBe('5.00');
  });
});

const combine = (
  stats: PlayerRow[],
  attributes: PlayerRow[] = [],
  fileStack: Parameters<typeof mergeProcessorData>[0]['fileStack'] = []
) =>
  mergeProcessorData(
    {
      attributes,
      cleanValue: createCleanValue(new Map()),
      fileStack,
      parseFeet: () => ({ left: 3, right: 4 }),
      parsePositions: (position) => [position].filter(Boolean).map(String),
      schemaRegistry,
      stats
    },
    true
  )[0] as unknown;

describe('mergeProcessorData combine mode by column kind', () => {
  it('copies text, dates and ids that contain digits', () => {
    const row = {
      UID: '1',
      Mins: 900,
      Club: 'Schalke 04',
      basic_club: 'Schalke 04',
      Klub: 'Schalke 04',
      basic_dob: '2000-05-13',
      Division: '2. Bundesliga',
      basic_uid: '1'
    };
    expect(combine([row])).toMatchObject(row);
  });

  it('sums every raw count under its schema id, English name and file header', () => {
    const row = {
      UID: '1',
      Mins: 900,
      'Pas A': 1000,
      statistic_passes_attempted: 1000,
      Podania: 1000,
      Drb: 30,
      'Av Rat': 7
    };
    const merged = combine(
      [row, { ...row, 'Av Rat': 8 }],
      [],
      [{ columnMap: { 0: 'statistic_passes_attempted' }, headers: ['Podania'] }]
    );
    expect(merged).toMatchObject({
      Drb: 60,
      Mins: 1800,
      Podania: 2000,
      'Pas A': 2000,
      statistic_passes_attempted: 2000,
      'Av Rat': '7.50'
    });
  });

  it('lets statistics rows own the statistic columns of a full export', () => {
    const older = { UID: '1', Mins: 900, Apps: 10, 'Av Rat': 6, Fin: 10 };
    const newer = { UID: '1', Mins: 900, Apps: 12, 'Av Rat': 8, Fin: 15 };
    expect(combine([older, newer], [older, newer])).toMatchObject({
      Apps: 22,
      'Av Rat': '7.00',
      Fin: 15
    });
  });

  it('recomputes a percentage even when the attribute rows carry it too', () => {
    const row = { UID: '1', 'Tck R': 10, 'Tck C': 5, 'Tck A': 10 };
    expect(combine([row, row], [row, row])).toMatchObject({ 'Tck R': '50.0' });
  });

  it('counts a "-" cell as zero over the minutes of its file', () => {
    const played = { UID: '1', Mins: 900, Gls: 9, 'Gls/90': 0.9, 'Pas A': 100, 'Ps C': 80 };
    const blank = { UID: '1', Mins: 900, Gls: '-', 'Gls/90': '-', 'Pas A': '-', 'Ps C': '-' };
    const merged = combine([
      { ...played, 'Pas %': 80 },
      { ...blank, 'Pas %': '-' }
    ]);

    expect(merged).toMatchObject({ Gls: 9, 'Gls/90': '0.45', 'Pas %': '80.0' });
    expect(merged).not.toHaveProperty('statMinutes');
  });

  it('takes attribute rows from the newest file that has a value', () => {
    const older = { UID: '1', Fin: 10, Club: 'Legia', Fir: 12 };
    const newer = { UID: '1', Fin: 15, Club: 'Lech', Fir: '-' };

    expect(combine([], [older, newer])).toMatchObject({ Fin: 15, Club: 'Lech', Fir: 12 });
  });

  it('keeps the shown text only with the value it belongs to', () => {
    const ranged = { UID: '1', Mins: 900, attribute_pace: 13, attribute_pace_display: '12-14' };
    const known = { UID: '1', Mins: 900, attribute_pace: 15 };
    const negative = { statistic_xgp: -1, statistic_xgp_display: '-1.0' };

    expect(combine([], [ranged, known])).not.toHaveProperty('attribute_pace_display');
    expect(combine([], [known, ranged])).toMatchObject({ attribute_pace_display: '12-14' });
    expect(combine([ranged, known])).not.toHaveProperty('attribute_pace_display');
    expect(
      combine([
        { ...known, ...negative },
        { ...known, ...negative }
      ])
    ).not.toHaveProperty('statistic_xgp_display');
  });

  it('takes money and attributes of statistics rows from the newest file', () => {
    const merged = combine([
      { UID: '1', Mins: 900, Fin: 10, basic_wage: 100 },
      { UID: '1', Mins: 900, Fin: 14, basic_wage: 300 }
    ]);

    expect(merged).toMatchObject({ Fin: 14, basic_wage: 300 });
  });

  it('keeps a statistic that only the attribute rows carry', () => {
    expect(combine([], [{ UID: '1', Mins: 900 }])).toMatchObject({ Mins: 900 });
  });

  it('divides a rate only by the minutes of the rows that carry its total', () => {
    const merged = combine([
      { UID: '1', Mins: 900, xG: 9, 'xG/90': 0.9, 'Pas A': 100, 'Ps C': 80, 'Pas %': 80 },
      { UID: '1', Mins: 900, 'Pas A': 300 }
    ]);
    expect(merged).toMatchObject({
      'Pas %': '80.0',
      'xG/90': '0.90',
      statMinutes: { 'Ps C': 900, xG: 900 }
    });
  });
});

const replaceMode = (
  files: { columnMap: Record<number, string>; row: Record<string, unknown>; type?: string }[]
) =>
  mergeProcessorData(
    {
      attributes: [],
      cleanValue: createCleanValue(new Map()),
      // The stack is newest first.
      fileStack: files.map(({ columnMap, row, type = 'both' }) => ({
        columnMap,
        parsedData: [{ UID: '1', ...row }],
        type
      })),
      parseFeet: () => ({ left: 3, right: 4 }),
      parsePositions: (position) => [position].filter(Boolean).map(String),
      schemaRegistry,
      stats: []
    },
    false
  )[0] as unknown;

describe('mergeProcessorData replace mode shown text', () => {
  const ranged = { attribute_pace: 13, attribute_pace_display: '12-14' };

  it('drops the range text a basic-only file replaces', () => {
    const merged = replaceMode([
      { columnMap: { 0: 'basic_club' }, row: { attribute_pace: 15 } },
      { columnMap: { 0: 'attribute_pace' }, row: ranged }
    ]);

    expect(merged).toMatchObject({ attribute_pace: 15 });
    expect(merged).not.toHaveProperty('attribute_pace_display');
  });
});

describe('mergeProcessorData with a statistics file above an attribute file', () => {
  const older = {
    UID: '1',
    Mins: 500,
    Club: 'Legia',
    basic_transfer_value: 1000,
    basic_transfer_value_display: '500-1500',
    basic_transfer_value_high: 1500,
    basic_transfer_value_low: 500
  };
  const newer = { UID: '1', Mins: 900, Club: 'Lech', basic_transfer_value: 2000 };
  const mergeBoth = (mergeMode: boolean) =>
    mergeProcessorData(
      {
        attributes: [older],
        cleanValue: createCleanValue(new Map()),
        // The stack is newest first.
        fileStack: [
          { parsedData: [newer], type: 'stats' },
          { parsedData: [older], type: 'attr' }
        ],
        parseFeet: () => ({ left: 3, right: 4 }),
        parsePositions: (position) => [position].filter(Boolean).map(String),
        schemaRegistry,
        stats: [newer]
      },
      mergeMode
    )[0] as unknown;

  it.each([
    ['replace', false],
    ['combine', true]
  ])('takes shared columns from the higher file in %s mode', (_mode, mergeMode) => {
    const merged = mergeBoth(mergeMode);

    expect(merged).toMatchObject({ Mins: 900, Club: 'Lech', basic_transfer_value: 2000 });
    expect(merged).not.toHaveProperty('basic_transfer_value_low');
  });
});

describe('mergeProcessorData companions and blank statistics', () => {
  it('drops the text of a lower row when the higher one brings the value alone', () => {
    const merged = replaceMode([
      { columnMap: { 0: 'attribute_pace' }, row: { attribute_pace: 15 }, type: 'attr' },
      {
        columnMap: { 0: 'attribute_pace' },
        row: { attribute_pace: 13, attribute_pace_display: '12-14' },
        type: 'stats'
      }
    ]);

    expect(merged).toMatchObject({ attribute_pace: 15 });
    expect(merged).not.toHaveProperty('attribute_pace_display');
  });

  it('drops the text of a basic-only row once a higher data file replaces the value', () => {
    const merged = replaceMode([
      { columnMap: { 0: 'attribute_pace' }, row: { attribute_pace: 15 }, type: 'stats' },
      {
        columnMap: { 0: 'basic_club' },
        row: { attribute_pace: 13, attribute_pace_display: '12-14' }
      }
    ]);

    expect(merged).toMatchObject({ attribute_pace: 15 });
    expect(merged).not.toHaveProperty('attribute_pace_display');
  });

  it('keeps the range text of a single statistics file in combine mode', () => {
    const row = {
      UID: '1',
      Mins: 900,
      basic_asking_price: 2000,
      basic_asking_price_display: '1K - 3K'
    };

    expect(combine([row])).toMatchObject(row);
  });

  it('does not leave older goals next to newer minutes of attribute rows', () => {
    const older = { UID: '1', Mins: 900, Gls: 5 };
    const newer = { UID: '1', Mins: 1800, Gls: '-' };

    expect(combine([], [older, newer])).toMatchObject({ Mins: 1800, Gls: '-' });
  });
});

describe('derived totals of a combined player', () => {
  it('adds what the files carry and keeps the rate over the minutes of each input', () => {
    const merged = Object.assign(
      {},
      combine([
        { UID: '1', Mins: 900, xG: 4, xA: 2 },
        { UID: '1', Mins: 900, xG: 4 }
      ])
    );

    deriveProcessorStats({
      cleanValue: createCleanValue(new Map()),
      defaultPossession: 50,
      getTeamPossession: () => null,
      player: merged
    });

    // Rate: 8 xG over 1800 minutes and 2 xA over 900.
    expect(merged).toMatchObject({
      'Non-pen xGC': '10.00',
      'Non-pen xGC/90': '0.60',
      xGC: '10.00',
      'xGC/90': '0.60'
    });
  });
});
