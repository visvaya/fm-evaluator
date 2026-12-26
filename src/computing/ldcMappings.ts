/* eslint-disable fp/no-mutation */

import { errorText } from '@/utils/errorText';
import { isRecord } from '@/utils/isRecord';

import {
  type LdcLeagueReference,
  type LdcMappingTarget,
  type LeagueData,
  type LeagueMappings,
  type LegacyLeagueMappings,
  ldcMappingState,
  ldcSettings
} from '../config/ldcConfig';
import {
  loadMappings as loadLdcStoredMappings,
  saveMappings as saveLdcStoredMappings
} from '../ldcStorage';

import { normalizeLeagueNameForGrouping } from './ldcNameNormalization';
import { canonicalizeNation } from './ldcNations';

const LEAGUE_IDENTITY_SEPARATOR = '\u001F';

// Nations are canonicalized (FM codes and English names resolve to the
// Polish exonyms used by the league list) so identity keys and nation
// comparisons stay symmetric between player data and imported league lists.
function normalizeNation(nation: string) {
  return canonicalizeNation(nation).trim().toLocaleLowerCase();
}

export function createLeagueIdentityKey(source: LdcLeagueReference | string, nation = ''): string {
  const reference = typeof source === 'string' ? { name: source, nation } : source;
  const name = reference.name.trim();
  const sourceNation = canonicalizeNation(reference.nation).trim();
  return sourceNation.length > 0 ? `${name}${LEAGUE_IDENTITY_SEPARATOR}${sourceNation}` : name;
}

export function parseLeagueIdentityKey(key: string): LdcLeagueReference {
  const separatorIndex = key.lastIndexOf(LEAGUE_IDENTITY_SEPARATOR);
  if (separatorIndex === -1) {
    return { name: key, nation: '' };
  }

  return {
    name: key.slice(0, separatorIndex),
    nation: key.slice(separatorIndex + LEAGUE_IDENTITY_SEPARATOR.length)
  };
}

function canUseLdcStorageModule() {
  return typeof indexedDB !== 'undefined';
}

export function findLeagueByName(
  leagueName: string,
  leagues: readonly LeagueData[] = ldcSettings.leagues
): LeagueData | null {
  return createLeagueLookup(leagues).byName(leagueName);
}

export function findLeagueByNameAndNation(
  leagueName: string,
  nation: string,
  leagues: readonly LeagueData[] = ldcSettings.leagues
): LeagueData | null {
  return createLeagueLookup(leagues).byNameAndNation(leagueName, nation);
}

/**
 * Lookups over one league list: a unique exact name match first, then a unique match by normalized
 * name, both with and without a nation. Build it once for a batch of lookups; the normalized index is built on first need.
 */
function createLeagueLookup(leagues: readonly LeagueData[]) {
  const byExactName = Map.groupBy(leagues, (league) => league.name);
  const memo: { byNormalizedName?: Map<string, LeagueData[]> } = {};
  const normalizedGroup = (leagueName: string): LeagueData[] => {
    memo.byNormalizedName ??= Map.groupBy(leagues, (league) =>
      normalizeLeagueNameForGrouping(league.name)
    );
    return memo.byNormalizedName.get(normalizeLeagueNameForGrouping(leagueName)) ?? [];
  };

  return {
    byName: (leagueName: string): LeagueData | null =>
      unique(byExactName.get(leagueName) ?? []) ?? unique(normalizedGroup(leagueName)),
    byNameAndNation: (leagueName: string, nation: string): LeagueData | null => {
      const normalizedNation = normalizeNation(nation);
      const ofNation = (matches: readonly LeagueData[]) =>
        unique(matches.filter((league) => normalizeNation(league.nation) === normalizedNation));
      return ofNation(byExactName.get(leagueName) ?? []) ?? ofNation(normalizedGroup(leagueName));
    }
  };
}

type LeagueLookup = ReturnType<typeof createLeagueLookup>;

function unique(matches: readonly LeagueData[]): LeagueData | null {
  return matches.length === 1 ? matches[0] : null;
}

