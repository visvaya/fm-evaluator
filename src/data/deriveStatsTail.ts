/* eslint-disable id-match, sonarjs/cognitive-complexity, sonarjs/max-lines-per-function */
import { useSettingsStore } from '../store/useSettingsStore';

import type { Derivation, ReadStat } from './playerRow';

const sumPresent = (first: null | number, second: null | number): null | number =>
  first === null && second === null ? null : (first ?? 0) + (second ?? 0);

function nonPenaltyXG(read: ReadStat): null | number {
  const npxG = read('NP-xG');
  if (npxG !== null) return Math.max(0, npxG);
  const xG = read('xG');
  const penaltyFactor = useSettingsStore.getState().settings.penaltyXGFactor || 0.76;
  return xG === null ? null : Math.max(0, xG - penaltyFactor * (read('Pens') ?? 0));
}

function nonPenaltyGoals(read: ReadStat): null | number {
  const gls = read('Gls');
  return gls === null ? null : Math.max(0, gls - (read('Pens S') ?? 0));
}

function headersLost(read: ReadStat): null | number {
  const attempted = read('Hdrs A');
  const won = read('Hdrs');
  return attempted !== null && won !== null && attempted >= won ? attempted - won : null;
}

interface TailDerivationArgs extends Derivation {
  /** The value as imported, not scaled to the player's total minutes. */
  getRaw: ReadStat;
}

