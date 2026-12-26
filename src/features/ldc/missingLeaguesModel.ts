/* eslint-disable fp/no-let, fp/no-mutation, fp/no-mutating-methods, sonarjs/cognitive-complexity, sonarjs/max-lines-per-function, unicorn/no-array-sort */

import { findPlayerLeague, indexLeagues } from '@/computing/ldcLeagueLookup';
import { createLeagueIdentityKey } from '@/computing/ldcMappings';
import { COUNTRY_CODE_MAP } from '@/config/constants';
import { translateCount } from '@/utils/translateCount';

import type { LeagueMappings } from '@/config/ldcConfig';

export interface LdcLeagueMatch {
  name: string;
  nation?: string;
  rank: number;
  stars: null | number;
}

export interface MissingLeagueCandidate {
  countryCode: string;
  matchScore: null | number;
  matchType: string;
  name: string;
  nation: string;
  normalized: string;
  suggestedMatch: LdcLeagueMatch | null;
  suggestedRank: number;
  suggestedStars: null | number;
}

export interface MissingLeagueSubGroup {
  country: string;
  displayName: string;
  key: string;
  leagues: MissingLeagueCandidate[];
  normalizedName: null | string;
}

export interface MissingLeagueCountryGroup {
  country: string;
  displayName: string;
  key: string;
  leagues: MissingLeagueCandidate[];
  subGroups: MissingLeagueSubGroup[];
}

/** What changed in a recheck. The sentence is made at render, so it follows the language. */
export interface MissingLeagueRecheckSummary {
  added: readonly string[];
  after: number;
  before: number;
  removed: readonly string[];
  tone: 'neutral' | 'positive' | 'warning';
}

export interface DetectMissingLeagueDependencies {
  autoMapLeague: (originalName: string) => null | string;
  fuzzyMatchLeague: (
    originalName: string,
    normalizedName: string,
    country: string,
    leagues: LdcLeagueMatch[]
  ) => null | { league: LdcLeagueMatch; score: number };
  improvedLeagueMatching: (
    originalName: string,
    candidateName: string
  ) => { confidence: number; match: boolean; type: string };
  isFreeAgent: (division: string) => boolean;
  mapCountryCode: (countryCode: string) => string;
  normalizeLeagueNameForGrouping: (value: string) => string;
}

export interface DetectMissingLeaguePlayer {
  'Based In'?: string;
  Division?: string;
  Nation?: string;
}

function sortDisplayNames(a: string, b: string) {
  const aIsOther = a === 'Inne';
  const bIsOther = b === 'Inne';

  if (aIsOther && !bIsOther) {
    return 1;
  }

  if (!aIsOther && bIsOther) {
    return -1;
  }

  return a.localeCompare(b);
}

/** Stars for a league added without a suggestion: those of the last listed league. */
export function getDefaultBasketStars(leagues: readonly { stars: null | number }[]): number {
  const stars = leagues.at(-1)?.stars;
  return typeof stars === 'number' && stars >= 0.5 ? stars : 0.5;
}

