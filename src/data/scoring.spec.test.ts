import { describe, expect, it } from 'vitest';

import { createCleanValue } from './cleanValue';
import { computeAttributeScore } from './computeAttributeScore';
import { computeStatScore, type StatDistribution } from './computeStatScore';
import { deriveProcessorStats } from './deriveStats';
import { ensureRoleDistributions } from './roleDistributions';
import {
  buildCalculatedScoreEntry,
  buildFilterResults,
  resolveTotalScore
} from './scorePostProcessing';

import type { PlayerRow } from './playerRow';

/** The worked examples of docs/domain/scoring.md, computed by hand from the rules there. */

const cleanValue = createCleanValue(new Map());

function scoreStats(
  keyStats: string[],
  player: Record<string, unknown>,
  pool: Record<string, unknown>[],
  role = 'AMC'
) {
  const distributions = new Map<string, Record<string, StatDistribution>>();
  ensureRoleDistributions({
    cleanValue,
    keyStats,
    mergedData: pool,
    role,
    statDistributionCache: distributions,
    threshold: null
  });
  const statDist = distributions.get(role) ?? {};
  return computeStatScore(player, keyStats, { isLow: false, position: role, statDist }, cleanValue);
}

const poolOf = (key: string, values: number[]) => values.map((value) => ({ [key]: value }));

const derive = (player: PlayerRow) =>
  deriveProcessorStats({
    cleanValue,
    defaultPossession: 50,
    getTeamPossession: () => null,
    player
  });

// Median 0.30, quartiles 0.20 and 0.40, so the spread is 0.20.
const XA_POOL = poolOf('xA/90', [0.1, 0.2, 0.3, 0.4, 0.5]);

describe('one statistic', () => {
  it('scores 10 at the median and 5 points per spread', () => {
    expect(scoreStats(['xA/90'], { 'xA/90': 0.4 }, XA_POOL).sScore).toBeCloseTo(12.5);
    expect(scoreStats(['xA/90'], { 'xA/90': 1.5 }, XA_POOL).sScore).toBe(20);
  });

  it('counts downwards for a statistic where less is better', () => {
    const pool = poolOf('Poss Lost/90', [10, 12, 14, 16, 18]);

    // 10 - (16 - 14) / 4 * 5
    expect(scoreStats(['Poss Lost/90'], { 'Poss Lost/90': 16 }, pool).sScore).toBeCloseTo(7.5);
  });

  it('moves 5 points per event when a per-90 statistic has no spread', () => {
    const pool = poolOf('Int/90', [0, 0, 0, 0, 0]);

    // 0.1 per 90 over 900 minutes is one interception.
    const { sScore } = scoreStats(['Int/90'], { 'Int/90': 0.1, Mins: 900 }, pool);

    expect(sScore).toBeCloseTo(15);
  });

  it('counts events from the attempts when a rate has no spread', () => {
    const pool = poolOf('Hdr %', [50, 50, 50, 50, 50]).map((row) => ({ ...row, 'Hdrs A': 8 }));

    // 75% of 8 headers is two more than 50% of them.
    expect(scoreStats(['Hdr %'], { 'Hdr %': 75, 'Hdrs A': 8 }, pool).sScore).toBe(20);
    // 75% of 4 headers is one more.
    expect(scoreStats(['Hdr %'], { 'Hdr %': 75, 'Hdrs A': 4 }, pool).sScore).toBeCloseTo(15);
    expect(scoreStats(['Hdr %'], { 'Hdr %': 25, 'Hdrs A': 4 }, pool).sScore).toBeCloseTo(5);
  });

  it('measures any spread above zero by the spread, at least 0.01', () => {
    // Median 0.01, quartiles 0 and 0.01: 10 + (0.02 - 0.01) / 0.01 * 5
    const pool = poolOf('Int/90', [0, 0, 0.01, 0.01, 0.01]);
    const narrow = poolOf('Int/90', [0, 0, 0.005, 0.005, 0.005]);

    expect(scoreStats(['Int/90'], { 'Int/90': 0.02, Mins: 900 }, pool).sScore).toBeCloseTo(15);
    // A spread of 0.005 counts as 0.01: 10 + (0.01 - 0.005) / 0.01 * 5
    expect(scoreStats(['Int/90'], { 'Int/90': 0.01, Mins: 900 }, narrow).sScore).toBeCloseTo(12.5);
  });

  it('takes a percentile of zero as a value', () => {
    // Ten zeros and one outlier: both percentiles are 0, so there is no spread.
    const pool = poolOf('OP-KP %', [...Array.from({ length: 10 }, () => 0), 40]).map((row) => ({
      ...row,
      'Pas A': 100
    }));

    // 2% of 100 passes is two events up.
    expect(scoreStats(['OP-KP %'], { 'OP-KP %': 1, 'Pas A': 100 }, pool).sScore).toBeCloseTo(15);
  });

  it('counts one event when the events cannot be counted', () => {
    const pool = poolOf('Tck Qual', [2, 2, 2, 2, 2]);

    expect(scoreStats(['Tck Qual'], { 'Tck Qual': 9 }, pool).sScore).toBe(15);
  });

  it('uses the 10th to 90th percentile range for the pass rate of a goalkeeper', () => {
    const pool = poolOf('Pas %', [60, 65, 70, 75, 80]).map((row) => ({ ...row, Position: 'GK' }));

    // p10 60, p50 70, p90 80: 10 + (75 - 70) / 20 * 5
    expect(scoreStats(['Pas %'], { 'Pas %': 75 }, pool, 'GK').sScore).toBeCloseTo(11.25);
  });
});