export function applyTailDerivations({
  getN,
  getRaw,
  getV,
  hasValue,
  mins,
  player,
  setPer90,
  setShare
}: TailDerivationArgs) {
  // --- NEW STATISTICS FROM FM DATA LAB ---

  // A column the export lacks is a gap; a '-' cell of a column it has counts as zero.
  const count = (...names: string[]) => {
    const name = names.find((key) => key in player);
    return name ? getN(name) : null;
  };

  // A total covers only the minutes of the files that carry each input, so it adds the inputs as
  // imported, while its rate divides inputs scaled to the player's minutes.
  const addTotal = (name: string, digits: number, sum: (read: ReadStat) => null | number) => {
    if (!hasValue(name)) {
      const total = sum(getRaw);
      if (total !== null) player[name] = total.toFixed(digits);
    }
    setPer90(`${name}/90`, sum(getV));
  };
  addTotal('Goal Contributions', 0, (read) => sumPresent(read('Gls'), read('Ast')));
  addTotal('xGC', 2, (read) => sumPresent(read('xG'), read('xA')));
  addTotal('Non-pen Goal Contributions', 0, (read) =>
    sumPresent(nonPenaltyGoals(read), read('Ast'))
  );
  addTotal('Non-pen xGC', 2, (read) => sumPresent(nonPenaltyXG(read), read('xA')));

  // xG/Shot
  const xG = getV('xG');
  const shots = getV('Shots');
  if (!hasValue('xG/Shot') && xG !== null && shots !== null && shots > 0 && xG / shots >= 0) {
    player['xG/Shot'] = (xG / shots).toFixed(2);
  }

  // Minutes/Non-pen Goal
  if (!hasValue('Minutes/Non-pen Goal')) {
    const npGls = getN('Gls') - getN('Pens S');
    if (npGls >= 1 && mins >= 1) {
      player['Minutes/Non-pen Goal'] = (mins / npGls).toFixed(1);
    }
  }

  // Minutes/Assist
  if (!hasValue('Minutes/Assist')) {
    const assists = getN('Ast');
    if (assists >= 1 && mins >= 1) {
      player['Minutes/Assist'] = (mins / assists).toFixed(1);
    }
  }

  // Assists/Clear Cut Chances Created
  if (!hasValue('Assists/Clear Cut Chances Created')) {
    const assists = getN('Ast');
    const ccc = getN('CCC');
    if (ccc >= 5 && assists >= 1) {
      const result = assists / ccc;
      if (result >= 0) {
        player['Assists/Clear Cut Chances Created'] = result.toFixed(2);
      }
    }
  }

  // Offsides/90
  setPer90('Offsides/90', count('Off'));

  // Offside/Non-pen Goals
  if (!hasValue('Offside/Non-pen Goals')) {
    const npGls = getN('Gls') - getN('Pens S');
    if (npGls >= 1) {
      const offsides = count('Off');
      if (offsides !== null && offsides >= 0) {
        player['Offside/Non-pen Goals'] = (offsides / npGls).toFixed(2);
      }
    }
  }

  // Offside/Non-pen xG
  if (!hasValue('Offside/Non-pen xG')) {
    const np_xG = nonPenaltyXG(getV);
    if (np_xG !== null && np_xG >= 1) {
      const offsides = count('Off');
      if (offsides !== null && offsides >= 0) {
        player['Offside/Non-pen xG'] = (offsides / np_xG).toFixed(2);
      }
    }
  }

  // Poss+/- %
  if (!hasValue('Poss+/- %')) {
    const possWon = count('Poss Won/90', 'Possession Won/90', 'Poss Won');
    const possLost = count('Poss Lost/90', 'Possession Lost/90', 'Poss Lost');

    if (possWon !== null && possLost !== null) {
      const total = possWon + possLost;
      if (total > 0) {
        const percentage = (possWon / total) * 100;
        if (percentage >= 0 && percentage <= 100) {
          player['Poss+/- %'] = percentage.toFixed(2);
        }
      }
    }
  }

  // A column of the file's own wins over the difference.
  const lostPer90 = getV('Hdrs L/90');
  if (!hasValue('Headers Lost/90') && lostPer90 !== null) {
    player['Headers Lost/90'] = lostPer90.toFixed(2);
  }
  addTotal('Headers Lost', 0, headersLost);

  // Headers Lost %
  if (!hasValue('Headers Lost %')) {
    const hdrsA = getV('Hdrs A');
    const hdrsLost = headersLost(getV);
    if (hdrsA !== null && hdrsA > 0 && hdrsLost !== null) {
      player['Headers Lost %'] = ((hdrsLost / hdrsA) * 100).toFixed(2);
    }
  }

  // Key Headers %
  setShare('Key Headers %', count('K Hdrs'), getN('Hdrs A'));

  // Key Tackles %
  setShare('Key Tackles %', count('K Tck'), getV('Tck A') ?? getV('Tackles Attempted'));

  // --- GOALKEEPER STATISTICS ---

  // Saves Held Ratio
  if (!hasValue('Saves Held Ratio')) {
    const svh = getN('Svh');
    const svt = getN('Svt');
    const svp = getN('Svp');
    const totalSaves = svh + svt + svp;
    if (totalSaves > 0) {
      const ratio = (svh / totalSaves) * 100;
      if (ratio >= 0 && ratio <= 100) {
        player['Saves Held Ratio'] = ratio.toFixed(2);
      }
    }
  }

  // Saves Held/Shots Faced Ratio
  if (!hasValue('Saves Held/Shots Faced Ratio')) {
    const svh = getN('Svh');
    const svt = getN('Svt');
    const svp = getN('Svp');
    const conc = getN('Conc');
    const shotsOnTargetAgainst = svh + svt + svp + conc;
    if (shotsOnTargetAgainst > 0) {
      const ratio = (svh / shotsOnTargetAgainst) * 100;
      if (ratio >= 0 && ratio <= 100) {
        player['Saves Held/Shots Faced Ratio'] = ratio.toFixed(2);
      }
    }
  }

  // Saves Tipped Ratio
  if (!hasValue('Saves Tipped Ratio')) {
    const svh = getN('Svh');
    const svt = getN('Svt');
    const svp = getN('Svp');
    const totalSaves = svh + svt + svp;
    if (totalSaves > 0) {
      const ratio = (svt / totalSaves) * 100;
      if (ratio >= 0 && ratio <= 100) {
        player['Saves Tipped Ratio'] = ratio.toFixed(2);
      }
    }
  }

  // Saves Tipped/Shots Faced Ratio
  if (!hasValue('Saves Tipped/Shots Faced Ratio')) {
    const svh = getN('Svh');
    const svt = getN('Svt');
    const svp = getN('Svp');
    const conc = getN('Conc');
    const shotsOnTargetAgainst = svh + svt + svp + conc;
    if (shotsOnTargetAgainst > 0) {
      const ratio = (svt / shotsOnTargetAgainst) * 100;
      if (ratio >= 0 && ratio <= 100) {
        player['Saves Tipped/Shots Faced Ratio'] = ratio.toFixed(2);
      }
    }
  }

  // Saves Parried Ratio
  if (!hasValue('Saves Parried Ratio')) {
    const svh = getN('Svh');
    const svt = getN('Svt');
    const svp = getN('Svp');
    const totalSaves = svh + svt + svp;
    if (totalSaves > 0) {
      const ratio = (svp / totalSaves) * 100;
      if (ratio >= 0 && ratio <= 100) {
        player['Saves Parried Ratio'] = ratio.toFixed(2);
      }
    }
  }

  // Saves Parried/Shots Faced Ratio
  if (!hasValue('Saves Parried/Shots Faced Ratio')) {
    const svh = getN('Svh');
    const svt = getN('Svt');
    const svp = getN('Svp');
    const conc = getN('Conc');
    const shotsOnTargetAgainst = svh + svt + svp + conc;
    if (shotsOnTargetAgainst > 0) {
      const ratio = (svp / shotsOnTargetAgainst) * 100;
      if (ratio >= 0 && ratio <= 100) {
        player['Saves Parried/Shots Faced Ratio'] = ratio.toFixed(2);
      }
    }
  }

  // Saves/Goal Conceded
  if (!hasValue('Saves/Goal Conceded')) {
    const svh = getN('Svh');
    const svt = getN('Svt');
    const svp = getN('Svp');
    const totalSaves = svh + svt + svp;
    const conc = getN('Conc');
    if (conc > 0 && totalSaves >= 0) {
      const ratio = totalSaves / conc;
      if (ratio >= 0) {
        player['Saves/Goal Conceded'] = ratio.toFixed(2);
      }
    }
  }

  // Clean Sheet Ratio
  if (!hasValue('Clean Sheet Ratio')) {
    const cleanSheets = count('Clean Sheets');
    if (cleanSheets !== null && mins > 0) {
      const approxMatches = Math.max(1, Math.round(mins / 90));
      if (approxMatches > 0 && cleanSheets >= 0 && cleanSheets <= approxMatches) {
        const ratio = (cleanSheets / approxMatches) * 100;
        if (ratio >= 0 && ratio <= 100) {
          player['Clean Sheet Ratio'] = ratio.toFixed(2);
        }
      }
    }
  }

  // --- CARD STATISTICS ---

  // Yellows/Tackle
  const tacklesAttempted = getV('Tck A') ?? getV('Tackles Attempted');
  if (!hasValue('Yellows/Tackle') && tacklesAttempted !== null && tacklesAttempted > 0) {
    const yel = count('Yel');
    if (yel !== null && yel >= 0) {
      player['Yellows/Tackle'] = (yel / tacklesAttempted).toFixed(3);
    }
  }

  // Reds/Tackle
  if (!hasValue('Reds/Tackle') && tacklesAttempted !== null && tacklesAttempted > 0) {
    const red = count('Red');
    if (red !== null && red >= 0) {
      player['Reds/Tackle'] = (red / tacklesAttempted).toFixed(3);
    }
  }

  setPer90('Yellows/90', count('Yel'));
  setPer90('Reds/90', count('Red'));
}
