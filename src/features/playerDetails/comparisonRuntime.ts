import { POSITION_FILTERS } from '@/config/scoreConfig';
import { processor } from '@/data/dataProcessor';
import { useSettingsStore } from '@/store/useSettingsStore';
import { calculatePercentile } from '@/ui/statPercentiles';

import { getComparisonRefusal, getPeerValues } from './peerValues';

import type { PlayerMetricBreakdownRow } from './modelTypes';

export type ComparisonKind = 'attribute' | 'filter' | 'stat';

export type ComparisonCleanValue = (value: unknown) => null | number | string;

interface FilterDistribution {
  max?: unknown;
  min?: unknown;
}

type FilterDistributionRecord = Record<string, FilterDistribution>;

export interface PlayerDetailsComparisonRuntime {
  cleanValue: ComparisonCleanValue;
  filterDistributionCache: ReadonlyMap<string, FilterDistributionRecord>;
  maxBeeswarmPlayers: number;
  mergedData: readonly Record<string, unknown>[];
  minMins: null | number;
}

interface ComparisonContextDataOptions {
  currentPosition: string;
  kind: ComparisonKind;
  runtime: PlayerDetailsComparisonRuntime;
}

interface CreateComparisonRuntimeOptions {
  cleanValue: ComparisonCleanValue;
  filterDistributionCache?: ReadonlyMap<string, FilterDistributionRecord>;
  maxBeeswarmPlayers?: number;
  mergedData?: readonly Record<string, unknown>[];
  minMins: null | number;
}

function matchesPosition(candidate: Record<string, unknown>, currentPosition: string) {
  if (currentPosition === 'GK') {
    return candidate.Position === 'GK';
  }

  return candidate.Position !== 'GK';
}

export function createPlayerDetailsComparisonRuntime({
  cleanValue,
  filterDistributionCache = new Map(),
  maxBeeswarmPlayers = 500,
  mergedData = [],
  minMins
}: CreateComparisonRuntimeOptions): PlayerDetailsComparisonRuntime {
  return {
    cleanValue,
    filterDistributionCache,
    maxBeeswarmPlayers,
    mergedData,
    minMins
  };
}

export function createPlayerDetailsComparisonRuntimeFromProcessor(
  minMins: null | number
): PlayerDetailsComparisonRuntime {
  return createPlayerDetailsComparisonRuntime({
    cleanValue: (value) => processor.cleanValue(value),
    filterDistributionCache: processor.filterDistributionCache,
    maxBeeswarmPlayers: useSettingsStore.getState().settings.maxBeeswarmPlayers,
    mergedData: processor.mergedData,
    minMins
  });
}

export function getComparisonContextData({
  currentPosition,
  kind,
  runtime
}: ComparisonContextDataOptions): Record<string, unknown>[] {
  return runtime.mergedData.filter((candidate) => {
    if (!candidate || typeof candidate !== 'object') {
      return false;
    }

    if (!matchesPosition(candidate, currentPosition)) {
      return false;
    }

    if (kind === 'attribute' || runtime.minMins === null) {
      return true;
    }

    const mins = Number(runtime.cleanValue(candidate.Mins) || 0);
    return mins >= runtime.minMins;
  });
}

/**
 * The player's value as the comparison group holds its own. A row value is rounded to two
 * decimals, so a small adjusted value would otherwise read as zero.
 */
export function getComparisonPlayerValue(
  { chartValue, sourceKey }: { chartValue: null | number; sourceKey: string },
  player: object,
  cleanValue: ComparisonCleanValue
): null | number {
  if (chartValue === null) return null;

  const exact = cleanValue(Reflect.get(player, sourceKey));
  return typeof exact === 'number' ? exact : chartValue;
}

interface ComparisonPercentileOptions {
  cleanValue: ComparisonCleanValue;
  contextData: Record<string, unknown>[];
  player: object;
}

/** Null where the comparison chart of the row is unavailable. */
export function getComparisonPercentile(
  row: PlayerMetricBreakdownRow,
  { cleanValue, contextData, player }: ComparisonPercentileOptions
): null | number {
  const value = getComparisonPlayerValue(row, player, cleanValue);
  if (row.isLow || row.isMissing || value === null) return null;

  const peers = getPeerValues(row.sourceKey, contextData, cleanValue);
  if (getComparisonRefusal(value, peers)) return null;

  const percentile = calculatePercentile(value, peers);
  return percentile === null ? null : Number(percentile.toFixed(1));
}

export function getFilterDistribution(
  runtime: PlayerDetailsComparisonRuntime,
  currentPosition: string,
  filterName: string
) {
  const filterDist = runtime.filterDistributionCache.get(currentPosition) || {};
  return filterDist[filterName] || null;
}

export function getFilterLimitRange(
  currentPosition: string,
  filterName: string
): { max: null | number; min: null | number } {
  const filterLimit = (
    POSITION_FILTERS as Record<string, Record<string, number | { max?: number }>>
  )[currentPosition]?.[filterName];

  if (typeof filterLimit === 'number') {
    return { max: null, min: filterLimit };
  }

  if (
    typeof filterLimit === 'object' &&
    filterLimit !== null &&
    typeof filterLimit.max === 'number'
  ) {
    return { max: filterLimit.max, min: null };
  }

  return { max: null, min: null };
}
