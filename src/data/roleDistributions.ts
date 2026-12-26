import { POSITION_FILTERS } from '../config/scoreConfig';

import { isSkippedStat, type StatDistribution } from './computeStatScore';
import { isInRoleGroup } from './roleGroup';

type Row = Readonly<Record<string, unknown>>;

export interface FilterDistribution {
  max: number;
  min: number;
  values: number[];
}

interface EnsureRoleDistributionsArgs {
  cleanValue: (value: unknown) => unknown;
  filterDistributionCache?: Map<string, Record<string, FilterDistribution>>;
  keyStats: string[];
  mergedData: readonly Row[];
  role: string;
  statDistributionCache: Map<string, Record<string, StatDistribution>>;
  /** Players with fewer minutes do not shape the distributions; null keeps everyone. */
  threshold: null | number;
}

export function ensureRoleDistributions({
  cleanValue,
  filterDistributionCache,
  keyStats,
  mergedData,
  role,
  statDistributionCache,
  threshold
}: EnsureRoleDistributionsArgs) {
  // Built only on a cache miss: this runs for every player and role.
  let cachedPool: Row[] | undefined;
  const pool = () =>
    (cachedPool ??= mergedData.filter((player) => {
      const { Mins } = player;
      return (
        isInRoleGroup(player, role) &&
        (threshold === null || Number(cleanValue(Mins) ?? 0) >= threshold)
      );
    }));
  /** The values of one column in the pool, ascending. */
  const valuesOf = (key: string) => {
    const values: number[] = [];
    for (const player of pool()) {
      if (isSkippedStat(key, player, cleanValue)) continue;
      const value = cleanValue(player[key]);
      if (typeof value === 'number' && !Number.isNaN(value)) values.push(value);
    }
    return values.toSorted((a, b) => a - b);
  };

  // A row that scoring skips for a stat does not shape its distribution either.
  let statDist = statDistributionCache.get(role);
  if (!statDist) {
    statDist = Object.fromEntries<StatDistribution>(
      keyStats.map((key) => {
        const vals = valuesOf(key);
        const usesRange = (role === 'GK' && key === 'Pas %') || key === 'OP-KP %';
        const at = (position: number) => vals[Math.floor(position)] ?? 0;

        if (vals.length < 2) {
          const fallback = usesRange
            ? { p10: 0, p50: 0, p90: 100, range: 100 }
            : { iqr: 1, median: 0 };
          return [key, fallback] as const;
        }
        if (usesRange) {
          const p10 = at(vals.length * 0.1);
          const p90 = at(vals.length * 0.9);
          return [key, { p10, p50: at(vals.length * 0.5), p90, range: p90 - p10 }] as const;
        }
        const iqr = at(vals.length * 0.75) - at(vals.length / 4);
        return [key, { iqr, median: at(vals.length / 2) }] as const;
      })
    );
    statDistributionCache.set(role, statDist);
  }

  let filterDist = filterDistributionCache?.get(role) ?? null;
  if (filterDistributionCache && !filterDist) {
    filterDist = Object.fromEntries(
      Object.keys(POSITION_FILTERS[role] ?? {}).map((key) => {
        const values = valuesOf(key);
        return [key, { max: values.at(-1) ?? 0, min: values[0] ?? 0, values }] as const;
      })
    );
    filterDistributionCache.set(role, filterDist);
  }

  return { filterDist, statDist };
}