export function buildMissingLeagueCandidates(
  players: readonly DetectMissingLeaguePlayer[],
  ldcLeagues: LdcLeagueMatch[],
  leagueMappings: LeagueMappings,
  deps: DetectMissingLeagueDependencies,
  preferStarsSuggestion: boolean
): MissingLeagueCandidate[] {
  if (players.length === 0) {
    return [];
  }

  const leagueIndex = indexLeagues(ldcLeagues);

  const playerLeagues = new Map<
    string,
    { country: string; countryCode: string; normalized: string; original: string }
  >();

  // Many players share a league: match each name and country once.
  players.forEach((player) => {
    const division = player.Division;
    if (typeof division !== 'string' || deps.isFreeAgent(division)) {
      return;
    }

    const originalName = division.trim();
    if (!originalName) {
      return;
    }

    const normalizedName = deps.normalizeLeagueNameForGrouping(originalName);
    // Based In is the league's country; Nation is the player's nationality.
    // Scoring (getLDCForLeague) only ever reads Based In, so diagnostics must
    // not fall back to Nation or a foreign player would be diagnosed against
    // their home country instead of the country they actually play in.
    const countryCode = String(player['Based In'] || '');
    const country = deps.mapCountryCode(countryCode);
    const playerLeagueKey = createLeagueIdentityKey(originalName, country);
    if (!playerLeagues.has(playerLeagueKey)) {
      playerLeagues.set(playerLeagueKey, {
        country,
        countryCode,
        normalized: normalizedName,
        original: originalName
      });
    }
  });

  const normalizedNameCounts = new Map<string, number>();
  ldcLeagues.forEach((league) => {
    const normalized = deps.normalizeLeagueNameForGrouping(league.name);
    normalizedNameCounts.set(normalized, (normalizedNameCounts.get(normalized) ?? 0) + 1);
  });

  const missing: MissingLeagueCandidate[] = [];

  for (const leagueInfo of playerLeagues.values()) {
    const { original: originalName } = leagueInfo;
    // A league that scoring finds is not missing.
    if (findPlayerLeague(leagueIndex, leagueMappings, originalName, leagueInfo.country)) {
      continue;
    }
    // Contract: league identity is name+nation. When the source country is
    // known, suggestions may only come from leagues of that country.
    // Without a source country, only globally-unique names are unambiguous;
    // same-named leagues in several countries need an explicit user decision.
    const candidateLeagues =
      leagueInfo.country.length > 0
        ? ldcLeagues.filter((league) => league.nation === leagueInfo.country)
        : ldcLeagues.filter(
            (league) =>
              normalizedNameCounts.get(deps.normalizeLeagueNameForGrouping(league.name)) === 1
          );
    const candidateNames = new Set(candidateLeagues.map((league) => league.name));
    const groups = Map.groupBy(candidateLeagues, (league) =>
      deps.normalizeLeagueNameForGrouping(league.name)
    );
    // A grouped name that stands for several leagues cannot pick one of them.
    const candidateNormalizedNames = new Map(
      [...groups].flatMap(([normalized, [league, ...others]]) =>
        league && others.length === 0 ? [[normalized, league] as const] : []
      )
    );
    const ownGroup = groups.get(leagueInfo.normalized) ?? [];
    const similarCandidates =
      ownGroup.length > 1
        ? candidateLeagues.filter((league) => !ownGroup.includes(league))
        : candidateLeagues;
    let bestMatch: LdcLeagueMatch | null = null;
    let bestMatchType = 'none';
    let bestMatchScore = 0;

    if (leagueInfo.normalized === 'Divisões Regionais') {
      const divisoesExact = candidateLeagues.find((league) => league.name === 'Divisões Regionais');
      if (divisoesExact) {
        bestMatch = divisoesExact;
        bestMatchType = 'normalized';
        bestMatchScore = 1;
      } else if (candidateNormalizedNames.has('Divisões Regionais')) {
        bestMatch = candidateNormalizedNames.get('Divisões Regionais') ?? null;
        bestMatchType = 'normalized';
        bestMatchScore = 1;
      }
    }

    if (!bestMatch && candidateNormalizedNames.has(leagueInfo.normalized)) {
      bestMatch = candidateNormalizedNames.get(leagueInfo.normalized) ?? null;
      bestMatchType = 'normalized';
      bestMatchScore = 1;
    }

    if (!bestMatch) {
      const autoMappedName = deps.autoMapLeague(originalName);
      if (autoMappedName) {
        if (autoMappedName === 'Divisões Regionais') {
          const divisoesExact = candidateLeagues.find(
            (league) => league.name === 'Divisões Regionais'
          );
          if (divisoesExact) {
            bestMatch = divisoesExact;
            bestMatchType = 'auto-mapped';
            bestMatchScore = 0.95;
          } else if (candidateNormalizedNames.has('Divisões Regionais')) {
            bestMatch = candidateNormalizedNames.get('Divisões Regionais') ?? null;
            bestMatchType = 'auto-mapped';
            bestMatchScore = 0.95;
          }
        } else if (candidateNames.has(autoMappedName)) {
          bestMatch = candidateLeagues.find((league) => league.name === autoMappedName) ?? null;
          bestMatchType = 'auto-mapped';
          bestMatchScore = 0.9;
        } else {
          const autoMappedNormalized = deps.normalizeLeagueNameForGrouping(autoMappedName);
          if (candidateNormalizedNames.has(autoMappedNormalized)) {
            bestMatch = candidateNormalizedNames.get(autoMappedNormalized) ?? null;
            bestMatchType = 'auto-mapped';
            bestMatchScore = 0.9;
          }
        }
      }
    }

    if (!bestMatch) {
      for (const ldcLeague of similarCandidates) {
        if (
          leagueInfo.normalized === 'Divisões Regionais' &&
          ldcLeague.name.includes('AF Porto') &&
          ldcLeague.name !== 'Divisões Regionais'
        ) {
          continue;
        }

        const matchResult = deps.improvedLeagueMatching(originalName, ldcLeague.name);
        if (matchResult.match && matchResult.confidence > bestMatchScore) {
          bestMatch = ldcLeague;
          bestMatchType = matchResult.type;
          bestMatchScore = matchResult.confidence;
        }
      }
    }

    if (!bestMatch) {
      const leaguesForFuzzy =
        leagueInfo.normalized === 'Divisões Regionais'
          ? similarCandidates.filter(
              (league) =>
                !(league.name.includes('AF Porto') && league.name !== 'Divisões Regionais')
            )
          : similarCandidates;
      const fuzzyMatch = deps.fuzzyMatchLeague(
        originalName,
        leagueInfo.normalized,
        leagueInfo.country,
        leaguesForFuzzy
      );
      // fuzzyMatchLeague returns a distance (lower is better, accepted < 0.3);
      // expose it as a similarity-style confidence for display.
      if (fuzzyMatch && fuzzyMatch.score < 0.3) {
        bestMatch = fuzzyMatch.league;
        bestMatchType = 'fuzzy';
        bestMatchScore = 1 - fuzzyMatch.score;
      }
    }

    let suggestedStars: null | number = null;
    let suggestedRank = ldcLeagues.length + 1;

    if (bestMatch) {
      suggestedStars = bestMatch.stars;
      suggestedRank = bestMatch.rank;
    } else if (leagueInfo.country && candidateLeagues.length > 0 && preferStarsSuggestion) {
      const avgStars =
        candidateLeagues.reduce((sum, league) => sum + (league.stars || 0), 0) /
        candidateLeagues.length;
      suggestedStars = Math.round(avgStars * 2) / 2;
    } else if (leagueInfo.country && candidateLeagues.length > 0) {
      const avgRank =
        candidateLeagues.reduce((sum, league) => sum + league.rank, 0) / candidateLeagues.length;
      suggestedRank = Math.round(avgRank);
    }

    missing.push({
      countryCode: leagueInfo.countryCode,
      matchScore: bestMatchScore < 1 ? bestMatchScore : null,
      matchType: bestMatchType,
      name: originalName,
      nation: leagueInfo.country,
      normalized: leagueInfo.normalized,
      suggestedMatch: bestMatch,
      suggestedRank,
      suggestedStars
    });
  }

  return missing;
}