describe('a small pool', () => {
  it.each([[[]], [[0.3]]])('has median 0 and spread 1 (pool %j)', (values) => {
    expect(scoreStats(['xA/90'], { 'xA/90': 1 }, poolOf('xA/90', values)).sScore).toBe(15);
  });

  it('has a percentage range from 0 to 100 with the middle at 0', () => {
    expect(scoreStats(['Pas %'], { 'Pas %': 75 }, [], 'GK').sScore).toBeCloseTo(13.75);
  });

  it('takes its quartiles from the sorted values', () => {
    // Median 5, quartiles 3 and 7: 10 + (9 - 5) / 4 * 5
    const pool = poolOf('xA/90', [8, 7, 6, 5, 4, 3, 2, 1]);

    expect(scoreStats(['xA/90'], { 'xA/90': 9 }, pool).sScore).toBe(15);
  });

  it('counts a player with exactly the minimum minutes', () => {
    const statDistributionCache = new Map<string, Record<string, StatDistribution>>();
    ensureRoleDistributions({
      cleanValue,
      keyStats: ['xA/90'],
      mergedData: [1, 2, 3].map((value) => ({ Mins: 500 + value - 1, 'xA/90': value })),
      role: 'AMC',
      statDistributionCache,
      threshold: 500
    });

    expect(statDistributionCache.get('AMC')?.['xA/90']?.median).toBe(2);
  });
});

