import {
  type ClubLeague,
  type LdcPlayerRow,
  type LeagueMappings,
  ldcCache,
  ldcSettings
} from '../config/ldcConfig';
import { getPlayerRuntimeRows } from '../lib/playerRuntimeCache';

import {
  createLeagueIdentityKey,
  getMappingTarget,
  getMappingTargetName,
  getMappingTargetNation,
  getOwnMappingTarget,
  loadLeagueMappings
} from './ldcMappings';
import { canonicalizeNation } from './ldcNations';
import { autoMapLeague, isFreeAgent, normalizeLeagueNameForGrouping } from './ldcUtils';

export function getLDCForLeague(
  leagueName: string,
  _clubName: null | string = null,
  playerCountry: null | string = null
): number {
  if (!ldcSettings.enabled || !leagueName) return 1;
  return getLDCForLeagueRaw(leagueName, canonicalizeNation(playerCountry));
}

export function getLDCForLeagueRaw(leagueName: string, leagueNation = ''): number {
  if (!ldcSettings.enabled || !leagueName) return 1;

  return findPlayerLeague(ldcCache, loadLeagueMappings(), leagueName, leagueNation) ?? 1;
}

/**
 * The keys a player's league can be found under. Exact names win; a grouped name is a key only when
 * it stands for a single league.
 */
export function indexLeagues<T extends { name: string; nation?: string }>(
  leagues: readonly T[]
): Map<string, T> {
  const keyOf = (name: string, league: T) => createLeagueIdentityKey(name, league.nation ?? '');
  const exactKeys = new Set(leagues.map((league) => keyOf(league.name, league)));
  const byGroupedKey = Map.groupBy(leagues, (league) =>
    keyOf(normalizeLeagueNameForGrouping(league.name), league)
  );
  const byGroupedName = Map.groupBy(leagues, (league) =>
    normalizeLeagueNameForGrouping(league.name)
  );
  const index = new Map<string, T>();

  const setUnlessExact = (key: string, league: T) => {
    if (!exactKeys.has(key)) index.set(key, league);
  };
  // Without a country a name is enough only when no other league groups under it.
  byGroupedName.forEach(([league, ...others], groupedName) => {
    if (league && others.length === 0) {
      setUnlessExact(league.name, league);
      setUnlessExact(groupedName, league);
    }
  });
  byGroupedKey.forEach(([league, ...others], key) => {
    if (league && others.length === 0) setUnlessExact(key, league);
  });
  leagues.forEach((league) => index.set(keyOf(league.name, league), league));

  return index;
}

/**
 * The one rule that ties a player's league to a listed one, for scoring and for diagnostics.
 * `index` is keyed as `indexLeagues` keys it; `leagueNation` is already canonical.
 */
export function findPlayerLeague<T>(
  index: ReadonlyMap<string, T>,
  mappings: LeagueMappings,
  leagueName: string,
  leagueNation: string
): T | undefined {
  const mappedTarget = getMappingTarget(mappings, leagueName, leagueNation);
  const listed = index.get(createLeagueIdentityKey(leagueName, leagueNation));
  // A mapping borrowed from another name of the group never moves a league that is listed itself.
  if (
    mappedTarget &&
    !getOwnMappingTarget(mappings, leagueName, leagueNation) &&
    listed !== undefined
  )
    return listed;

  const searchName = mappedTarget
    ? getMappingTargetName(mappedTarget) || leagueName
    : autoMapLeague(leagueName) || leagueName;
  const searchNames = [searchName, normalizeLeagueNameForGrouping(searchName)];
  const targetNation = getMappingTargetNation(mappedTarget) || leagueNation;

  // Without a mapping the league's own name comes before the name of its group.
  const match = (mappedTarget ? searchNames : [leagueName, ...searchNames])
    .map((name) => index.get(createLeagueIdentityKey(name, targetNation)))
    .find((found) => found !== undefined);
  // A listed league whose mapping points nowhere counts as itself.
  return match ?? listed;
}

export function findClubLeagues(clubName: string, countryCode: null | string = null): ClubLeague[] {
  const playerRows: readonly LdcPlayerRow[] = getPlayerRuntimeRows();
  if (!clubName || playerRows.length === 0) return [];

  const clubLeagues = new Map<string, ClubLeague>();
  playerRows.forEach((player) => {
    if (player.Club === clubName && player.Division) {
      const division = player.Division.trim();
      if (!isFreeAgent(division)) {
        const playerCountry = player['Based In'] || '';

        if (countryCode && playerCountry !== countryCode) return;

        const key = `${division}|${playerCountry}`;

        if (!clubLeagues.has(key)) {
          clubLeagues.set(key, {
            country: playerCountry,
            league: division,
            multiplier: getLDCForLeagueRaw(division, canonicalizeNation(playerCountry))
          });
        }
      }
    }
  });

  return [...clubLeagues.values()];
}

export function identifyReserveTeamLeague(_clubName: string, leagues: ClubLeague[]): null | string {
  if (leagues.length < 2) return null;

  const sorted = [...leagues].toSorted((a, b) => a.multiplier - b.multiplier);

  if (sorted.length >= 2 && sorted[1].multiplier > sorted[0].multiplier * 1.2) {
    return sorted[0].league;
  }

  return null;
}

/**
 * LDC reserve-team detection, not wired yet. Unused today; kept until the React/TS migration decides its fate.
 * @public
 */
export function detectReserveTeam(
  leagueName: string,
  clubName: string,
  playerCountry: null | string = null
): null | { isReserve: boolean; mainLeague: null | string } {
  if (!ldcSettings.enabled || !clubName) return null;

  const clubLeagues = findClubLeagues(clubName, playerCountry);
  if (clubLeagues.length < 2) return null;

  const sameCountryLeagues = playerCountry
    ? clubLeagues.filter((league) => league.country === playerCountry)
    : clubLeagues;

  if (sameCountryLeagues.length < 2) return null;

  const reserveLeague = identifyReserveTeamLeague(clubName, sameCountryLeagues);
  if (reserveLeague === leagueName) {
    return {
      isReserve: true,
      mainLeague:
        sameCountryLeagues.find(
          (league) =>
            league.league !== leagueName && league.multiplier > getLDCForLeagueRaw(leagueName)
        )?.league || null
    };
  }

  return null;
}

export function getPlayerLeagueMultiplier(player: LdcPlayerRow | null | undefined): number {
  if (!player || !ldcSettings.enabled) return 1;
  const league = player.Division;
  if (!league || isFreeAgent(league)) return 1;
  const clubName = player.Club ?? null;
  const playerCountry = player['Based In'] || null;
  return getLDCForLeague(league, clubName, playerCountry);
}
