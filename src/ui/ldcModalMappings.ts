import {
  canonicalizeLeagueKey,
  getEffectiveMappings,
  loadLeagueMappings,
  normalizeLeagueMappings
} from '../computing/ldcMappings';

import type { LegacyLeagueMappings, LeagueMappings } from '../config/ldcConfig';

export function mergeMappingsImpl(
  newMappings: LegacyLeagueMappings,
  overwrite = false
): { added: number; errors: number; mappings: LeagueMappings; updated: number } {
  const existingMappings = loadLeagueMappings();
  const normalizedMappings = normalizeLeagueMappings(newMappings);
  const result: {
    added: number;
    errors: number;
    mappings: LeagueMappings;
    updated: number;
  } = {
    added: 0,
    errors: 0,
    mappings: { ...existingMappings },
    updated: 0
  };

  // Entries are matched by league, whichever spelling of the key each side holds.
  const storedKeys = new Map(
    Object.keys(getEffectiveMappings(existingMappings)).map((key) => [
      canonicalizeLeagueKey(key),
      key
    ])
  );

  Object.entries(getEffectiveMappings(normalizedMappings)).forEach(([source, target]) => {
    const storedKey = storedKeys.get(canonicalizeLeagueKey(source));
    const existing = storedKey === undefined ? undefined : existingMappings[storedKey];

    if (storedKey === undefined || existing === undefined) {
      result.mappings[source] = target;
      result.added += 1;
      return;
    }

    const hasConflict = existing.name !== target.name || existing.nation !== target.nation;
    if (hasConflict && overwrite) {
      // Written where the stored entry is, so that the new target takes effect.
      result.mappings[storedKey] = target;
      result.updated += 1;
    }
  });

  return result;
}

export function validateMappingsJSONImpl(data: any): boolean {
  if (!data || typeof data !== 'object') return false;
  if (!data.mappings || typeof data.mappings !== 'object') return false;

  for (const [key, value] of Object.entries(data.mappings)) {
    if (typeof key !== 'string') {
      return false;
    }

    if (typeof value === 'string' && value.trim() !== '') {
      continue;
    }

    if (
      typeof value !== 'object' ||
      value === null ||
      !('name' in value) ||
      typeof value.name !== 'string' ||
      value.name.trim() === '' ||
      !('nation' in value) ||
      typeof value.nation !== 'string'
    ) {
      return false;
    }
  }

  return true;
}
