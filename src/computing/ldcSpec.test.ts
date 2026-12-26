// The hand-computed examples and invariants of docs/domain/ldc.md.
// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DEFAULT_LDC_SETTINGS, ldcMappingState, ldcSettings } from '../config/ldcConfig';

import { computeLDC, getLDCForLeague, saveLeagueMappings } from './ldc';
import { findLeaguesWithSameLDC } from './ldcUtils';

import type { LDCModel, LeagueData } from '../config/ldcConfig';

type Entry = [name: string, rank: number, stars: null | number];

const toLeague = ([name, rank, stars]: Entry, nation = 'Anglia'): LeagueData => ({
  inputScore: 0,
  ldcRaw: 0,
  multiplier: 1,
  name,
  nation,
  rank,
  stars
});

function compute(model: LDCModel, entries: readonly Entry[], baseLeague = 'A') {
  ldcSettings.model = model;
  ldcSettings.baseLeague = baseLeague;
  ldcSettings.leagues = entries.map((entry) => toLeague(entry));
  computeLDC();
  return ldcSettings.leagues;
}

const multipliersByName = (leagues: readonly LeagueData[]) =>
  Object.fromEntries(leagues.map((league) => [league.name, league.multiplier]));

beforeEach(() => {
  Object.assign(ldcSettings, DEFAULT_LDC_SETTINGS, {
    alphaBasket: 2,
    alphaSimple: 2,
    baseLeagueNation: 'Anglia',
    enabled: true,
    leagues: []
  });
  ldcMappingState.cache = {};
});

afterEach(() => {
  Object.assign(ldcSettings, DEFAULT_LDC_SETTINGS, { leagues: [] });
  ldcMappingState.cache = null;
  localStorage.clear();
});

const SIMPLE: Entry[] = [
  ['A', 1, null],
  ['B', 2, 5],
  ['C', 3, null],
  ['D', 4, 0.5]
];

