import { createCleanValue } from '@/data/cleanValue';
import { isSkippedStat } from '@/data/computeStatScore';
import { isInRoleGroup } from '@/data/roleGroup';
import { getPlayerRuntimeRows } from '@/lib/playerRuntimeCache';
import { getEffectiveMinMins } from '@/store/useSettingsStore';

const cleanValue = createCleanValue(new Map());

export function calculatePercentile(value: number, sortedValues: number[]): null | number {
  if (
    !sortedValues ||
    sortedValues.length === 0 ||
    value === null ||
    value === undefined ||
    Number.isNaN(value)
  ) {
    return null;
  }

  const count = sortedValues.filter((sortedValue) => sortedValue <= value).length;
  return (count / sortedValues.length) * 100;
}

export function getStatPercentile(
  statName: string,
  playerValue: number,
  position: string,
  isAttribute = false
): null | number {
  if (playerValue === null || playerValue === undefined || Number.isNaN(playerValue)) {
    return null;
  }

  const playerRows = getPlayerRuntimeRows();
  const minMins = getEffectiveMinMins();

  // A statistic is compared within the pool that scoring builds its distributions from.
  const contextData = isAttribute
    ? playerRows
    : playerRows.filter(
        (candidate: Record<string, unknown>) =>
          isInRoleGroup(candidate, position) &&
          !isSkippedStat(statName, candidate, cleanValue) &&
          (Number(cleanValue(candidate.Mins)) || 0) >= minMins
      );

  const values = contextData
    .map((candidate: Record<string, unknown>) => cleanValue(candidate[statName]))
    .filter((value: null | number): value is number => value !== null && !Number.isNaN(value))
    .toSorted((a: number, b: number) => a - b);

  return calculatePercentile(playerValue, values);
}