describe('several statistics', () => {
  const pool = [1, 2, 3, 4, 5].map((step) => ({
    'Drb/90': step,
    'Int/90': step,
    'xA/90': step / 10
  }));
  // Medians 0.3, 3 and 3, spreads 0.2, 2 and 2.
  const player = { 'Drb/90': 2, 'Int/90': 4, 'xA/90': 0.4 };

  it('weighs the first statistic of a role most', () => {
    // Weights 1.5 and 1, scores 12.5 and 7.5.
    expect(scoreStats(['xA/90', 'Drb/90'], player, pool).sScore).toBeCloseTo(10.5);
  });

  it('weighs the prevented goals of a goalkeeper 1.2 times', () => {
    // xGP/90 scores 12.5 with weight 1.5 * 1.2, Pas % scores 7.5 with weight 1.
    const gkPool = [1, 2, 3, 4, 5].map((step) => ({
      'Pas %': 50 + step * 10,
      Position: 'GK',
      'xGP/90': step / 10
    }));
    const keeper = { 'Pas %': 65, Position: 'GK', Svh: 3, 'xGP/90': 0.4 };
    const result = scoreStats(['xGP/90', 'Pas %'], keeper, gkPool, 'GK');
    const [prevented, passing] = result.sD;

    expect(result.sScore).toBeCloseTo(
      ((prevented?.score ?? 0) * 1.8 + (passing?.score ?? 0)) / 2.8
    );
    expect(prevented?.score).not.toBeCloseTo(passing?.score ?? 0);
  });

  it.each([
    [{}, false],
    [{ Svh: 0, Svp: 0, Svt: 0 }, true],
    [{ Svh: 0, Svp: 2, Svt: 0 }, false]
  ])('leaves prevented goals out only where the saves %o show no shot', (saves, skipped) => {
    const result = scoreStats(['xGP/90'], { Position: 'GK', 'xGP/90': 0.4, ...saves }, [], 'GK');

    expect(result.sD[0]?.skipped ?? false).toBe(skipped);
  });

  it('leaves a missing statistic out', () => {
    // Weights 5/3, 4/3 (missing) and 1, scores 12.5 and 12.5.
    const result = scoreStats(['xA/90', 'Drb/90', 'Int/90'], { ...player, 'Drb/90': '-' }, pool);

    expect(result.sScore).toBeCloseTo(12.5);
    expect(result.missingStatCount).toBe(1);
  });

  it('gives no score above half of the weight missing', () => {
    // Weights 1.5 (missing) and 1.
    const result = scoreStats(['xA/90', 'Drb/90'], { 'Drb/90': 2 }, pool);

    expect(result).toMatchObject({ sScore: 0, totalStatWeight: 0 });
  });
});

const shooter = (shots: number): PlayerRow => ({
  Mins: 900,
  statistic_goals: 0,
  statistic_shots: shots,
  statistic_shots_outside_box_per_90: shots / 10
});

const shtsIn = (player: PlayerRow) =>
  buildFilterResults({ cleanValue, filters: { 'Shts In %': 30 }, player: { ...player, uid: '1' } })
    .filterResults[0];

describe('gaps and zeros', () => {
  it('leaves out a statistic whose cell reads as empty', () => {
    const result = scoreStats(['xA/90', 'Drb/90'], { 'Drb/90': 'N/A', 'xA/90': 0.4 }, XA_POOL);

    expect(result.sD[1]).toMatchObject({ missing: true, skipped: true, val: '-' });
  });

  it('keeps a zero that has attempts behind it', () => {
    const player = shooter(4);
    derive(player);

    expect(shtsIn(player)).toMatchObject({ skipped: false, val: '0.00' });
  });

  it('treats a rate without attempts as a gap', () => {
    const player = shooter(0);
    derive(player);

    expect(shtsIn(player)).toMatchObject({ skipped: true, val: '-' });
  });

  it('needs 10 headers and 10 tackles for a duel win rate', () => {
    const player: PlayerRow = {
      Mins: 900,
      Hdrs: 5,
      'Hdrs A': 9,
      'Tck A': 30,
      'Tck C': 20
    };
    derive(player);

    const [duels] = buildFilterResults({
      cleanValue,
      filters: { 'Duels Win %': 50 },
      player: { ...player, uid: '1' }
    }).filterResults;

    expect(duels).toMatchObject({ skipped: true, val: '-' });
  });

  it('rebuilds some shares from the counts of an import and keeps the others', () => {
    // An import names every column by its schema id and by its English header.
    const player: PlayerRow = {
      Mins: 900,
      statistic_passes_attempted: 10,
      'Pas A': 10,
      statistic_passes_completed: 9,
      'Ps C': 9,
      'Pas %': '80',
      statistic_headers_attempted: 10,
      'Hdrs A': 10,
      statistic_headers_won: 4,
      Hdrs: 4,
      'Hdr %': '50',
      statistic_saves_held: 2,
      Svh: 2,
      statistic_saves_parried: 3,
      Svp: 3,
      statistic_saves_tipped: 5,
      Svt: 5,
      statistic_goals_conceded: 5,
      Conc: 5,
      'Sv %': '71',
      statistic_shots: 10,
      Shots: 10,
      statistic_shots_outside_box_per_90: '0.40',
      'Shots Outside Box/90': '0.40',
      'Shts In %': '99'
    };
    derive(player);

    expect(player).toMatchObject({
      'Hdr %': '50',
      'Pas %': '90.0',
      'Shts In %': '60.00',
      'Sv %': '66.7'
    });
  });

  it('derives a share of the whole', () => {
    const player: PlayerRow = { Mins: 900, 'Ps C': 10, 'Pas A': 10 };
    derive(player);

    expect(player['Pas %']).toBe('100.00');
  });
});

