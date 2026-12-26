// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

import { checkOrderConsistency } from '@/computing/ldcUtils';
import { ldcMappingState, ldcSettings } from '@/config/ldcConfig';

import { buildLdcIssueGroups, detectTieringConflicts } from './ldcIssues';
import {
  alignRankToStars,
  alignStarsToRank,
  repairDuplicateLdcLeagues,
  repairOrderConflict,
  repairTieringConflicts
} from './ldcRepairs';

import type { LeagueData } from '@/config/ldcConfig';

vi.mock('@/i18n', async () => {
  const { default: english } = await import('../../../public/i18n/messages/en.json');
  const messages = new Map(
    Object.entries(english.ui).flatMap(([key, value]) =>
      typeof value === 'string' ? [[key, value] as const] : []
    )
  );
  return {
    t: (key: string, _category: string, params: Record<string, number | string> = {}) => {
      let text = messages.get(key) ?? key;
      for (const [name, value] of Object.entries(params)) {
        text = text.replaceAll(`{${name}}`, String(value));
      }
      return text;
    }
  };
});

// League validation runs below the UI and reads the same catalog through the bridge.
vi.mock('@/lib/i18nBridge', () => import('@/i18n'));

function makeLeague(overrides: Partial<LeagueData>): LeagueData {
  return {
    id: overrides.id ?? crypto.randomUUID(),
    inputScore: overrides.inputScore ?? 100,
    ldcRaw: overrides.ldcRaw ?? 1,
    multiplier: overrides.multiplier ?? 1,
    name: overrides.name ?? 'League',
    nation: overrides.nation ?? 'ENG',
    rank: overrides.rank ?? 1,
    stars: overrides.stars ?? 5
  };
}

const storedKey = (name: string, nation: string) => [name, nation].join(String.fromCodePoint(31));

describe('ldcIssues', () => {
  it.each([
    ['a listed league', 'Top League', 'Anglia', 1],
    ['a listed league stored under its code', 'Top League', 'ENG', 1],
    ['an unlisted name', 'Old League', 'Egipt', 0]
  ])('reports a mapping of %s to a removed league once', (_label, name, nation, onRow) => {
    ldcMappingState.cache = {
      [[name, nation].join(String.fromCodePoint(31))]: { name: 'Gone League', nation: 'Anglia' }
    };
    const settings = {
      alphaBasket: 1.7,
      alphaSimple: 5.3,
      baseLeague: 'Top League',
      enabled: false,
      groupBy: null,
      leagues: [makeLeague({ id: 'league-1', name: 'Top League', nation: 'Anglia' })],
      model: 'simple' as const,
      sortColumn: 'rank' as const,
      sortDirection: 'asc' as const
    };
    ldcSettings.leagues = settings.leagues;

    const reported = buildLdcIssueGroups(settings, [], [])
      .flatMap((group) => group.issues)
      .filter((issue) => issue.summary.includes('Gone League'));
    ldcMappingState.cache = null;
    ldcSettings.leagues = [];

    expect(reported.map((issue) => issue.affectedLeagueIds.length)).toEqual([onRow]);
  });

  it('does not report a mapping that another spelling of its key replaces', () => {
    ldcMappingState.cache = {
      [storedKey('Old League', 'ENG')]: { name: 'Gone League', nation: 'Anglia' },
      [storedKey('Old League', 'Anglia')]: { name: 'Top League', nation: 'Anglia' }
    };
    ldcSettings.leagues = [makeLeague({ name: 'Top League', nation: 'Anglia' })];

    const titles = buildLdcIssueGroups(
      { ...ldcSettings, baseLeague: 'Top League', leagues: ldcSettings.leagues, model: 'simple' },
      [],
      []
    )
      .flatMap((group) => group.issues)
      .filter((issue) => issue.summary.includes('Gone League'));
    ldcMappingState.cache = null;
    ldcSettings.leagues = [];

    expect(titles).toEqual([]);
  });

  it('words every other issue and group from the message catalog', () => {
    ldcMappingState.cache = {};
    const leagues = [
      makeLeague({ id: 'a', name: 'A', nation: 'Anglia', rank: 1, multiplier: 0.5, stars: 2 }),
      makeLeague({ id: 'b', name: 'B', nation: 'Anglia', rank: 2, multiplier: 1, stars: 4 })
    ];
    ldcSettings.leagues = leagues;

    const groups = buildLdcIssueGroups(
      { ...ldcSettings, baseLeague: 'Gone', leagues },
      [],
      checkOrderConsistency(leagues)
    );
    ldcMappingState.cache = null;
    ldcSettings.leagues = [];

    expect(groups.map((group) => group.label)).toEqual([
      'Settings and data',
      'Consistency conflicts'
    ]);
    expect(groups.flatMap((group) => group.issues.map((issue) => issue.title))).toEqual([
      'Invalid base league',
      'Ranking and tier conflict: rank 1 and 2'
    ]);
  });

  it('words a lost mapping from the message catalog', () => {
    ldcMappingState.cache = {
      [['Old League', 'Egipt'].join(String.fromCodePoint(31))]: {
        name: 'Gone League',
        nation: 'Anglia'
      }
    };
    const issues = buildLdcIssueGroups(
      {
        alphaBasket: 1.7,
        alphaSimple: 5.3,
        baseLeague: 'Top League',
        enabled: false,
        groupBy: null,
        leagues: [makeLeague({ id: 'league-1', name: 'Top League', nation: 'Anglia' })],
        model: 'simple',
        sortColumn: 'rank',
        sortDirection: 'asc'
      },
      [],
      []
    ).flatMap((group) => group.issues);
    ldcMappingState.cache = null;

    expect(issues).toContainEqual(
      expect.objectContaining({
        summary: 'Mapping to a league that does not exist: "Gone League (Anglia)"',
        title: 'Old League (Egipt): mapping needs fixing'
      })
    );
  });

  it('detects tiering conflicts when a lower-ranked league has more stars', () => {
    const problems = detectTieringConflicts([
      makeLeague({ id: 'league-1', name: 'Top League', rank: 1, stars: 3 }),
      makeLeague({ id: 'league-2', name: 'Lower League', rank: 2, stars: 5 })
    ]);

    expect(problems).toHaveLength(1);
    expect(problems[0]?.lowerLeagueId).toBe('league-2');
  });

  it('merges order and tiering inconsistencies for the same pair into one consistency group', () => {
    const settings = {
      alphaBasket: 1.7,
      alphaSimple: 5.3,
      baseLeague: 'Top League',
      enabled: false,
      groupBy: null,
      leagues: [
        makeLeague({ id: 'league-1', name: 'Top League', rank: 1, stars: 3 }),
        makeLeague({ id: 'league-2', name: 'Lower League', rank: 2, stars: 5 })
      ],
      model: 'basket' as const,
      sortColumn: 'rank' as const,
      sortDirection: 'asc' as const
    };

    const groups = buildLdcIssueGroups(
      settings,
      [
        {
          ldcRaw: 0.5,
          leagues: settings.leagues,
          suggestions: ['Rozważ zmianę gwiazdek']
        }
      ],
      [
        {
          league1: 'Top League',
          league1Index: 0,
          league1Multiplier: 0.8,
          league1Rank: 1,
          league2: 'Lower League',
          league2Index: 1,
          league2Multiplier: 1,
          league2Rank: 2,
          suggestion: 'Zamień miejscami ligi'
        }
      ]
    );

    expect(groups).toHaveLength(1);
    expect(groups[0]?.id).toBe('consistency-conflict');
  });

  it('uses row identity rather than a duplicate league name for order conflicts', () => {
    const settings = {
      alphaBasket: 1.7,
      alphaSimple: 5.3,
      baseLeague: 'Premier League',
      enabled: false,
      groupBy: null,
      leagues: [
        makeLeague({ id: 'england', name: 'Premier League', nation: 'Anglia', rank: 1 }),
        makeLeague({ id: 'egypt', name: 'Premier League', nation: 'Egipt', rank: 2 })
      ],
      model: 'basket' as const,
      sortColumn: 'rank' as const,
      sortDirection: 'asc' as const
    };

    const groups = buildLdcIssueGroups(
      settings,
      [],
      [
        {
          league1: 'Premier League',
          league1Index: 0,
          league1Multiplier: 0.8,
          league1Rank: 1,
          league2: 'Premier League',
          league2Index: 1,
          league2Multiplier: 1,
          league2Rank: 2,
          suggestion: 'Zamień miejscami ligi'
        }
      ]
    );

    expect(
      groups.find((group) => group.id === 'consistency-conflict')?.issues[0]?.affectedLeagueIds
    ).toEqual(['egypt', 'england']);
  });
});

