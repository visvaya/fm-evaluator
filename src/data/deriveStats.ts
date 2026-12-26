/* eslint-disable @typescript-eslint/consistent-type-definitions, id-match, sonarjs/cognitive-complexity, sonarjs/max-lines-per-function, unicorn/prefer-ternary */
import { useSettingsStore } from '../store/useSettingsStore';

import { numberOrNull, type CleanValueFn } from './cleanValue';
import { applyAttackingDerivations } from './deriveStatsAttacking';
import { applyGoalkeepingDerivations } from './deriveStatsGoalkeeping';
import { applyPAdjDerivations } from './deriveStatsPAdj';
import { applyTailDerivations } from './deriveStatsTail';

import type { Derivation, PlayerRow, ReadStat } from './playerRow';

type DeriveStatsArgs = {
  cleanValue: CleanValueFn;
  defaultPossession: number;
  getTeamPossession: (clubName: unknown) => number | null;
  player: PlayerRow;
};
// A merged total that only some exports carry covers fewer minutes than the player's total.
// Scaled to the total, every rate derived from it divides by the right minutes.
function toFullMinutes<T>(value: T, covered: number | undefined, mins: number): number | T {
  return covered && typeof value === 'number' ? (value * mins) / covered : value;
}

/** Per row, the fields the last run filled in where the import had no value. */
const filledByDerivation = new WeakMap<PlayerRow, [string, PlayerRow[string]][]>();

function isUnfilled(value: unknown) {
  return value === undefined || value === null || value === '';
}

/** Recomputes the derived fields of a row from its imported values and the current settings. */
export function deriveProcessorStats(args: DeriveStatsArgs) {
  const { player } = args;
  for (const [key, previous] of filledByDerivation.get(player) ?? []) {
    if (previous === undefined) delete player[key];
    else player[key] = previous;
  }

  const imported: PlayerRow = { ...player };
  fillDerivedStats(args);
  filledByDerivation.set(
    player,
    Object.keys(player)
      .filter((key) => isUnfilled(imported[key]) && player[key] !== imported[key])
      .map((key) => [key, imported[key]])
  );
}