describe('simple model', () => {
  it.each([
    ['A', [1, 0.5625, 0.25, 0.0625]],
    ['B', [1.7777778, 1, 0.44444444, 0.11111111]]
  ])('scores by rank against base %s', (base, expected) => {
    const leagues = compute('simple', SIMPLE, base);

    expect(leagues.map((league) => league.inputScore)).toEqual([100, 75, 50, 25]);
    expect(leagues.map((league) => league.ldcRaw)).toEqual([1, 0.5625, 0.25, 0.0625]);
    leagues.forEach((league, index) =>
      expect(league.multiplier).toBeCloseTo(expected[index] ?? Number.NaN, 7)
    );
  });

  it('keeps the raw coefficient when the base league is not listed', () => {
    const leagues = compute('simple', SIMPLE, 'Missing');

    expect(leagues.map((league) => league.multiplier)).toEqual([1, 0.5625, 0.25, 0.0625]);
  });

  it('rounds the raw coefficient to 8 significant digits', () => {
    // (1 / 3) ^ 2 = 0.111111111...
    const leagues = compute('simple', [
      ['A', 1, null],
      ['B', 2, null],
      ['C', 3, null]
    ]);

    expect(leagues[2]?.ldcRaw).toBe(0.11111111);
  });

  it('takes the alpha of its own model', () => {
    ldcSettings.alphaSimple = 1;
    ldcSettings.alphaBasket = 3;

    expect(compute('simple', SIMPLE).map((league) => league.ldcRaw)).toEqual([1, 0.75, 0.5, 0.25]);
    // Tier model scores 100, 80, 70: the third league is 0.7 ^ 3.
    const tiers: Entry[] = [
      ['A', 1, 5],
      ['B', 2, 5],
      ['C', 3, 3]
    ];
    expect(compute('basket', tiers, 'A')[2]?.ldcRaw).toBe(0.343);
  });

  it('scores a rank past the end of the list as 1 point', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const leagues = compute('simple', [
      ['A', 1, null],
      ['B', 3, null]
    ]);

    expect(leagues[1]?.ldcRaw).toBe(0.0001);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it('reports leagues that share a rank', () => {
    compute('simple', [
      ['A', 1, null],
      ['B', 2, null],
      ['C', 2, null],
      ['D', 4, null]
    ]);

    const problems = findLeaguesWithSameLDC().map((problem) => ({
      names: problem.leagues.map((league) => league.name),
      raw: problem.ldcRaw
    }));

    expect(problems).toEqual([{ names: ['B', 'C'], raw: 0.5625 }]);
  });
});

/** Twenty-one and fifty-one leagues reach the two higher floors of the lowest tier. */
const lowTier = (count: number): Entry[] => [
  ['A', 1, 5],
  ...Array.from({ length: count }, (_, index): Entry => [`L${index}`, index + 2, 3])
];

describe('tier model', () => {
  it.each<[string, Entry[], number[], number[]]>([
    [
      'two tiers',
      [
        ['A', 1, 5],
        ['B', 2, 5],
        ['C', 3, 3]
      ],
      [100, 80, 70],
      [1, 0.64, 0.49]
    ],
    [
      'a missing value as half a star',
      [
        ['A', 1, 5],
        ['D', 2, null]
      ],
      [100, 45],
      [1, 0.2025]
    ],
    [
      'the lowest tier down to 4 points',
      [
        ['A', 1, 5],
        ['C', 2, 3],
        ['E', 3, 3]
      ],
      [100, 70, 4],
      [1, 0.49, 0.0016]
    ]
  ])('scores %s', (_case, entries, scores, multipliers) => {
    const leagues = compute('basket', entries);

    expect(leagues.map((league) => league.inputScore)).toEqual(scores);
    expect(leagues.map((league) => league.multiplier)).toEqual(multipliers);
  });

  it('puts stars before rank', () => {
    const entries: Entry[] = [
      ['A', 1, 3],
      ['B', 2, 5]
    ];

    expect(multipliersByName(compute('basket', entries, 'B'))).toEqual({ A: 0.49, B: 1 });
  });

  it('counts a half star difference as a gap of 2.5 points', () => {
    // 100 - 10 - 2.5 - 2.5 = 85
    const leagues = compute('basket', [
      ['A', 1, 5],
      ['B', 2, 4.5]
    ]);

    expect(leagues[1]?.inputScore).toBe(85);
  });

  /** `count` five-star leagues and one league at each of the other star values, in rank order. */
  const tiers = (count: number, ...stars: number[]): Entry[] => [
    ['A', 1, 5],
    ...Array.from({ length: count - 1 }, (_, index): Entry => [`L${index}`, index + 2, 5]),
    ...stars.map((value, index): Entry => [`T${index}`, count + index + 1, value])
  ];

  it.each([
    ['a tier of 200 leagues 20 points wide', tiers(200, 3), 60],
    // 9 spans of 15 points do not fit: everything shrinks by 90 / 135.
    ['ten tiers shrunk to fit', tiers(1, 4.5, 4, 3.5, 3, 2.5, 2, 1.5, 1, 0.5), 10],
    // The two upper spans take 99.5 + 15 points, so the second lowest would end below 1 point.
    ['tiers shrunk once one would end below 1 point', tiers(595, 1, 0.5), 10],
    // Its top would be 4, the floor, so it moves up to 14 and stays 0.1 under the tier above.
    ['a lowest tier that would start at its floor', tiers(410, 1, 0.5), 6.4],
    ['a lowest tier that would start below zero', tiers(1, 4.5, 4, 3.5, 3, 2, 1), 4.9]
  ])('places the lowest league of %s', (_case, entries, score) => {
    expect(compute('basket', entries).at(-1)?.inputScore).toBeCloseTo(score, 9);
  });

  it.each([
    [20, 4],
    [21, 5],
    [50, 5],
    [51, 7]
  ])('ends a lowest tier of %i leagues at %i points', (count, floor) => {
    const leagues = compute('basket', lowTier(count));

    expect(leagues.at(-1)?.inputScore).toBeCloseTo(floor, 9);
  });
});

describe('the multiplier of a player', () => {
  const MAPPED = { ['X\u001FAnglia']: { name: 'B', nation: 'Włochy' } };

  beforeEach(() => {
    ldcSettings.model = 'simple';
    ldcSettings.leagues = [toLeague(['A', 1, null]), toLeague(['B', 2, null], 'Włochy')];
    computeLDC();
  });

  it.each([
    ['B', 'ITA', {}, 0.25],
    ['X', 'ENG', {}, 1],
    ['X', 'ENG', MAPPED, 0.25],
    ['X', 'SCO', MAPPED, 1],
    ['B', 'BRA', {}, 1]
  ])('for %s from %s is as documented', (league, country, mappings, multiplier) => {
    saveLeagueMappings(mappings);

    expect(getLDCForLeague(league, null, country)).toBe(multiplier);
  });

  it('is neutral while LDC is switched off', () => {
    ldcSettings.enabled = false;

    expect(getLDCForLeague('B', null, 'ITA')).toBe(1);
  });
});

/** Every ordering of the list. */
function permutations<T>(items: readonly T[]): T[][] {
  if (items.length <= 1) return [[...items]];
  return items.flatMap((item, index) =>
    permutations(items.toSpliced(index, 1)).map((rest) => [item, ...rest])
  );
}

const MIXED: Entry[] = [
  ['A', 1, 5],
  ['B', 2, 5],
  ['C', 3, 3.5],
  ['D', 4, 3.5],
  ['E', 5, 1]
];

describe.each<LDCModel>(['simple', 'basket'])('invariants of the %s model', (model) => {
  it('never gives a better rank a lower multiplier', () => {
    const multipliers = compute(model, MIXED).map((league) => league.multiplier);

    expect(multipliers).toEqual(multipliers.toSorted((left, right) => right - left));
  });

  it('gives the base league the multiplier 1', () => {
    const leagues = compute(model, MIXED, 'C');

    expect(leagues.find((league) => league.name === 'C')?.multiplier).toBe(1);
  });

  it('does not depend on the order in which ranked leagues are held', () => {
    const expected = multipliersByName(compute(model, MIXED));

    permutations(MIXED).forEach((entries) =>
      expect(multipliersByName(compute(model, entries))).toEqual(expected)
    );
  });
});
