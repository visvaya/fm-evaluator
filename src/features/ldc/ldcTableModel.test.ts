// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { getMappingTarget } from '@/computing/ldcMappings';
import {
  type LDCSettings,
  type LeagueData,
  ldcMappingState,
  ldcSettings
} from '@/config/ldcConfig';
import { clearPlayerRuntimeRows, setPlayerRuntimeRows } from '@/lib/playerRuntimeCache';

import { buildLdcLeagueRows } from './ldcTableModel';

vi.mock('@/computing/ldcMappings', { spy: true });

function makeLeague(overrides: Partial<LeagueData> = {}): LeagueData {
  return {
    id: `league-${overrides.rank ?? 1}`,
    inputScore: 0,
    ldcRaw: 0,
    multiplier: 1,
    name: 'Test League',
    nation: 'Test',
    rank: 1,
    stars: 3,
    ...overrides
  };
}

function makeSettings(leagues: LeagueData[]): LDCSettings {
  return {
    alphaBasket: 1.7,
    alphaSimple: 5.3,
    baseLeague: leagues[0]?.name ?? 'Premier League',
    enabled: true,
    groupBy: null,
    leagues,
    model: 'basket',
    sortColumn: 'rank',
    sortDirection: 'asc'
  };
}

function buildRows(settings: LDCSettings) {
  ldcSettings.leagues = settings.leagues;
  return buildLdcLeagueRows(settings, '', 'all', true);
}

const storedKey = (name: string, nation: string) => [name, nation].join(String.fromCodePoint(31));

describe('ldcTableModel', () => {
  beforeEach(() => {
    ldcMappingState.cache = {};
    clearPlayerRuntimeRows();
  });

  it('validates a large league list quickly and still flags duplicates', () => {
    const leagues = Array.from({ length: 5000 }, (_, index) =>
      makeLeague({ id: `league-${index}`, name: `League ${index % 2500}`, rank: index + 1 })
    );
    const started = performance.now();

    const rows = buildRows(makeSettings(leagues));

    expect(performance.now() - started).toBeLessThan(1000);
    expect(
      rows.every((row) =>
        row.validationErrors.some((error) => error === 'ldc_validation_duplicate_name')
      )
    ).toBe(true);
  });

  it('preserves non-zero multiplier precision for very small values', () => {
    const rows = buildRows(
      makeSettings([
        makeLeague({ ldcRaw: 1, multiplier: 1, name: 'Premier League', rank: 1, stars: 5 }),
        makeLeague({
          ldcRaw: 0.00042,
          multiplier: 0.00042,
          name: 'Regional League',
          rank: 2,
          stars: 0.5
        })
      ])
    );

    expect(rows[1]?.multiplierText).not.toBe('0.000');
    expect(rows[1]?.multiplierText).toContain('0.000');
  });

  it('does not flag duplicate-name errors when same league name exists in another nation', () => {
    const rows = buildRows(
      makeSettings([
        makeLeague({ id: 'league-1', name: 'Premier League', nation: 'ENG', rank: 1 }),
        makeLeague({ id: 'league-2', name: 'Premier League', nation: 'EGY', rank: 2 })
      ])
    );

    expect(rows[0]?.validationErrors).toEqual([]);
    expect(rows[1]?.validationErrors).toEqual([]);
  });

  it('flags ambiguous duplicate names when one of the same-name leagues has no nation', () => {
    const rows = buildRows(
      makeSettings([
        makeLeague({ id: 'league-1', name: 'Premier League', nation: 'ENG', rank: 1 }),
        makeLeague({ id: 'league-2', name: 'Premier League', nation: '', rank: 2 })
      ])
    );

    expect(rows[1]?.validationErrors).toContain('ldc_validation_ambiguous_name');
  });

  it('filters mapped leagues by target name and nation instead of name alone', () => {
    const settings = makeSettings([
      makeLeague({ id: 'league-1', name: 'Premier League', nation: 'Anglia', rank: 1 }),
      makeLeague({ id: 'league-2', name: 'Premier League', nation: 'Egipt', rank: 2 })
    ]);
    ldcSettings.leagues = settings.leagues;
    ldcMappingState.cache = {
      Source: { name: 'Premier League', nation: 'Anglia' }
    };

    const rows = buildLdcLeagueRows(settings, '', 'with-mappings', true);

    expect(rows.map((row) => row.league.nation)).toEqual(['Anglia']);
  });

  it('leaves out the target of a mapping that another spelling of its key replaces', () => {
    const settings = makeSettings([
      makeLeague({ id: 'league-1', name: 'Premier League', nation: 'Anglia', rank: 1 }),
      makeLeague({ id: 'league-2', name: 'Championship', nation: 'Anglia', rank: 2 })
    ]);
    ldcSettings.leagues = settings.leagues;
    ldcMappingState.cache = {
      [storedKey('Source', 'ENG')]: { name: 'Championship', nation: 'Anglia' },
      [storedKey('Source', 'Anglia')]: { name: 'Premier League', nation: 'Anglia' }
    };

    const rows = buildLdcLeagueRows(settings, '', 'with-mappings', true);

    expect(rows.map((row) => row.league.name)).toEqual(['Premier League']);
  });

  it('marks only the listed league of a group that a player plays in', () => {
    setPlayerRuntimeRows([{ 'Based In': 'ECU', Division: 'LigaPro Bet593 Serie A' }]);

    const rows = buildRows(
      makeSettings([
        makeLeague({ id: 'a', name: 'LigaPro Bet593 Serie A', nation: 'Ekwador', rank: 1 }),
        makeLeague({ id: 'b', name: 'LigaPro Bet593 Serie B', nation: 'Ekwador', rank: 2 })
      ])
    );

    expect(rows.map((row) => row.isMatched)).toEqual([true, false]);
  });

  it('marks only the country-specific mapping target as matched', () => {
    const settings = makeSettings([
      makeLeague({ id: 'league-1', name: 'Premier League', nation: 'Anglia', rank: 1 }),
      makeLeague({ id: 'league-2', name: 'Premier League', nation: 'Egipt', rank: 2 })
    ]);
    ldcSettings.leagues = settings.leagues;
    ldcMappingState.cache = {
      ['Source League\u001FAnglia']: { name: 'Premier League', nation: 'Anglia' }
    };
    setPlayerRuntimeRows([{ 'Based In': 'ENG', Division: 'Source League' }]);

    const rows = buildLdcLeagueRows(settings, '', 'all', true);

    expect(rows.map((row) => ({ matched: row.isMatched, nation: row.league.nation }))).toEqual([
      { matched: true, nation: 'Anglia' },
      { matched: false, nation: 'Egipt' }
    ]);
  });
});