describe('counts rebuilt from rounded rates', () => {
  it('rounds shots from outside the box to whole shots', () => {
    // 4 shots in 1234 minutes are 0.29 per 90, which rebuilds to 3.98.
    const player: PlayerRow = {
      Mins: 1234,
      statistic_goals: 0,
      statistic_shots: 4,
      statistic_shots_outside_box_per_90: 0.29
    };

    derive(player);

    expect(player['Shts In %']).toBe('0.00');
    expect(player['In Box Conv %']).toBeUndefined();
  });

  it('rounds tackle attempts rebuilt from a success rate', () => {
    // 20 of 30 is 67%, which rebuilds to 29.85 attempts.
    const player: PlayerRow = { Mins: 1234, 'Tck C': 20, 'Tck R': 67 };

    derive(player);

    expect(player['Tck A/90']).toBe('2.19');
  });

  it('rebuilds no attempts from a rate of zero', () => {
    const player: PlayerRow = { Mins: 1234, 'Tck C': 0, 'Tck R': 0 };

    derive(player);

    expect(player['Tck A/90']).toBeUndefined();
  });

  it('rounds a rebuilt count in the minutes of the files that carry the total', () => {
    const player: PlayerRow = {
      Mins: 1100,
      statMinutes: { statistic_shots: 1000 },
      statistic_shots: 4,
      statistic_shots_outside_box_per_90: 0.36
    };

    derive(player);

    expect(player['Shts In %']).toBe('0.00');
  });
});

describe('combined files', () => {
  it('sums a total as imported and divides each input by its own minutes', () => {
    // 8 xG over 1800 minutes, 2 xA from the file that has 900 of them.
    const player: PlayerRow = {
      Mins: 1800,
      statMinutes: { xA: 900 },
      xA: 2,
      xG: 8
    };

    derive(player);

    expect(player).toMatchObject({ xGC: '10.00', 'xGC/90': '0.60' });
  });

  it('keeps a real zero rate from imported totals', () => {
    const player = {
      'Hdr %': 0,
      uid: '1',
      statistic_headers_attempted: 4
    };
    const [header] = buildFilterResults({
      cleanValue,
      filters: { 'Hdr %': 40 },
      player
    }).filterResults;

    expect(header).toMatchObject({ skipped: false, val: '0.00' });
  });
});

describe('attributes', () => {
  const coeffs = { Acc: 1, Pac: 1, Str: 0.5 };

  it('averages the attributes that are present', () => {
    // (10 * 1 + 20 * 0.5) / 1.5
    const result = computeAttributeScore({ Acc: 10, Str: 20 }, coeffs, cleanValue);

    expect(result.aScore).toBeCloseTo(13.33);
    expect(result.missingAttrCount).toBe(1);
    expect(result.aD[1]).toMatchObject({ isMissing: true, score: 0, val: 0 });
  });

  it('counts an unreadable or empty cell as missing, but not a zero', () => {
    const result = computeAttributeScore({ Acc: 'N/A', Pac: 0, Str: 'brak' }, coeffs, cleanValue);

    expect(result).toMatchObject({ aScore: 0, missingAttrCount: 2, totalAttrWeight: 1 });
    expect(computeAttributeScore({ Acc: 'abc', Pac: 10 }, coeffs, cleanValue).aScore).toBe(10);
  });

  it('gives no score without any of them', () => {
    const result = computeAttributeScore({ Acc: '-' }, coeffs, cleanValue);

    expect(result).toMatchObject({ aScore: 0, totalAttrWeight: 0 });
  });

  it('never gives a score below 0', () => {
    const goalkeeping = { Han: 0.009, TRO: -0.004 };

    expect(computeAttributeScore({ TRO: 15 }, goalkeeping, cleanValue).aScore).toBe(0);
    // (13 * 0.009 - 13 * 0.004) / 0.013
    expect(computeAttributeScore({ Han: 13, TRO: 13 }, goalkeeping, cleanValue).aScore).toBeCloseTo(
      5
    );
  });
});