function fillDerivedStats({
  cleanValue,
  defaultPossession,
  getTeamPossession,
  player
}: DeriveStatsArgs) {
  const { statMinutes } = player;
  const mins = Number(cleanValue(player.Mins)) || 0;
  if (mins < 1) return;
  const factor90 = 90 / mins;
  const getV: ReadStat = (k) =>
    numberOrNull(cleanValue(toFullMinutes(cleanValue(player[k]), statMinutes?.[k], mins)));
  const getN = (k: string) => getV(k) ?? 0;
  // A count rebuilt from a rate is whole in the files that carry its total, not over all minutes.
  const wholeCount = (estimate: number, total: string) => {
    const covered = statMinutes?.[total];
    if (!covered) return Math.round(estimate);
    return (Math.round((estimate * covered) / mins) * mins) / covered;
  };
  const hasValue = (k: string) => player[k] !== undefined && player[k] !== null && player[k] !== '';

  // Helper function to check if raw value from file is empty ('-', null, 0)
  const isRawEmpty = (k: string) => {
    const raw = player[k];
    if (raw === null || raw === undefined || raw === '') return true;
    if (raw === '-') return true;
    const num = cleanValue(raw);
    return num === null || num === 0;
  };
  const setPer90 = (target: string, total: null | number) => {
    if (!hasValue(target) && total !== null) player[target] = (total * factor90).toFixed(2);
  };
  const setShare = (target: string, part: null | number, whole: null | number) => {
    if (hasValue(target) || part === null || whole === null || whole <= 0 || part > whole) return;
    const percentage = (part / whole) * 100;
    if (percentage >= 0 && percentage <= 100) player[target] = percentage.toFixed(2);
  };
  const derivation: Derivation = {
    factor90,
    getN,
    getV,
    hasValue,
    isRawEmpty,
    mins,
    player,
    setPer90,
    setShare,
    wholeCount
  };

  // 0. Preferred Foot Calculation
  if (!player.basic_preferred_foot) {
    const left = getN('basic_left_foot');
    const right = getN('basic_right_foot');
    if (left > 0 || right > 0) {
      let foot = left >= right ? 'Lewa' : 'Prawa';
      if (left === right && left >= 4) foot = 'Obie';
      player.basic_preferred_foot = foot;
      player['Preferred Foot'] = foot; // Fallback
    }
  }

  // 0.1 Dynamic Passing Stats
  const pasC = getV('statistic_passes_completed');
  const statPasA = getV('statistic_passes_attempted');
  if (statPasA !== null && statPasA > 0) {
    player['Pas %'] = (((pasC ?? 0) / statPasA) * 100).toFixed(1);
    player['Pas A/90'] = (statPasA * factor90).toFixed(2);
  }

  // 0.2 Dynamic Tackling Stats
  const statTckC = getV('statistic_tackles_completed');
  const statTckA = getV('statistic_tackles_attempted');
  if (statTckA !== null && statTckA > 0) {
    player['Tck %'] = (((statTckC ?? 0) / statTckA) * 100).toFixed(1);
    player['Tck A/90'] = (statTckA * factor90).toFixed(2);
  }

  // 0.3 Dynamic Possession Balance
  const pw = getV('statistic_possession_won_per_90');
  const pl = getV('statistic_possession_lost_per_90');
  if (pw !== null && pl !== null) {
    player['Poss+/-/90'] = (pw - pl).toFixed(2);
  }

  // 0.4 Dynamic Statistic Calculations (from raw integers to per-90)
  const statsMap = {
    'Asts/90': 'statistic_assists',
    'Blk/90': 'statistic_blocks',
    'Clr/90': 'statistic_clearances',
    'Con/90': 'statistic_goals_conceded',
    'Drb/90': 'statistic_dribbles',
    'FA/90': 'statistic_fouls_against',
    'Fls Made/90': 'statistic_fouls',
    'Gls/90': 'statistic_goals',
    'Int/90': 'statistic_interceptions',
    'K Ps/90': 'statistic_key_passes',
    'K Tck/90': 'statistic_key_tackles',
    'OP-KP/90': 'statistic_open_play_key_passes',
    'Pas A/90': 'statistic_passes_attempted',
    'Pas C/90': 'statistic_passes_completed',
    'Pr Passes/90': 'statistic_progressive_passes',
    'Red/90': 'statistic_red_cards',
    'Shots/90': 'statistic_shots',
    'ShT/90': 'statistic_shots_on_target',
    'Svh/90': 'statistic_saves_held',
    'Svp/90': 'statistic_saves_parried',
    'Svt/90': 'statistic_saves_tipped',
    'xA/90': 'statistic_xa',
    'Yel/90': 'statistic_yellow_cards'
  };

  for (const [key, schemaId] of Object.entries(statsMap)) {
    setPer90(key, getV(schemaId));
  }

  // 0.5 Dynamic Percentage Rates
  // Header Win %
  if (!hasValue('Hdr %')) {
    const hdrsW = getV('statistic_headers_won');
    const hdrsA = getV('statistic_headers_attempted');
    if (hdrsA !== null && hdrsA > 0 && hdrsW !== null) {
      player['Hdr %'] = ((hdrsW / hdrsA) * 100).toFixed(2);
      player['Hdrs W/90'] = (hdrsW * factor90).toFixed(2);
    }
  }

  // Shot on Target %
  if (!hasValue('ShT %')) {
    const sht = getV('statistic_shots_on_target');
    const sh = getV('statistic_shots');
    if (sh !== null && sh > 0 && sht !== null) {
      player['ShT %'] = ((sht / sh) * 100).toFixed(2);
    }
  }

  // Conversion %
  if (!hasValue('Conv %')) {
    const gls = getV('statistic_goals');
    const sh = getV('statistic_shots');
    if (sh !== null && sh > 0 && gls !== null) {
      player['Conv %'] = ((gls / sh) * 100).toFixed(2);
    }
  }

  // Save % (Goalies)
  if (!hasValue('Sv %')) {
    const conc = getN('statistic_goals_conceded');
    const svh = getN('statistic_saves_held');
    const svp = getN('statistic_saves_parried');
    const svt = getN('statistic_saves_tipped');
    const totalSaves = svh + svp + svt;
    const totalShotsFaced = totalSaves + conc;
    if (totalShotsFaced > 0) {
      player['Sv %'] = ((totalSaves / totalShotsFaced) * 100).toFixed(2);
    }
  }

  // Tackling fallback & Tck R (Tackle Ratio/Rate)
  if (!hasValue('Tck W %') && player['Tck %']) {
    player['Tck W %'] = player['Tck %'];
  }
  if (!hasValue('Tck R') && player['Tck W %']) {
    player['Tck R'] = player['Tck W %'];
  }

  // Shot/90 Alias
  if (!hasValue('Shot/90') && hasValue('Shots/90')) {
    player['Shot/90'] = player['Shots/90'];
  }

  // Advanced Shooting Stats (In-Box)
  if (!hasValue('Gls In Box %') || !hasValue('In Box Conv %') || !hasValue('Shts In %')) {
    const glsTotal = getV('statistic_goals');
    const glsOutside = getV('statistic_goals_outside_box');
    const shotsTotal = getV('statistic_shots');
    const shotsOutside90 = getV('statistic_shots_outside_box_per_90');

    // Without a goal none came from inside the box either, whatever the export says about outside.
    let glsInside = glsTotal === 0 ? 0 : null;
    if (glsTotal !== null && glsTotal > 0 && glsOutside !== null) {
      glsInside = glsTotal - glsOutside;
      player['Gls In Box %'] = ((glsInside / glsTotal) * 100).toFixed(2);
    }

    if (shotsTotal !== null && shotsTotal > 0 && shotsOutside90 !== null) {
      // The rate is rounded, so the count it gives is not whole until rounded back.
      const shotsOutside = Math.min(
        shotsTotal,
        wholeCount((shotsOutside90 * mins) / 90, 'statistic_shots')
      );
      const shotsInside = shotsTotal - shotsOutside;
      player['Shts In %'] = ((shotsInside / shotsTotal) * 100).toFixed(2);
      if (shotsInside > 0 && glsInside !== null) {
        player['In Box Conv %'] = ((glsInside / shotsInside) * 100).toFixed(2);
      }
    }
  }

  // 1. NP-xG/90 (Expected Non-penalty Goals per 90 minutes)
  // Formula: MAX(0, xG - penaltyXGFactor*Pens) * factor90
  // Compute NP-xG once with MAX(0, ...) to avoid negative values
  const penaltyFactor = useSettingsStore.getState().settings.penaltyXGFactor || 0.76;
  const npxG = getV('NP-xG');
  const xG = getV('xG');
  let np_xG = npxG === null ? null : Math.max(0, npxG);
  if (npxG === null && xG !== null) np_xG = Math.max(0, xG - penaltyFactor * getN('Pens'));
  setPer90('NP-xG/90', np_xG);

  // 2. NP-Gls-NP-xG/90 = Non-penalty Goals minus Non-penalty Expected Goals per 90
  // Formula: ((Gls - Pens S) - MAX(0, xG - penaltyXGFactor*Pens)) * factor90
  // Uses the same np_xG with MAX(0, ...) as NP-xG/90 (computed with penaltyXGFactor)
  // Group 1: Skill/Role Specific - requires base value (xG or Gls)
  if (!hasValue('NP-Gls-NP-xG/90')) {
    // Check if BOTH raw xG and Gls values are empty ('-' or 0) - inactivity penalty
    if (isRawEmpty('xG') && isRawEmpty('Gls')) {
      player['NP-Gls-NP-xG/90'] = null; // Penalty: no base activity
    } else {
      // If the player has no goals and no xG, set null
      if (getV('Gls') === null && xG === null) {
        player['NP-Gls-NP-xG/90'] = null;
      } else {
        const np_gls = getN('Gls') - getN('Pens S'); // Non-penalty goals
        // Use the same np_xG with MAX(0, ...) computed above
        if (np_xG !== null) {
          const diff = np_gls - np_xG;
          player['NP-Gls-NP-xG/90'] = (diff * factor90).toFixed(2);
        }
      }
    }
  }

  // 3. Poss+/-/90: Poss Won/90 - Poss Lost/90
  // Note: Poss Won and Poss Lost are always per-90 values in the source files
  // Group 2: Volume/Difference - requires ANY activity on either side
  if (!hasValue('Poss+/-/90')) {
    // Read the per-90 values (possible aliases)
    // Poss Won and Poss Lost are already per 90
    const possWon90 = getV('Poss Won/90') ?? getV('Possession Won/90') ?? getV('Poss Won');
    const possLost90 = getV('Poss Lost/90') ?? getV('Possession Lost/90') ?? getV('Poss Lost');

    // Critical condition: if BOTH components are 0 or null, return NULL (inactivity)
    const wonValue = possWon90 ?? 0;
    const lostValue = possLost90 ?? 0;
    if (wonValue === 0 && lostValue === 0) {
      player['Poss+/-/90'] = null; // Penalty: no activity
    } else {
      // Compute the difference (at least one component > 0, so a zero here is an active zero)
      player['Poss+/-/90'] = (wonValue - lostValue).toFixed(2);
    }
  }

  // Net Fouls/90
  // Group 2: Volume/Difference - requires ANY activity on either side
  if (!hasValue('Net Fouls/90')) {
    // Read the cleaned numeric values of both components
    const fa = getV('FA') ?? 0;
    const fls = getV('Fls') ?? 0;

    // Critical condition: if BOTH components are 0 or null, return NULL (inactivity)
    if (fa === 0 && fls === 0) {
      player['Net Fouls/90'] = null; // Penalty: no activity
    } else {
      // Compute the difference (at least one component > 0, so a zero here is an active zero)
      player['Net Fouls/90'] = ((fa - fls) * factor90).toFixed(2);
    }
  }

  // 4. CCC/90
  setPer90('CCC/90', getV('CCC'));

  // 5. Shts In/90 & Shts Out/90
  // Shts In/90 = (Shots * factor90) - (Shots Outside Box/90 or Shts Out * factor90)
  // 'Shots/90' does not exist in the original file, so 'Shots' is used and converted
  if (!hasValue('Shts In/90')) {
    const shots = getV('Shots');
    // If Shots/90 is missing, compute it from Shots
    const shots90 = getV('Shots/90') ?? (shots === null ? null : shots * factor90);
    const shtsOut = getV('Shts Out');
    // Fallback: if Shots Outside Box/90 is missing, compute it from Shts Out
    let shtsOut90 =
      getV('Shots Outside Box/90') ??
      getV('Shts Out/90') ??
      (shtsOut === null ? null : shtsOut * factor90);

    if (shots90 !== null && shtsOut90 !== null) {
      // GUARD: shots from outside the box cannot exceed total shots
      // (Protects against errors in the source data or unit differences)
      shtsOut90 = Math.min(shtsOut90, shots90);

      // Compute shots inside the box (cannot be negative)
      const shtsIn90 = Math.max(0, shots90 - shtsOut90);

      player['Shts In/90'] = shtsIn90.toFixed(2);
    }
  }

  // Shts Out/90 = Shots Outside Box/90 (directly from the file)
  if (!hasValue('Shts Out/90')) {
    const shtsOut90 = getV('Shots Outside Box/90');
    if (shtsOut90 !== null) {
      player['Shts Out/90'] = shtsOut90.toFixed(2);
    }
  }

  // 6. Dist/90: use 'Distance' (not 'Dist/90', which is broken in the files: always '0.0km')
  // Always computed from 'Distance', ignoring 'Dist/90' from the file
  // Distance may have a 'km' suffix; cleanValue should handle it
  const dist = getV('Distance') ?? getV('Dist') ?? getV('Distance Covered');
  if (dist !== null) {
    player['Dist/90'] = (dist * factor90).toFixed(2);
  }

  setPer90('Pr Passes/90', getV('Pr Passes'));

  // 7. CCC % (Conversion ratio of created chances into CCC)
  // CCC % = (CCC / Ch C) * 100
  // Note: the source data has no 'Ch C', only 'Ch C/90'
  // Ch C is computed from Ch C/90: Ch C = Ch C/90 * (Mins/90)
  // Validation: if ccc > chC, set 100%
  if (!hasValue('CCC %')) {
    const ccc = getV('CCC');
    const chC90 = getV('Ch C/90') ?? getV('Chances Created/90');
    if (chC90 !== null && mins > 0) {
      // STEP 1: Rebuild from the per-90 value
      const rawChC = chC90 * (mins / 90);
      // STEP 2: Round to an integer, because chances are discrete
      const chC = wholeCount(rawChC, 'CCC');
      if (ccc !== null && chC > 0) {
        // Logical guard: CCC cannot be greater than Ch C
        if (ccc <= chC) {
          const percentage = (ccc / chC) * 100;
          // Validation: the percentage must be within 0-100%
          if (percentage >= 0 && percentage <= 100) {
            player['CCC %'] = percentage.toFixed(2);
          }
        } else {
          // If ccc > chC (data error), set 100% as the maximum
          player['CCC %'] = '100.00';
        }
      }
    }
  }

  // 8. OP-KP % (Open Play Key Passes %)
  // OP-KP % = (OP-KP / Pas A) * 100 (Percentage of Open Play Key Passes per Attempted Pass)
  const passesAttempted = getV('Pas A') ?? getV('Ps A') ?? getV('Passes Attempted');
  // Logical guard: OP-KP <= Pas A
  setShare('OP-KP %', getV('OP-KP'), passesAttempted);

  // 9. OP-Crs C % (Open Play Cross Completion)
  if (!hasValue('OP-Crs C %')) {
    // First check if pre-calculated value exists in file (OP-Cr %)
    const opCrPercent = getV('OP-Cr %');
    if (opCrPercent === null) {
      // Logical guard: OP-Crs C <= OP-Crs A
      setShare('OP-Crs C %', getV('OP-Crs C'), getV('OP-Crs A'));
    } else {
      // Convert to percentage if needed (might already be percentage)
      const percentage = opCrPercent <= 1 ? opCrPercent * 100 : opCrPercent;
      if (percentage >= 0 && percentage <= 100) {
        player['OP-Crs C %'] = percentage.toFixed(2);
      }
    }
  }

  setShare('Pres C %', getV('Pres C'), getV('Pres A'));

  // 10. Duels Win %
  // Formula: ((Hdrs + Tck C) / (Hdrs A + Tck A)) * 100
  // Pre-filter: minimum 10 Hdrs A and minimum 10 Tck A, otherwise there is no rate
  if (!hasValue('Duels Win %')) {
    const hdrsA = getN('Hdrs A');
    const tckA = getV('Tck A') ?? getV('Tackles Attempted') ?? 0;

    // Pre-filter
    if (hdrsA >= 10 && tckA >= 10) {
      const hdrs = getN('Hdrs');
      const tckC = getV('Tck C') ?? getV('Tackles Completed') ?? 0;

      const won = hdrs + tckC;
      const att = hdrsA + tckA;

      // Logical guard: won <= att (wins cannot exceed attempts)
      if (att > 0 && won <= att) {
        const percentage = (won / att) * 100;
        // Validation: the percentage must be within 0-100%
        player['Duels Win %'] =
          percentage >= 0 && percentage <= 100 ? percentage.toFixed(2) : '0.00';
      }
    }
  }

  const tacklesAttempted = getV('Tck A') ?? getV('Tackles Attempted');
  const tacklesWon = getV('Tck C') ?? getV('Tackles Completed');

  if (!hasValue('Tck A/90')) {
    let tckA = tacklesAttempted;
    const tckC = getV('Tck C');
    const tckR = getV('Tck R');
    if (tckA === null && tckC !== null && tckR !== null && tckR > 0) {
      // Attempts are whole; the success rate they are rebuilt from is rounded.
      tckA = wholeCount(tckC / (tckR / 100), 'Tck C');
    }
    if (tckA !== null) player['Tck A/90'] = (tckA * factor90).toFixed(2);
  }
  const fouls = getN('Fls');
  if (!hasValue('Tck Qual') && fouls > 0 && tacklesAttempted !== null && tacklesAttempted > 0) {
    player['Tck Qual'] = (tacklesAttempted / fouls).toFixed(2);
  }

  setPer90('Pas C/90', getV('Ps C'));

  applyGoalkeepingDerivations(derivation);

  // 12a. Saves Held/90, Saves Tipped/90, Saves Parried/90
  setPer90('Svh/90', getV('Svh'));
  setPer90('Svt/90', getV('Svt'));
  setPer90('Svp/90', getV('Svp'));

  // 12b. Tackles Failed/90
  if (tacklesAttempted !== null && tacklesWon !== null && tacklesAttempted >= tacklesWon) {
    setPer90('Tck Failed/90', tacklesAttempted - tacklesWon);
  }

  // 12c. Hdrs A/90, Fls Made/90, Tck C/90
  setPer90('Hdrs A/90', getV('Hdrs A'));
  setPer90('Fls Made/90', getV('Fls'));
  setPer90('Tck C/90', getV('Tck C'));

  // 13. Pr Pass Yield %
  // Percentage of Progressive Passes out of all pass attempts
  // Measures the "productivity" of each pass attempt in terms of progression
  // Logical guard: Pr Passes <= Pas A (progressive passes cannot exceed all pass attempts)
  setShare('Pr Pass Yield %', getV('Pr Passes'), passesAttempted);

  // 14. Interceptions/90, Blocks/90, Clearances/90
  setPer90('Int/90', getV('Itc'));
  setPer90('Blk/90', getV('Blk'));
  setPer90('Clr/90', getV('Clear'));

  // 15. Tck W % (Tackle Completion %) = (Tck C / Tck A) * 100
  // Logical guard: Tck C <= Tck A
  setShare('Tck W %', getV('Tck C'), tacklesAttempted);
  // Tck W/90 (Tackles Won per 90); Tck C = Tackles Completed = Tackles Won
  setPer90('Tck W/90', tacklesWon);

  // Key Headers/90 (K Hdrs/90)
  setPer90('K Hdrs/90', getV('K Hdrs') ?? getV('Key Headers'));

  // Key Tackles/90 (K Tck/90): use the value directly from the file (it is already per 90 minutes)
  const keyTacklesPer90 = getV('K Tck/90') ?? getV('Key Tackles/90');
  if (!hasValue('K Tck/90') && keyTacklesPer90 !== null) {
    player['K Tck/90'] = keyTacklesPer90.toFixed(2);
  }

  applyAttackingDerivations(derivation);

  const getRaw = (k: string) => numberOrNull(cleanValue(player[k]));
  applyTailDerivations({ ...derivation, getRaw });

  // Last: possession adjustment reads per-90 values that the steps above derive.
  if (useSettingsStore.getState().settings.pAdjEnabled) {
    applyPAdjDerivations({ defaultPossession, getTeamPossession, hasValue, player });
  }
}
