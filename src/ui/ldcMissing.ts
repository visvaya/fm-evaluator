// Phase 5D: Missing leagues detection and compatibility dialogs
// Extracted from main.js L191-382, L8791-9065, L9122-9524, L9925-10221, L10896-11039

import { addLeagueMapping } from '../computing/ldcMappings';
import { normalizeLeagueNameForGrouping } from '../computing/ldcUtils';
import { ldcSettings } from '../config/ldcConfig';
// eslint-disable-next-line unicorn/prefer-export-from -- Kept as a compatibility export and used locally below.
import { detectMissingLeagues } from '../features/ldc/detectMissingLeagues';
import { normalizeLdcStars } from '../features/ldc/ldcValidation';
import {
  groupMissingLeagueCandidates,
  type MissingLeagueCandidate,
  type MissingLeagueCountryGroup
} from '../features/ldc/missingLeaguesModel';
import { placeAtRanks } from '../features/ldc/placeAtRanks';
import { useLdcMissingStore } from '../features/ldc/useLdcMissingStore';
import { useLdcStore } from '../features/ldc/useLdcStore';

import { calculateLDC } from './ldcModal';

declare global {
  interface Window {
    missingLeaguesGroups?: MissingLeagueCountryGroup[];
  }
}

interface NewLeague {
  name: string;
  nation: string;
  rank: number;
  stars: null | number;
}

/** Adds leagues with a mapping each, as a single undo step. */
export function addLeagues(leagues: readonly NewLeague[]): void {
  ldcSettings.leagues = placeAtRanks(
    ldcSettings.leagues,
    leagues.map(({ name, nation, rank, stars }) => ({
      inputScore: 0,
      ldcRaw: 0,
      multiplier: 1,
      name,
      nation,
      rank,
      stars: ldcSettings.model === 'basket' && stars !== null ? normalizeLdcStars(stars) : null
    }))
  );
  ldcSettings.leagues.forEach((league, index) => (league.rank = index + 1));
  calculateLDC();
  leagues.forEach(({ name, nation }) => {
    addLeagueMapping({ name, nation }, { name, nation });
  });
  void useLdcStore.getState().syncFromLegacy();
  checkMissingLeagues();
}

export function addLeagueWithValues(
  name: string,
  nation: string,
  stars: null | number,
  rank: number
): void {
  addLeagues([{ name, nation, rank, stars }]);
}

/** Maps player leagues to one LDC league, as a single undo step. */
export function mapMissingLeagues(
  leagues: readonly { name: string; nation: string }[],
  target: { name: string; nation: string }
): void {
  leagues.forEach(({ name, nation }) => {
    addLeagueMapping({ name, nation }, target);
  });
  void useLdcStore.getState().syncFromLegacy();
  checkMissingLeagues();
}

export function checkMissingLeagues(): void {
  const missingLeagues = detectMissingLeagues();
  const groups = groupMissingLeagues(missingLeagues);

  useLdcMissingStore.getState().hydrateMissingLeagues({
    groups,
    missingLeagues
  });

  window.missingLeaguesGroups = groups;
}

export { detectMissingLeagues };

export function groupMissingLeagues(
  missingLeagues: MissingLeagueCandidate[]
): MissingLeagueCountryGroup[] {
  return groupMissingLeagueCandidates(missingLeagues, normalizeLeagueNameForGrouping);
}
