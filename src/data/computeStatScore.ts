/* eslint-disable sonarjs/cognitive-complexity */
import { NEGATIVE_STATS, SKIPPABLE_STATS, ZERO_SKIPPABLE_STATS } from '../config/scoreConfig';

import { parseNumber } from './parseNumber';
import { splitRange } from './splitRange';

type CleanValue = (val: unknown, isWage?: boolean) => unknown;

/** The smallest spread of a distribution; a spread this small says nothing about the pool. */
export const MIN_STAT_SPREAD = 0.01;

const POINTS_PER_STEP = 5;

export interface StatDetail {
  isLow?: boolean;
  isRange: boolean;
  missing: boolean;
  name: string;
  rawValue: unknown;
  score: null | number;
  skipped: boolean;
  val: string;
  weight: number;
}

export interface StatDistribution {
  iqr: number;
  median: number;
  p50: number;
  range: number;
}

export interface StatScoreResult {
  missingStatCount: number;
  rangeStatCount: number;
  sD: StatDetail[];
  sScore: number;
  totalStatWeight: number;
}

function isEmpty(rawV: unknown): boolean {
  return rawV === null || rawV === undefined || rawV === '' || rawV === '-';
}

function numOf(rawV: unknown, cleanValue: CleanValue): number {
  return isEmpty(rawV) ? 0 : Number(cleanValue(rawV)) || 0;
}

/** The source behind each rate or distance that a role scores or filters by. */
const PASSES = ['Pas A', 'Ps A', 'Passes Attempted', 'statistic_passes_attempted'];
const SHOTS = ['Shots', 'statistic_shots'];
const RATE_ATTEMPTS: Record<string, readonly string[]> = {
  'CCC %': ['Ch C/90', 'Chances Created/90', 'Ch C'],
  'Conv %': SHOTS,
  'Cr C/A': ['Cr A'],
  'Dist/90': ['Distance', 'Dist', 'Distance Covered'],
  'Duels Win %': ['Hdrs A', 'Tck A', 'Tackles Attempted'],
  'Gls In Box %': ['Gls', 'statistic_goals'],
  'Hdr %': ['Hdrs A', 'statistic_headers_attempted'],
  'In Box Conv %': SHOTS,
  'NP-xG/Shot': SHOTS,
  'OP-Crs C %': ['OP-Crs A'],
  'OP-KP %': ['Pas A', 'K Pas'],
  'Pas %': PASSES,
  'Pr Pass Yield %': PASSES,
  'Pres C %': ['Pres A'],
  'Save Efficiency': ['Svh', 'Svt', 'Svp'],
  'ShT %': SHOTS,
  'Shts In %': SHOTS,
  'Sv %': [
    'Svh',
    'Svt',
    'Svp',
    'Conc',
    'statistic_saves_held',
    'statistic_saves_tipped',
    'statistic_saves_parried',
    'statistic_goals_conceded'
  ],
  'Tck Qual': ['Tck A'],
  'Tck R': ['Tck A', 'statistic_tackles_attempted'],
  'Tck W %': ['Tck A', 'Tackles Attempted', 'statistic_tackles_attempted']
};

/** Rates whose sources are parts of the attempts, not other names for the same number. */
const SUMMED_ATTEMPTS: Record<string, readonly string[]> = {
  'Duels Win %': ['Hdrs A', 'Tck A'],
  'Sv %': ['Svh', 'Svt', 'Svp', 'Conc']
};

function attemptsOf(k: string, player: Record<string, unknown>, cleanValue: CleanValue): number {
  const summed = SUMMED_ATTEMPTS[k];
  if (summed) {
    return summed.reduce((total, source) => total + numOf(player[source], cleanValue), 0);
  }
  return Math.max(0, ...(RATE_ATTEMPTS[k] ?? []).map((s) => numOf(player[s], cleanValue)));
}

// Where the pool has no spread to measure a difference by, it is measured in events.
function eventsBetween(
  k: string,
  difference: number,
  player: Record<string, unknown>,
  cleanValue: CleanValue
): number {
  const { Mins } = player;
  if (k.endsWith('/90')) return (difference * (numOf(Mins, cleanValue) || 90)) / 90;
  const attempts = k.includes('%') ? attemptsOf(k, player, cleanValue) : 0;
  return attempts > 0 ? (difference / 100) * attempts : Math.sign(difference);
}

// A rate without attempts is undefined, so its 0 or absence is a gap. Every other 0 is a value.
function lacksAttempts(
  k: string,
  player: Record<string, unknown>,
  cleanValue: CleanValue
): boolean {
  return RATE_ATTEMPTS[k]?.every((source) => numOf(player[source], cleanValue) === 0) ?? false;
}

