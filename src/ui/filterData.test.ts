// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { defaultSettings } from '@/config/settingsModel';
import { buildCalculatedScoreEntry } from '@/data/scorePostProcessing';
import { store } from '@/store/tableStore';
import { useSettingsStore } from '@/store/useSettingsStore';
import { useTableStore } from '@/store/useTableStore';

import { getFilteredData, getSortedData } from './filterData';

vi.mock('@/computing/ldc', () => ({
  getPlayerLeagueMultiplier: (player: { ldcMultiplier?: number }) => player.ldcMultiplier ?? 1
}));

function parseNumber(value: unknown): null | number {
  if (typeof value !== 'number' && typeof value !== 'string') {
    return null;
  }
  if (value === '') {
    return null;
  }

  const parsed = Number(String(value).replaceAll(/[^\d.-]/g, ''));
  return Number.isNaN(parsed) ? null : parsed;
}

function installProcessor(overrides: Record<string, unknown> = {}) {
  (window as any).processor = {
    _parseNumber: parseNumber,
    calculatedScores: [],
    cleanValue: parseNumber,
    getMinMins: () => null,
    getNumericValue: parseNumber,
    getTeamPossession: (club: string) => (club === 'Owned FC' ? 56 : null),
    ...overrides
  };
}

// Spanish "m" is a thousand: the displayed text alone would read as millions.
const spanishRangePlayer = (name: string, low: number, high: number) => ({
  basic_transfer_value_high: high,
  basic_transfer_value_low: low,
  name,
  value: `${low / 1000}m € - ${high / 1000}m €`
});

function scoredRow(
  name: string,
  {
    attrScore = 0,
    attrWeight = 1,
    statScore = 0,
    statWeight = 1
  }: { attrScore?: number; attrWeight?: number; statScore?: number; statWeight?: number } = {}
) {
  return buildCalculatedScoreEntry({
    attrDetails: [],
    attrScore,
    cleanValue: (value) => (typeof value === 'number' ? value : null),
    club: '-',
    coeffKeys: ['Acc'],
    filters: {},
    isLow: false,
    league: '-',
    missingAttrCount: attrWeight > 0 ? 0 : 1,
    missingStatCount: statWeight > 0 ? 0 : 1,
    name,
    player: { Mins: 900, Name: name, UID: name },
    playerPosition: '-',
    rangeAttrCount: 0,
    rangeStatCount: 0,
    statDetails: [{}],
    statScore,
    totalAttrWeight: attrWeight,
    totalStatWeight: statWeight
  });
}

function gapRow(name: string, column: 'attrScore' | 'statScore') {
  return scoredRow(
    name,
    column === 'attrScore' ? { attrScore: 0, attrWeight: 0 } : { statScore: 0, statWeight: 0 }
  );
}

function scoredRows(column: 'attrScore' | 'statScore', order: 'asc' | 'desc') {
  const withDefault = (name: string, opts: Parameters<typeof scoredRow>[1]) => {
    const row = scoredRow(name, opts);
    return column === 'attrScore' ? row : { ...row, attrScore: 10 };
  };
  const zero = withDefault('zero', column === 'attrScore' ? { attrScore: 0 } : { statScore: 0 });
  const gap = gapRow('gap', column);
  const some = withDefault('some', column === 'attrScore' ? { attrScore: 5 } : { statScore: 5 });
  return order === 'asc' ? [zero, gap, some] : [gap, zero, some];
}

function totalRows(order: 'asc' | 'desc') {
  const gap = { name: 'gap', totalScore: undefined };
  const zero = { name: 'zero', totalScore: 0 };
  const some = { name: 'some', totalScore: 5 };
  return order === 'asc' ? [zero, gap, some] : [gap, zero, some];
}