function normalizeMappingTarget(
  target: LdcMappingTarget | string,
  lookup: LeagueLookup = createLeagueLookup(ldcSettings.leagues)
): LdcMappingTarget {
  if (typeof target === 'string') {
    const matchedLeague = lookup.byName(target);

    return {
      name: target,
      nation: matchedLeague?.nation ?? ''
    };
  }

  const targetNation = target.nation?.trim() ?? '';
  const matchedLeague =
    targetNation.length > 0
      ? lookup.byNameAndNation(target.name, targetNation)
      : lookup.byName(target.name);

  return {
    name: target.name,
    nation: targetNation || matchedLeague?.nation || ''
  };
}

export function normalizeLeagueMappings(
  mappings: LegacyLeagueMappings,
  leagues: readonly LeagueData[] = ldcSettings.leagues
): LeagueMappings {
  const lookup = createLeagueLookup(leagues);
  const normalizedMappings: LeagueMappings = {};

  for (const [source, target] of Object.entries(mappings)) {
    if (!source || !target) {
      continue;
    }

    normalizedMappings[source] = normalizeMappingTarget(target, lookup);
  }

  return normalizedMappings;
}

/** Stored mappings as read back; an entry that names no league is dropped, not the whole list. */
function readStoredMappings(stored: unknown): LegacyLeagueMappings {
  if (!isRecord(stored)) return {};

  return Object.fromEntries(
    Object.entries(stored).flatMap<[string, LegacyLeagueMappings[string]]>(([source, target]) => {
      if (typeof target === 'string') return [[source, target]];
      if (!isRecord(target) || typeof target.name !== 'string') return [];
      const nation = typeof target.nation === 'string' ? target.nation : '';
      return [[source, { name: target.name, nation }]];
    })
  );
}

export function addLeagueMapping(
  source: LdcLeagueReference | string,
  target: LdcMappingTarget | string,
  nation?: string
): void {
  const mappings = loadLeagueMappings();
  saveLeagueMappings({
    ...mappings,
    [createLeagueIdentityKey(source)]:
      typeof target === 'string'
        ? normalizeMappingTarget({ name: target, nation: nation ?? '' })
        : normalizeMappingTarget(target)
  });
}

export async function ensureLdcMappingsLoadedAsync(): Promise<void> {
  if (ldcMappingState.initPromise !== null) return ldcMappingState.initPromise;
  if (!canUseLdcStorageModule()) return;
  ldcMappingState.initPromise = (async () => {
    try {
      const mappings: unknown = await loadLdcStoredMappings();
      if (mappings) {
        ldcMappingState.cache = normalizeLeagueMappings(readStoredMappings(mappings));
      }
    } catch (error: any) {
      console.warn('LDC mappings load (ldcStorage) error:', error);
      if ((window as any).addAudit) {
        (window as any).addAudit('ldc_mappings_load_error', { error: String(error) }, 'warn');
      }
    }
  })();
  return ldcMappingState.initPromise;
}

// A mappings object is replaced on change, never edited, so its indexes stay valid.
interface StoredMapping {
  key: string;
  target: LdcMappingTarget;
}

const canonicalIndexes = new WeakMap<LeagueMappings, Map<string, StoredMapping>>();
const groupedSourceIndexes = new WeakMap<LeagueMappings, Map<string, [string, StoredMapping][]>>();

/** A stored key with its country resolved to the name: older entries may hold a country code. */
export function canonicalizeLeagueKey(key: string): string {
  return createLeagueIdentityKey(parseLeagueIdentityKey(key));
}

/** Mappings by canonical key. An entry stored under the name wins over one stored under a code. */
function indexByCanonicalKey(mappings: LeagueMappings) {
  const cached = canonicalIndexes.get(mappings);
  if (cached) return cached;

  const entries = Object.entries(mappings).map(
    ([key, target]) => [canonicalizeLeagueKey(key), { key, target }] as const
  );
  const index = new Map(
    entries.toSorted(
      ([left, { key: leftKey }], [right, { key: rightKey }]) =>
        Number(left === leftKey) - Number(right === rightKey)
    )
  );
  canonicalIndexes.set(mappings, index);
  return index;
}

/**
 * The entries that take effect, under their stored keys: one for each league, so an entry that
 * another spelling of its key replaces is left out.
 */
export function getEffectiveMappings(mappings: LeagueMappings): LeagueMappings {
  return Object.fromEntries(
    [...indexByCanonicalKey(mappings).values()].map(({ key, target }) => [key, target])
  );
}