describe('ldcRepairs', () => {
  it('aligns stars to rank using descending tier buckets', () => {
    const leagues = alignStarsToRank([
      makeLeague({ rank: 1, stars: 2 }),
      makeLeague({ rank: 2, stars: 2 }),
      makeLeague({ rank: 3, stars: 2 })
    ]);

    expect(leagues.map((league) => league.stars)).toEqual([5, 4.5, 4]);
  });

  it('aligns rank to stars while keeping star order descending', () => {
    const leagues = alignRankToStars([
      makeLeague({ id: 'league-1', name: 'Low', rank: 1, stars: 1 }),
      makeLeague({ id: 'league-2', name: 'High', rank: 2, stars: 5 })
    ]);

    expect(leagues[0]?.name).toBe('High');
    expect(leagues[0]?.rank).toBe(1);
  });

  it('repairs tiering conflicts by clamping lower leagues to previous stars', () => {
    const leagues = repairTieringConflicts([
      makeLeague({ rank: 1, stars: 3 }),
      makeLeague({ rank: 2, stars: 5 })
    ]);

    expect(leagues[1]?.stars).toBe(3);
  });

  it('repairs duplicate LDC conflicts by lowering later conflicting stars', () => {
    const leagues = repairDuplicateLdcLeagues(
      [
        makeLeague({ id: 'league-1', rank: 1, stars: 2 }),
        makeLeague({ id: 'league-2', rank: 2, stars: 2 })
      ],
      ['league-1', 'league-2']
    );

    expect(leagues[1]?.stars).toBe(1.5);
  });

  it('repairs order conflicts by swapping the conflicting league order', () => {
    const leagues = repairOrderConflict(
      [
        makeLeague({ id: 'league-1', name: 'A', rank: 1, stars: 5 }),
        makeLeague({ id: 'league-2', name: 'B', rank: 2, stars: 5 })
      ],
      ['league-1', 'league-2']
    );

    expect(leagues[0]?.id).toBe('league-2');
    expect(leagues[1]?.rank).toBe(2);
  });
});
