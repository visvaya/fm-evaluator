import { describe, expect, it } from 'vitest';

import { POSITION_FILTERS, STATS_CONFIG } from '../config/scoreConfig';

import { computeStatScore, isSkippedStat } from './computeStatScore';

import type { StatDistribution } from './computeStatScore';

function cleanValue(val: unknown): null | number {
  if (val === null || val === undefined || val === '' || val === '-') return null;
  if (typeof val === 'number') return val;
  // A range reads as its middle, as in the real cleanValue.
  if (typeof val !== 'string') return null;
  const range = /^(\d+)-(\d+)$/.exec(val);
  if (range) return (Number(range[1]) + Number(range[2])) / 2;
  const n = Number(val);
  return isNaN(n) ? null : n;
}

const DIST_FLAT: Record<string, StatDistribution> = {
  Gls: { iqr: 5, median: 5, p50: 5, range: 10 },
  'Gls/90': { iqr: 0.3, median: 0.3, p50: 0.3, range: 0.6 },
  'Pas %': { iqr: 10, median: 80, p50: 80, range: 20 },
  'OP-KP %': { iqr: 5, median: 10, p50: 10, range: 10 },
  'xGP/90': { iqr: 1, median: 1, p50: 1, range: 2 }
};

const BASE_PLAYER: Record<string, unknown> = {
  Mins: 2000,
  Gls: 10,
  'Gls/90': 0.45,
  'Pas %': 85,
  'OP-KP %': 12,
  'xGP/90': 1.2
};

describe('computeStatScore – isLow path', () => {
  it('returns sScore 0 and shows raw values in sD when isLow', () => {
    const { sScore, sD, missingStatCount } = computeStatScore(
      BASE_PLAYER,
      ['Gls', 'Gls/90'],
      { isLow: true, position: 'ST', statDist: DIST_FLAT },
      cleanValue
    );
    expect(sScore).toBe(0);
    expect(sD[0].score).toBeNull();
    expect(sD[0].val).not.toBe('-');
    // isLow always increments missingStatCount
    expect(missingStatCount).toBe(2);
  });

  it('shows dash for missing stat in isLow', () => {
    const player = { ...BASE_PLAYER, Gls: null };
    const { sD } = computeStatScore(
      player,
      ['Gls'],
      { isLow: true, position: 'ST', statDist: DIST_FLAT },
      cleanValue
    );
    expect(sD[0].val).toBe('-');
    expect(sD[0].missing).toBe(true);
  });
});

describe('computeStatScore – normal path', () => {
  it('returns sScore > 0 for player above average', () => {
    // Gls median=5, iqr=5 → player has Gls=10 → raw=(10-5)/5=1 → sc=10+1*5=15
    const { sScore, sD } = computeStatScore(
      { ...BASE_PLAYER, 'Gls/90': null },
      ['Gls'],
      { isLow: false, position: 'ST', statDist: DIST_FLAT },
      cleanValue
    );
    expect(sScore).toBeGreaterThan(10);
    expect(sD[0].score).toBeCloseTo(15);
  });

  it('scores are clamped to 0-20', () => {
    const player = { ...BASE_PLAYER, Gls: 100 };
    const { sD } = computeStatScore(
      player,
      ['Gls'],
      { isLow: false, position: 'ST', statDist: DIST_FLAT },
      cleanValue
    );
    expect(sD[0].score).toBe(20);
  });

  it('treats negative stats inversely', () => {
    // NEGATIVE_STATS contains 'Poss Lost/90' – lower is better
    // player value=0.1, median=0.5, iqr=0.4 → raw=(0.1-0.5)/0.4=-1 → negated=1 → sc=10+1*5=15
    const dist = { 'Poss Lost/90': { iqr: 0.4, median: 0.5, p50: 0.5, range: 0.8 } };
    const { sD } = computeStatScore(
      { ...BASE_PLAYER, 'Poss Lost/90': 0.1 },
      ['Poss Lost/90'],
      { isLow: false, position: 'MC', statDist: dist },
      cleanValue
    );
    expect(sD[0].score).toBeCloseTo(15);
  });

  it('leaves a missing stat out and renormalizes the remaining weights', () => {
    const { missingStatCount, sD, sScore, totalStatWeight } = computeStatScore(
      { ...BASE_PLAYER, 'Gls/90': null },
      ['Gls', 'Gls/90'],
      { isLow: false, position: 'ST', statDist: DIST_FLAT },
      cleanValue
    );
    expect(missingStatCount).toBe(1);
    expect(sD[1]).toMatchObject({ score: null, val: '-' });
    expect(sScore).toBe(sD[0].score);
    expect(totalStatWeight).toBeCloseTo(1.5);
  });

  it('gives no stat score when more than half of the weight is missing', () => {
    const { sScore, totalStatWeight } = computeStatScore(
      { ...BASE_PLAYER, Gls: null },
      ['Gls', 'Gls/90'],
      { isLow: false, position: 'ST', statDist: DIST_FLAT },
      cleanValue
    );
    expect(sScore).toBe(0);
    expect(totalStatWeight).toBe(0);
  });

  it('uses p50/range for GK Pas %', () => {
    // p50=80, range=20, player=85 → raw=(85-80)/20=0.25 → sc=10+0.25*5=11.25
    const player = { ...BASE_PLAYER };
    const { sD } = computeStatScore(
      player,
      ['Pas %'],
      { isLow: false, position: 'GK', statDist: DIST_FLAT },
      cleanValue
    );
    expect(sD[0].score).toBeCloseTo(11.25);
  });

  it('uses p50/range for OP-KP %', () => {
    // p50=10, range=10, player=12 → raw=(12-10)/10=0.2 → sc=10+0.2*5=11
    const { sD } = computeStatScore(
      BASE_PLAYER,
      ['OP-KP %'],
      { isLow: false, position: 'MC', statDist: DIST_FLAT },
      cleanValue
    );
    expect(sD[0].score).toBeCloseTo(11);
  });

  it('returns totalStatWeight summing all weights', () => {
    const { totalStatWeight } = computeStatScore(
      BASE_PLAYER,
      ['Gls', 'Gls/90'],
      { isLow: false, position: 'ST', statDist: DIST_FLAT },
      cleanValue
    );
    // weights: i=0 → 1+(1/2)=1.5; i=1 → 1+(0/2)=1.0; total=2.5
    expect(totalStatWeight).toBeCloseTo(2.5);
  });

  it('returns empty result for no keyStats', () => {
    const { sScore, sD, missingStatCount, rangeStatCount } = computeStatScore(
      BASE_PLAYER,
      [],
      { isLow: false, position: 'ST', statDist: DIST_FLAT },
      cleanValue
    );
    expect(sScore).toBe(0);
    expect(sD).toHaveLength(0);
    expect(missingStatCount).toBe(0);
    expect(rangeStatCount).toBe(0);
  });

  it('counts range values in rangeStatCount', () => {
    const player = { ...BASE_PLAYER, Gls: '8-12' };
    const { rangeStatCount } = computeStatScore(
      player,
      ['Gls'],
      { isLow: false, position: 'ST', statDist: DIST_FLAT },
      cleanValue
    );
    expect(rangeStatCount).toBe(1);
  });
});

