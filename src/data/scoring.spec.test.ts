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

const derive = (player: Record<string, unknown>) =>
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

const shooter = (shots: number): Record<string, unknown> => ({
  Mins: 900,
  statistic_goals: 0,
  statistic_shots: shots,
  statistic_shots_outside_box_per_90: shots / 10
});

const shtsIn = (player: Record<string, unknown>) =>
  buildFilterResults({ cleanValue, filters: { 'Shts In %': 30 }, player: { ...player, uid: '1' } })
    .filterResults[0];

describe('gaps and zeros', () => {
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
    const player: Record<string, unknown> = {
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
});

describe('combined files', () => {
  it('sums a total as imported and divides each input by its own minutes', () => {
    // 8 xG over 1800 minutes, 2 xA from the file that has 900 of them.
    const player: Record<string, unknown> = {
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
  });

  it('gives no score without any of them', () => {
    const result = computeAttributeScore({ Acc: '-' }, coeffs, cleanValue);

    expect(result).toMatchObject({ aScore: 0, totalAttrWeight: 0 });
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
