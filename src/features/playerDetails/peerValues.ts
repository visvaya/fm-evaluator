import { isSkippedStat } from '@/data/computeStatScore';

import type { ComparisonCleanValue } from './comparisonRuntime';

/** The values a player is compared with: the comparison chart and the percentile share them. */
export function getPeerValues(
  statName: string,
  contextData: Record<string, unknown>[],
  cleanValue: ComparisonCleanValue
): number[] {
  return contextData
    .filter((candidate) => !isSkippedStat(statName, candidate, cleanValue))
    .map((candidate) => cleanValue(candidate[statName]))
    .filter((value): value is number => typeof value === 'number');
}

/** Why the player cannot be compared with these values, or null when they can. */
export function getComparisonRefusal(
  playerValue: number,
  peerValues: number[]
): 'flat_range' | 'too_few_points' | null {
  const values = [...peerValues, playerValue];
  if (values.length < 4) return 'too_few_points';

  const min = Math.min(...values);
  const max = Math.max(...values);
  return !Number.isFinite(min) || !Number.isFinite(max) || min === max ? 'flat_range' : null;
}