/** The mapping stored for exactly this league name and country. */
export function getOwnMappingTarget(
  mappings: LeagueMappings,
  leagueName: string,
  nation = ''
): LdcMappingTarget | null {
  return (
    indexByCanonicalKey(mappings).get(createLeagueIdentityKey(leagueName, nation))?.target ?? null
  );
}

export function getMappingTarget(
  mappings: LeagueMappings,
  sourceLeagueName: string,
  sourceNation = ''
): LdcMappingTarget | null {
  const direct =
    getOwnMappingTarget(mappings, sourceLeagueName, sourceNation) ??
    getOwnMappingTarget(mappings, normalizeLeagueNameForGrouping(sourceLeagueName), sourceNation);
  if (direct) return direct;

  const matches = indexByGroupedSource(mappings).get(
    groupedSourceKey(sourceLeagueName, sourceNation)
  );

  return matches?.length === 1 ? (matches[0]?.[1].target ?? null) : null;
}

function groupedSourceKey(name: string, nation: string): string {
  return `${normalizeLeagueNameForGrouping(name)}${LEAGUE_IDENTITY_SEPARATOR}${normalizeNation(nation)}`;
}

function indexByGroupedSource(mappings: LeagueMappings) {
  const index =
    groupedSourceIndexes.get(mappings) ??
    Map.groupBy([...indexByCanonicalKey(mappings)], ([key]) => {
      const source = parseLeagueIdentityKey(key);
      return groupedSourceKey(source.name, source.nation);
    });
  groupedSourceIndexes.set(mappings, index);
  return index;
}

export function getMappingTargetName(target: LdcMappingTarget | null | undefined): string {
  return target?.name ?? '';
}

export function getMappingTargetNation(target: LdcMappingTarget | null | undefined): string {
  return target?.nation ?? '';
}

export function resolveMappingTargetLeague(
  target: LdcMappingTarget | null | undefined,
  leagues: readonly LeagueData[] = ldcSettings.leagues
): LeagueData | null {
  if (!target) {
    return null;
  }

  if (target.nation.trim().length > 0) {
    return findLeagueByNameAndNation(target.name, target.nation, leagues);
  }

  return findLeagueByName(target.name, leagues);
}

export function loadLeagueMappings(): LeagueMappings {
  if (ldcMappingState.cache) return ldcMappingState.cache;
  try {
    const raw = localStorage.getItem('fm24-evaluator-ldc-mappings-v1');
    ldcMappingState.cache = raw ? normalizeLeagueMappings(readStoredMappings(JSON.parse(raw))) : {};
  } catch (error) {
    console.warn('LDC mappings load error:', error);
    if ((window as any).addAudit) {
      (window as any).addAudit('ldc_mappings_load_error', { error: String(error) }, 'warn');
    }
    ldcMappingState.cache = {};
  }
  return ldcMappingState.cache || {};
}

const mappingsTransaction: { active: boolean; backup: LeagueMappings | null } = {
  active: false,
  backup: null
};

export function beginMappingsTransaction(): void {
  if (mappingsTransaction.active) return;
  mappingsTransaction.active = true;
  mappingsTransaction.backup = structuredClone(loadLeagueMappings());
}

export function commitMappingsTransaction(): void {
  if (!mappingsTransaction.active) return;
  mappingsTransaction.active = false;
  mappingsTransaction.backup = null;
  persistLeagueMappings(loadLeagueMappings());
}

export function rollbackMappingsTransaction(): void {
  if (!mappingsTransaction.active) return;
  mappingsTransaction.active = false;
  ldcMappingState.cache = mappingsTransaction.backup;
  mappingsTransaction.backup = null;
}

// The storage module is the one writer: IndexedDB where there is one, and localStorage.
function persistLeagueMappings(normalizedMappings: LeagueMappings): void {
  saveLdcStoredMappings(normalizedMappings).catch((error: unknown) => {
    console.warn('LDC mappings save (ldcStorage) error:', error);
    if ((window as any).addAudit) {
      (window as any).addAudit('ldc_mappings_save_error', { error: errorText(error) }, 'warn');
    }
  });
}

export function saveLeagueMappings(mappings: LegacyLeagueMappings): void {
  const normalizedMappings = normalizeLeagueMappings(mappings);
  ldcMappingState.cache = normalizedMappings;
  // During an edit-session transaction only the in-memory cache is updated;
  // storage is written once on commit (draft-session contract).
  if (mappingsTransaction.active) return;
  persistLeagueMappings(normalizedMappings);
}