function scoredAndSkipped(stat: string, player: Record<string, unknown>) {
  const { sD } = computeStatScore(
    player,
    [stat],
    { isLow: false, position: 'MC', statDist: {} },
    cleanValue
  );
  return sD.map(({ score, skipped }) => ({ scored: score !== null, skipped }));
}

describe('zero values', () => {
  it('scores a zero count', () => {
    expect(scoredAndSkipped('CCC/90', { CCC: 0, 'CCC/90': 0 })).toEqual([
      { scored: true, skipped: false }
    ]);
  });

  it('scores a zero rate that had attempts', () => {
    expect(scoredAndSkipped('Hdr %', { 'Hdr %': 0, 'Hdrs A': 5 })).toEqual([
      { scored: true, skipped: false }
    ]);
  });

  it('leaves out a zero rate without attempts', () => {
    expect(scoredAndSkipped('Hdr %', { 'Hdr %': 0, 'Hdrs A': 0 })).toEqual([
      { scored: false, skipped: true }
    ]);
  });

  it('scores a non-zero rate whose attempts column is absent', () => {
    expect(scoredAndSkipped('Hdr %', { 'Hdr %': 40 })).toEqual([{ scored: true, skipped: false }]);
  });

  it.each([
    ['Pres C %', { 'Pres C %': 0, 'Pas A': 200, 'Pres A': 0 }],
    ['Dist/90', { 'Dist/90': '0', Distance: '-' }],
    ['Pas %', { 'Pas %': 0, 'Pas A': 0 }],
    ['ShT %', { 'ShT %': 0, Shots: 0 }],
    ['Tck W %', { 'Tck W %': 0, 'Tck A': 0 }]
  ])('leaves out %s without its source', (stat, player) => {
    expect(scoredAndSkipped(stat, player)).toEqual([{ scored: false, skipped: true }]);
  });

  it.each([
    ['Pres C %', { 'Pres C %': 0, 'Pres A': 20 }],
    ['Dist/90', { 'Dist/90': 0, Distance: 100 }],
    ['Pas %', { 'Pas %': 0, 'Pas A': 3 }]
  ])('scores a zero %s with a source', (stat, player) => {
    expect(scoredAndSkipped(stat, player)).toEqual([{ scored: true, skipped: false }]);
  });
});

describe('isSkippedStat – rates without attempts', () => {
  const configured = [
    ...Object.values(STATS_CONFIG).flat(),
    ...Object.values(POSITION_FILTERS).flatMap((filters) => Object.keys(filters))
  ];
  // Every percentage or per-attempt ratio that a role scores or filters by.
  const rates = [
    ...new Set(
      [...configured, 'Cr C/A'].filter((name) =>
        /%|C\/A|\/Shot|Tck Qual|Tck R|Save Efficiency/.test(name)
      )
    )
  ];

  it.each(rates)('treats %s as a gap without attempts, whether 0 or absent', (name) => {
    expect(isSkippedStat(name, { [name]: '0' }, cleanValue)).toBe(true);
    expect(isSkippedStat(name, {}, cleanValue)).toBe(true);
  });

  it.each([
    ['Conv %', 'Shots'],
    ['Cr C/A', 'Cr A'],
    ['CCC %', 'Ch C/90'],
    ['NP-xG/Shot', 'statistic_shots'],
    ['Gls In Box %', 'Gls'],
    ['In Box Conv %', 'Shots'],
    ['Shts In %', 'Shots'],
    ['Pr Pass Yield %', 'Pas A'],
    ['Duels Win %', 'Hdrs A']
  ])('keeps a 0 %s with attempts as a value', (name, attempts) => {
    expect(isSkippedStat(name, { [name]: '0', [attempts]: 4 }, cleanValue)).toBe(false);
  });
});

describe('computeStatScore – a statistic without a pool distribution', () => {
  it('counts from 0 in steps of 1', () => {
    // 10 + (1 - 0) / 1 * 5
    const { sScore } = computeStatScore(
      { 'xA/90': 1 },
      ['xA/90'],
      { isLow: false, position: 'AMC', statDist: {} },
      cleanValue
    );

    expect(sScore).toBe(15);
  });
});