export function groupMissingLeagueCandidates(
  missingLeagues: MissingLeagueCandidate[],
  normalizeLeagueNameForGrouping: (value: string) => string
): MissingLeagueCountryGroup[] {
  const countryGroups = new Map<string, MissingLeagueCandidate[]>();
  const otherCountryLeagues: MissingLeagueCandidate[] = [];

  missingLeagues.forEach((league) => {
    const isKnownCountry = Boolean(league.countryCode && COUNTRY_CODE_MAP[league.countryCode]);
    if (isKnownCountry) {
      const country = league.nation || 'Nieznany kraj';
      const countryLeagues = countryGroups.get(country) ?? [];
      countryLeagues.push(league);
      countryGroups.set(country, countryLeagues);
      return;
    }

    otherCountryLeagues.push(league);
  });

  const result: MissingLeagueCountryGroup[] = [];

  countryGroups.forEach((countryLeagues, country) => {
    const normalizedGroups = new Map<string, MissingLeagueCandidate[]>();
    const otherLeagues: MissingLeagueCandidate[] = [];

    countryLeagues.forEach((league) => {
      const normalized = normalizeLeagueNameForGrouping(league.name);
      const leagueList = normalizedGroups.get(normalized) ?? [];
      leagueList.push(league);
      normalizedGroups.set(normalized, leagueList);
    });

    const countryGroupItems: MissingLeagueSubGroup[] = [];
    normalizedGroups.forEach((leagueList, normalized) => {
      if (leagueList.length > 1) {
        countryGroupItems.push({
          country,
          displayName: normalized || leagueList[0].name,
          key: `${normalized}|${country}`,
          leagues: leagueList,
          normalizedName: normalized
        });
        return;
      }

      otherLeagues.push(...leagueList);
    });

    if (otherLeagues.length > 0) {
      countryGroupItems.push({
        country,
        displayName: 'Inne',
        key: `other|${country}`,
        leagues: otherLeagues,
        normalizedName: null
      });
    }

    countryGroupItems.sort((a, b) => {
      const nameComparison = sortDisplayNames(a.displayName, b.displayName);
      if (nameComparison !== 0) {
        return nameComparison;
      }

      return (a.leagues[0]?.name || '').localeCompare(b.leagues[0]?.name || '');
    });

    result.push({
      country,
      displayName: country,
      key: `country-${country}`,
      leagues: countryLeagues,
      subGroups: countryGroupItems
    });
  });

  if (otherCountryLeagues.length > 0) {
    const normalizedGroups = new Map<string, MissingLeagueCandidate[]>();
    const otherLeagues: MissingLeagueCandidate[] = [];

    otherCountryLeagues.forEach((league) => {
      const normalized = normalizeLeagueNameForGrouping(league.name);
      const leagueList = normalizedGroups.get(normalized) ?? [];
      leagueList.push(league);
      normalizedGroups.set(normalized, leagueList);
    });

    const countryGroupItems: MissingLeagueSubGroup[] = [];
    normalizedGroups.forEach((leagueList, normalized) => {
      if (leagueList.length > 1) {
        countryGroupItems.push({
          country: 'Inne',
          displayName: normalized || leagueList[0].name,
          key: `${normalized}|Inne`,
          leagues: leagueList,
          normalizedName: normalized
        });
        return;
      }

      otherLeagues.push(...leagueList);
    });

    if (otherLeagues.length > 0) {
      countryGroupItems.push({
        country: 'Inne',
        displayName: 'Inne',
        key: 'other|Inne',
        leagues: otherLeagues,
        normalizedName: null
      });
    }

    countryGroupItems.sort((a, b) => {
      const nameComparison = sortDisplayNames(a.displayName, b.displayName);
      if (nameComparison !== 0) {
        return nameComparison;
      }

      return (a.leagues[0]?.name || '').localeCompare(b.leagues[0]?.name || '');
    });

    result.push({
      country: 'Inne',
      displayName: 'Inne',
      key: 'country-Inne',
      leagues: otherCountryLeagues,
      subGroups: countryGroupItems
    });
  }

  return result.sort((a, b) => sortDisplayNames(a.country, b.country));
}