describe('filterData', () => {
  beforeEach(() => {
    store.activeFilters = {};
    store.currentSort = { col: 'totalScore', dir: 'desc' };
    store.filterDirty = true;
    store.filteredDataCache = [];
    store.positionFilterMode = 'or';
    store.roleFiltersEnabled = false;
    store.virtualState = { enabled: false, end: 0, start: 99, total: 0 };
    useSettingsStore.setState({ settings: { ...defaultSettings } });
    installProcessor();
    useTableStore.setState({ data: [] });
  });

  afterEach(() => {
    (window as any).processor = undefined;
    useTableStore.setState({ data: [] });
  });

  it('applies search, role, minutes and LDC filters before caching results', () => {
    installProcessor({
      calculatedScores: [
        { ldcMultiplier: 3, mins: '900', name: 'Álvaro', passesFilters: true },
        { ldcMultiplier: 6, mins: '900', name: 'Alvaro B', passesFilters: true },
        { ldcMultiplier: 3, mins: '120', name: 'Álvaro C', passesFilters: true },
        { ldcMultiplier: 3, mins: '900', name: 'Álvaro D', passesFilters: false }
      ]
    });
    useSettingsStore
      .getState()
      .applySettings({ ldcFilterEnabled: true, ldcFilterMax: 5, ldcFilterMin: 2, minMins: 500 });
    store.activeFilters = { name: 'alvaro' };
    store.roleFiltersEnabled = true;

    const filtered = getFilteredData();

    expect(filtered.map((player) => player.name)).toEqual(['Álvaro']);
    expect(store.filterDirty).toBe(false);
    expect(store.filteredDataCache).toBe(filtered);
    expect(store.virtualState).toMatchObject({ end: 1, start: 0 });
  });

  // Missing minutes and age are shown as a gap, but the ranking counts them as 0.
  it.each([
    { expected: ['missing', 'zero', 'some'], filters: {}, minMins: 0 },
    { expected: ['some'], filters: {}, minMins: 90 },
    { expected: ['missing', 'zero'], filters: { mins: { max: 100 } }, minMins: 0 },
    { expected: ['some'], filters: { mins: { min: 1 } }, minMins: 0 },
    { expected: ['missing', 'zero'], filters: { age: { max: 20 } }, minMins: 0 },
    { expected: ['some'], filters: { age: { min: 1 } }, minMins: 0 }
  ])('counts missing minutes and age as 0 for $filters and minimum $minMins', (scenario) => {
    installProcessor({
      calculatedScores: [
        { age: undefined, mins: undefined, name: 'missing', passesFilters: true },
        { age: 0, mins: 0, name: 'zero', passesFilters: true },
        { age: 25, mins: 900, name: 'some', passesFilters: true }
      ]
    });
    useSettingsStore.getState().applySettings({ minMins: scenario.minMins });
    store.activeFilters = scenario.filters;

    const names = getFilteredData().map((player: { name: string }) => player.name);
    expect(names).toEqual(scenario.expected);
  });

  it.each(['age', 'mins'])('sorts a missing %s where a 0 sorts', (column) => {
    const rows = [
      { [column]: 0, name: 'zero' },
      { [column]: undefined, name: 'missing' },
      { [column]: 5, name: 'some' }
    ];

    store.currentSort = { col: column, dir: 'asc' };
    expect(getSortedData(rows).map((player: { name: string }) => player.name)).toEqual([
      'zero',
      'missing',
      'some'
    ]);
    store.currentSort = { col: column, dir: 'desc' };
    expect(getSortedData(rows).map((player: { name: string }) => player.name)).toEqual([
      'some',
      'zero',
      'missing'
    ]);
  });

  it('matches money ranges using parsed range bounds', () => {
    installProcessor({
      calculatedScores: [
        { name: 'inside', value: '100 - 200' },
        { name: 'too cheap', value: '50 - 200' },
        { name: 'too expensive', value: '100 - 250' }
      ]
    });
    store.activeFilters = { value: { max: 200, min: 100 } };

    expect(getFilteredData().map((player) => player.name)).toEqual(['inside']);
  });

  it('compares the range bounds kept at import instead of re-reading the text', () => {
    installProcessor({
      calculatedScores: [
        spanishRangePlayer('inside', 14_000, 140_000),
        spanishRangePlayer('too cheap', 9000, 140_000),
        spanishRangePlayer('too expensive', 14_000, 350_000)
      ]
    });
    store.activeFilters = { value: { max: 200_000, min: 10_000 } };

    expect(getFilteredData()).toEqual([expect.objectContaining({ name: 'inside' })]);
  });

  it('supports position OR, AND and unknown-position filtering', () => {
    installProcessor({
      calculatedScores: [
        { name: 'keeper', positionArray: ['GK'], pos2Array: [] },
        { name: 'hybrid', positionArray: ['GK'], pos2Array: ['ST (C)'] },
        { name: 'unknown', positionArray: ['XYZ'], pos2Array: [] }
      ]
    });

    store.activeFilters = { position: ['GK', 'ST (C)'] };
    expect(getFilteredData().map((player) => player.name)).toEqual(['keeper', 'hybrid']);

    store.filterDirty = true;
    store.positionFilterMode = 'and';
    expect(getFilteredData().map((player) => player.name)).toEqual(['hybrid']);

    store.filterDirty = true;
    store.positionFilterMode = 'or';
    store.activeFilters = { position: ['Inna/nieznana'] };
    expect(getFilteredData().map((player) => player.name)).toEqual(['unknown']);
  });

  it('sorts numeric value and best-role columns through their legacy normalizers', () => {
    installProcessor();

    store.currentSort = { col: 'value', dir: 'desc' };
    expect(
      getSortedData([
        { name: 'low', value: '10' },
        { name: 'high', value: '30' }
      ]).map((player) => player.name)
    ).toEqual(['high', 'low']);

    store.currentSort = { col: 'bestRoleTotal', dir: 'asc' };
    expect(
      getSortedData([
        { bestRoleTotal: { score: 18 }, name: 'object' },
        { bestRoleTotal: '12.5 Poacher', name: 'string' }
      ]).map((player) => player.name)
    ).toEqual(['string', 'object']);
  });

  // The displayed text reads "900m" as millions for a value and as 900 for a wage, so each
  // column needs a neighbour on the side that reading would get wrong.
  it.each([
    { col: 'value', single: 2_000_000, sorted: ['single', 'range'] },
    { col: 'wage', single: 500_000, sorted: ['range', 'single'] }
  ])('sorts $col ranges by the number the row holds', ({ col, single, sorted }) => {
    installProcessor();
    const field = col === 'wage' ? 'basic_wage' : 'basic_transfer_value';
    // Spanish "m" is a thousand.
    const rows = [
      { amount: 925_000, name: 'range', text: '900m \u20AC - 950m \u20AC' },
      { amount: single, name: 'single', text: single }
    ].map(({ amount, name, text }) => ({ [col]: text, [field]: amount, name }));

    store.currentSort = { col, dir: 'desc' };
    const names = getSortedData(rows).map((player: { name: string }) => player.name);
    expect(names).toEqual(sorted);
  });

  it('prefers table store rows over legacy calculatedScores when filtering', () => {
    installProcessor({
      calculatedScores: [{ mins: '900', name: 'legacy row', passesFilters: true }]
    });
    useTableStore.setState({
      data: [{ mins: '900', name: 'store row', passesFilters: true }] as any[]
    });
    store.activeFilters = { name: 'store' };

    expect(getFilteredData().map((player) => player.name)).toEqual(['store row']);
  });

  it.each(['attrScore', 'statScore'] as const)(
    'excludes a missing %s from a range filter and keeps a real zero',
    (column) => {
      installProcessor({
        calculatedScores: [
          gapRow('gap', column),
          scoredRow('zero', column === 'attrScore' ? { attrScore: 0 } : { statScore: 0 }),
          scoredRow('some', column === 'attrScore' ? { attrScore: 5 } : { statScore: 5 })
        ]
      });
      store.activeFilters = { [column]: { min: 0 } };

      expect(getFilteredData().map((player: { name: string }) => player.name)).toEqual([
        'zero',
        'some'
      ]);
    }
  );

  it('sorts missing attribute and statistic scores like a missing total score', () => {
    installProcessor();

    store.currentSort = { col: 'totalScore', dir: 'asc' };
    expect(getSortedData(totalRows('asc')).map((player: { name: string }) => player.name)).toEqual([
      'gap',
      'zero',
      'some'
    ]);
    store.currentSort = { col: 'totalScore', dir: 'desc' };
    expect(getSortedData(totalRows('desc')).map((player: { name: string }) => player.name)).toEqual(
      ['some', 'zero', 'gap']
    );

    for (const column of ['attrScore', 'statScore'] as const) {
      store.currentSort = { col: column, dir: 'asc' };
      expect(
        getSortedData(scoredRows(column, 'asc')).map((player: { name: string }) => player.name)
      ).toEqual(['gap', 'zero', 'some']);
      store.currentSort = { col: column, dir: 'desc' };
      expect(
        getSortedData(scoredRows(column, 'desc')).map((player: { name: string }) => player.name)
      ).toEqual(['some', 'zero', 'gap']);
    }
  });
});