describe('ldcTableModel grouping', () => {
  beforeEach(() => {
    ldcMappingState.cache = {};
    clearPlayerRuntimeRows();
  });

  const leagues = [
    makeLeague({ id: 'a', name: 'A', nation: 'Niemcy', rank: 1, stars: 4 }),
    makeLeague({ id: 'b', name: 'B', nation: 'Łotwa', rank: 2, stars: 2.5 }),
    makeLeague({ id: 'c', name: 'C', nation: 'Niemcy', rank: 3, stars: null }),
    makeLeague({ id: 'd', name: 'D', nation: '', rank: 4, stars: 4 }),
    makeLeague({ id: 'e', name: 'E', nation: 'Litwa', rank: 5, stars: 2.5 })
  ];
  const groupedIds = (groupBy: LDCSettings['groupBy'], sortDirection: 'asc' | 'desc' = 'asc') =>
    buildRows({ ...makeSettings(leagues), groupBy, sortDirection }).map((row) => row.rowId);

  it('keeps the sorted order without grouping', () => {
    expect(groupedIds(null)).toEqual(['a', 'b', 'c', 'd', 'e']);
  });

  it('groups by country in Polish alphabetical order, keeping the sort inside each group', () => {
    expect(groupedIds('nation')).toEqual(['e', 'b', 'a', 'c', 'd']);
    expect(groupedIds('nation', 'desc')).toEqual(['e', 'b', 'c', 'a', 'd']);
  });

  it('groups by stars from the strongest tier, with leagues without stars last', () => {
    expect(groupedIds('stars')).toEqual(['a', 'd', 'b', 'e', 'c']);
  });
  it('resolves each league and country of the players once', () => {
    setPlayerRuntimeRows(
      Array.from({ length: 30 }, (_, index) => ({
        'Based In': index % 2 === 0 ? 'ENG' : 'ITA',
        Division: 'Serie A'
      }))
    );
    vi.mocked(getMappingTarget).mockClear();

    const rows = buildRows(makeSettings([makeLeague({ name: 'Serie A', nation: 'Włochy' })]));

    expect(rows[0]?.isMatched).toBe(true);
    const nationsResolved = vi
      .mocked(getMappingTarget)
      .mock.calls.flatMap((call) => (call[2] ? [call[2]] : []));
    expect(nationsResolved.toSorted((left, right) => left.localeCompare(right))).toEqual([
      'Anglia',
      'Włochy'
    ]);
  });
});