/** True where the row has no value for a stat: scoring and charts leave it out. */
export function isSkippedStat(
  k: string,
  player: Record<string, unknown>,
  cleanValue: CleanValue
): boolean {
  const rawV = player[k];
  const v = cleanValue(rawV);
  const isZero = typeof v === 'number' && Math.abs(v) < 0.001;
  const isSkippable = (SKIPPABLE_STATS as readonly string[]).includes(k);

  if (isEmpty(rawV) && (ZERO_SKIPPABLE_STATS as readonly string[]).includes(k)) return true;
  if ((isZero || isEmpty(rawV)) && lacksAttempts(k, player, cleanValue)) return true;
  if (!isSkippable) return false;
  if (isEmpty(rawV)) return true;
  if (k === 'xGP/90') {
    return ['Svh', 'Svt', 'Svp'].every((source) => numOf(player[source], cleanValue) === 0);
  }
  const { Gls, xG } = player;
  return (
    k === 'NP-Gls-NP-xG/90' && isZero && numOf(Gls, cleanValue) === 0 && numOf(xG, cleanValue) === 0
  );
}

function detectStatRange(rawV: unknown): boolean {
  if (rawV === null || rawV === undefined) return false;
  const s = String(rawV).trim();
  if (!/\d/.test(s)) return false;
  if (s.startsWith('-') || s.startsWith('–') || s.startsWith('\u2014')) return false;
  if (!s.includes('-') && !s.includes('–') && !s.includes('\u2014')) return false;
  const m = splitRange(s);
  if (!m) return false;
  return parseNumber(m[0]) !== null && parseNumber(m[1]) !== null;
}

export function computeStatScore(
  player: Record<string, any>,
  keyStats: string[],
  config: { isLow: boolean; position: string; statDist: Record<string, StatDistribution> },
  cleanValue: CleanValue
): StatScoreResult {
  const { isLow, position, statDist } = config;
  const sD: StatDetail[] = [];
  let sSum = 0;
  let sW = 0;
  let missingWeight = 0;
  let missingStatCount = 0;
  let rangeStatCount = 0;

  keyStats.forEach((k, i) => {
    let w = 1 + (keyStats.length - 1 - i) / keyStats.length;
    if (position === 'GK' && k === 'xGP/90') w *= 1.2;

    const rawV = player[k];
    const cleaned = cleanValue(rawV);
    const v = typeof cleaned === 'number' ? cleaned : null;
    const fieldEmpty = isEmpty(rawV);
    const isSkipped = isSkippedStat(k, player, cleanValue);

    const isRange = !fieldEmpty && !isSkipped && detectStatRange(rawV);
    if (isRange) rangeStatCount++;

    if (isLow) {
      sD.push({
        isLow: true,
        isRange,
        missing: fieldEmpty,
        name: k,
        rawValue: rawV,
        score: null,
        skipped: isSkipped,
        val: fieldEmpty || isSkipped ? '-' : v === null ? '-' : v.toFixed(2),
        weight: w
      });
      missingStatCount++;
    } else if (isSkipped || v === null) {
      // Left out: the weights of the remaining stats decide the score.
      missingWeight += w;
      sD.push({
        isRange: false,
        missing: true,
        name: k,
        rawValue: rawV,
        score: null,
        skipped: isSkipped,
        val: '-',
        weight: w
      });
      missingStatCount++;
    } else {
      const dist = statDist[k] ?? { iqr: 1, median: 0, p50: 0, range: 1 };
      const usesRange = (position === 'GK' && k === 'Pas %') || k === 'OP-KP %';
      const difference = v - (usesRange ? dist.p50 : dist.median);
      const spread = usesRange ? dist.range : dist.iqr;
      // The tolerance covers the rounding of a difference such as 90.01 - 90.
      const steps =
        spread <= MIN_STAT_SPREAD + 1e-9
          ? eventsBetween(k, difference, player, cleanValue)
          : difference / spread;
      const isNegative = (NEGATIVE_STATS as readonly string[]).includes(k);
      const sc = Math.max(0, Math.min(20, 10 + (isNegative ? -steps : steps) * POINTS_PER_STEP));
      sSum += sc * w;
      sW += w;
      sD.push({
        isRange,
        missing: false,
        name: k,
        rawValue: rawV,
        score: sc,
        skipped: false,
        val: v.toFixed(2),
        weight: w
      });
    }
  });

  // With more than half of the stat weight missing there is no stat score.
  const hasScore = sW > 0 && missingWeight <= sW;

  return {
    missingStatCount,
    rangeStatCount,
    sD,
    sScore: hasScore ? sSum / sW : 0,
    totalStatWeight: hasScore ? sW : 0
  };
}
