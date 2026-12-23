/* eslint-disable sonarjs/cognitive-complexity */
import { NEGATIVE_STATS, SKIPPABLE_STATS, ZERO_SKIPPABLE_STATS } from '../config/scoreConfig';

import { parseNumber } from './parseNumber';
import { splitRange } from './splitRange';

type CleanValue = (val: unknown, isWage?: boolean) => any;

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
  return isEmpty(rawV) ? 0 : (cleanValue(rawV) as number) || 0;
}

/** The attempts behind each rate among the key stats. */
const RATE_ATTEMPTS: Record<string, readonly string[]> = {
  'Hdr %': ['Hdrs A'],
  'OP-Crs C %': ['OP-Crs A'],
  'OP-KP %': ['Pas A', 'K Pas'],
  'Pres C %': ['Pas A'],
  'Save Efficiency': ['Svh', 'Svt', 'Svp'],
  'Sv %': ['Svh', 'Svt', 'Svp', 'Conc'],
  'Tck Qual': ['Tck A']
};

// A rate without attempts is undefined, so its 0 is a gap. Every other 0 is a value.
function lacksAttempts(k: string, player: Record<string, any>, cleanValue: CleanValue): boolean {
  return RATE_ATTEMPTS[k]?.every((source) => numOf(player[source], cleanValue) === 0) ?? false;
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
    const v = cleanValue(rawV) as null | number;
    const isSkippable = (SKIPPABLE_STATS as readonly string[]).includes(k);
    const isZeroSkippable = (ZERO_SKIPPABLE_STATS as readonly string[]).includes(k);
    const fieldEmpty = isEmpty(rawV);
    const isZeroWithoutAttempts =
      v !== null && Math.abs(v) < 0.001 && lacksAttempts(k, player, cleanValue);

    let xGP90ShouldSkip = false;
    if (k === 'xGP/90' && isSkippable) {
      const totalSaves =
        numOf(player.Svh, cleanValue) +
        numOf(player.Svt, cleanValue) +
        numOf(player.Svp, cleanValue);
      xGP90ShouldSkip = totalSaves === 0;
    }

    let npGlsNpxG90ShouldSkip = false;
    if (k === 'NP-Gls-NP-xG/90' && isSkippable && v !== null && Math.abs(v) < 0.001) {
      const glsIsEmpty = isEmpty(player.Gls);
      const xGIsEmpty = isEmpty(player.xG);
      npGlsNpxG90ShouldSkip =
        (glsIsEmpty && xGIsEmpty) ||
        (numOf(player.Gls, cleanValue) === 0 && numOf(player.xG, cleanValue) === 0);
    }

    const isSkipped =
      (fieldEmpty && (isSkippable || isZeroSkippable)) ||
      isZeroWithoutAttempts ||
      xGP90ShouldSkip ||
      npGlsNpxG90ShouldSkip;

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
      let raw: number;
      if ((position === 'GK' && k === 'Pas %') || k === 'OP-KP %') {
        raw = (v - dist.p50) / dist.range;
      } else {
        raw = (v - dist.median) / dist.iqr;
        if ((NEGATIVE_STATS as readonly string[]).includes(k)) raw = -raw;
      }
      const sc = Math.max(0, Math.min(20, 10 + raw * 5));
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