/** The first three names, with dots when there are more. */
function listNames(names: readonly string[]) {
  return `${names.slice(0, 3).join(', ')}${names.length > 3 ? '...' : ''}`;
}

function getRecheckTone(before: number, after: number): MissingLeagueRecheckSummary['tone'] {
  if (after < before) return 'positive';
  return after > before ? 'warning' : 'neutral';
}

export function buildMissingLeagueRecheckSummary(
  previousMissing: MissingLeagueCandidate[],
  nextMissing: MissingLeagueCandidate[]
): MissingLeagueRecheckSummary {
  const previousNames = new Set(previousMissing.map((league) => league.name));
  const nextNames = new Set(nextMissing.map((league) => league.name));
  return {
    added: [...nextNames].filter((name) => !previousNames.has(name)),
    after: nextMissing.length,
    before: previousMissing.length,
    removed: [...previousNames].filter((name) => !nextNames.has(name)),
    tone: getRecheckTone(previousMissing.length, nextMissing.length)
  };
}

export function describeMissingLeagueRecheck(
  t: (key: string, category?: 'ui', params?: Record<string, number | string>) => string,
  { added, after, before, removed }: MissingLeagueRecheckSummary
): string {
  const isSameList = added.length === 0 && removed.length === 0;
  if (before === after && isSameList) {
    return translateCount(t, 'ldc_recheck_unchanged', after);
  }

  if (after === 0) {
    return t('ldc_recheck_all_added', 'ui', { before });
  }

  if (after < before) {
    const details =
      removed.length > 0 ? t('ldc_recheck_removed', 'ui', { names: listNames(removed) }) : '';
    return t('ldc_recheck_fewer', 'ui', { after, before, details });
  }

  if (after > before) {
    const details =
      added.length > 0 ? t('ldc_recheck_added', 'ui', { names: listNames(added) }) : '';
    return t('ldc_recheck_more', 'ui', { after, before, details });
  }

  const details = isSameList
    ? ''
    : t('ldc_recheck_counts', 'ui', { added: added.length, removed: removed.length });
  return t('ldc_recheck_changed', 'ui', { count: after, details });
}
