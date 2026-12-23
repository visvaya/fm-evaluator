import { findPlayerLeague, indexLeagues } from '@/computing/ldcLeagueLookup';
import { loadLeagueMappings } from '@/computing/ldcMappings';
import { canonicalizeNation } from '@/computing/ldcNations';
import { getPlayerRuntimeRows } from '@/lib/playerRuntimeCache';

import type { LdcPlayerRow } from '@/config/ldcConfig';

export type FilterMode = 'and' | 'or';

export const STANDARD_POSITION_ORDER = [
  'GK',
  'D (L)',
  'D (C)',
  'D (R)',
  'WB (L)',
  'WB (R)',
  'DM',
  'M (L)',
  'M (C)',
  'M (R)',
  'AM (L)',
  'AM (C)',
  'AM (R)',
  'ST (C)',
  'Inna/nieznana'
];

export function buildSearchFilterValue(value: string): null | string {
  const normalizedValue = value.trim().toLowerCase();
  return normalizedValue.length > 0 ? normalizedValue : null;
}

export function buildRangeFilterValue(
  min: string,
  max: string
): null | { max?: number; min?: number } {
  if (!min && !max) {
    return null;
  }

  const filter: { max?: number; min?: number } = {};
  if (min) {
    filter.min = Number.parseFloat(min);
  }
  if (max) {
    filter.max = Number.parseFloat(max);
  }
  return filter;
}

export function toggleFilterValue(currentValue: unknown, value: string): string[] {
  const selectedValues = Array.isArray(currentValue)
    ? currentValue.filter((item): item is string => typeof item === 'string')
    : [];
  return selectedValues.includes(value)
    ? selectedValues.filter((item) => item !== value)
    : [...selectedValues, value];
}

export function setSelectedValues(
  currentValue: unknown,
  values: string[],
  selected: boolean
): string[] {
  const currentValues = Array.isArray(currentValue)
    ? currentValue.filter((item): item is string => typeof item === 'string')
    : [];
  const selectedSet = new Set(currentValues);

  values.forEach((value) => {
    if (selected) {
      selectedSet.add(value);
    } else {
      selectedSet.delete(value);
    }
  });

  return [...selectedSet];
}

export function sortPositionsIntelligently(positions: string[]): string[] {
  const orderMap = new Map<string, number>();
  STANDARD_POSITION_ORDER.forEach((position, index) => {
    orderMap.set(position, index);
  });

  return positions.toSorted((left, right) => {
    const leftOrder = orderMap.has(left) ? orderMap.get(left) : Infinity;
    const rightOrder = orderMap.has(right) ? orderMap.get(right) : Infinity;

    if (leftOrder !== Infinity && rightOrder !== Infinity) {
      return leftOrder - rightOrder;
    }
    if (leftOrder !== Infinity) {
      return -1;
    }
    if (rightOrder !== Infinity) {
      return 1;
    }
    return left.localeCompare(right);
  });
}

/** League filter values that scoring finds in the LDC list for at least one imported player. */
export function getLdcMatchedDivisions(
  ldcSettings: null | undefined | { leagues?: { name: string; nation?: string }[] }
): Set<string> {
  const index = indexLeagues(ldcSettings?.leagues ?? []);
  const mappings = loadLeagueMappings();

  // Thousands of players share a few hundred leagues: resolve each pair once.
  const playerLeagues = new Map(
    getPlayerRuntimeRows().flatMap(({ 'Based In': basedIn, Division: division }: LdcPlayerRow) =>
      division ? [[JSON.stringify([division, basedIn]), { basedIn, division }] as const] : []
    )
  );

  return new Set(
    [...playerLeagues.values()].flatMap(({ basedIn, division }) =>
      findPlayerLeague(index, mappings, division, canonicalizeNation(basedIn ?? null))
        ? [division]
        : []
    )
  );
}