const categoryOf = (missingAttrCount: number) =>
  buildCalculatedScoreEntry({
    attrDetails: [],
    attrScore: 10,
    cleanValue,
    club: '-',
    coeffKeys: ['Acc', 'Pac', 'Str', 'Vis'],
    filters: {},
    isLow: false,
    league: '-',
    mins: 900,
    missingAttrCount,
    missingStatCount: 0,
    name: 'Player',
    player: { uid: '1' },
    playerPosition: '-',
    rangeAttrCount: 0,
    rangeStatCount: 0,
    statDetails: [{}],
    statScore: 10,
    totalAttrWeight: 4 - missingAttrCount,
    totalStatWeight: 1
  });

describe('total score and data category', () => {
  it('averages the parts that exist', () => {
    expect(resolveTotalScore(12, 14, true, true)).toBe(13);
    expect(resolveTotalScore(12, 0, true, false)).toBe(12);
    expect(resolveTotalScore(0, 14, false, true)).toBe(14);
  });

  it('reports few attributes from half of them missing', () => {
    expect(categoryOf(1)).toMatchObject({
      dataCategory: 'Zakresy/niepełne atrybuty',
      hasManyMissing: false
    });
    expect(categoryOf(2)).toMatchObject({
      dataCategory: 'Brak/mało atrybutów',
      hasManyMissing: true
    });
  });
});

const inScale = (score: number) => score >= 0 && score <= 20;
const ascending = (scores: number[]) => scores.toSorted((a, b) => a - b);

describe('invariants of a score', () => {
  it.each([
    { pool: [0.1, 0.2, 0.3, 0.4, 0.5], position: 'AMC', stat: 'xA/90' },
    { pool: [0.3, 0.3, 0.3, 0.3, 0.5], position: 'AMC', stat: 'xA/90' },
    { pool: [0.3], position: 'AMC', stat: 'xA/90' },
    { pool: [60, 65, 70, 75, 80], position: 'GK', stat: 'Pas %' },
    { pool: [70, 70, 70, 70], position: 'GK', stat: 'Pas %' }
  ])('more $stat never lowers the score (pool $pool)', ({ pool, position, stat }) => {
    const scores = [0, 0.1, 0.3, 0.31, 1, 50, 70, 75, 100].map(
      (value) =>
        scoreStats([stat], { [stat]: value, Mins: 900 }, poolOf(stat, pool), position).sScore
    );

    expect(scores).toEqual(ascending(scores));
    expect(scores.every(inScale)).toBe(true);
  });

  it.each([[[10, 12, 14, 16, 18]], [[14, 14, 14, 14]]])(
    'less of a statistic where less is better never lowers the score (pool %j)',
    (pool) => {
      const scores = [30, 18, 14.1, 14, 12, 1, 0].map(
        (value) =>
          scoreStats(
            ['Poss Lost/90'],
            { 'Poss Lost/90': value, Mins: 900 },
            poolOf('Poss Lost/90', pool)
          ).sScore
      );

      expect(scores).toEqual(ascending(scores));
      expect(scores.every(inScale)).toBe(true);
    }
  );

  it('a higher attribute never lowers the attribute score, where its weight is positive', () => {
    const scores = Array.from(
      { length: 20 },
      (_, i) =>
        computeAttributeScore({ Acc: i + 1, Pac: 8 }, { Acc: 1, Pac: 0.5 }, cleanValue).aScore
    );

    expect(scores).toEqual(ascending(scores));
    expect(scores.every(inScale)).toBe(true);
  });
});
