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
