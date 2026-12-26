import { describe, expect, it } from 'vitest';

import { defaultSettings } from '../config/settingsModel';
import { useSettingsStore } from '../store/useSettingsStore';

import { createCleanValue } from './cleanValue';
import { deriveProcessorStats } from './deriveStats';

import type { PlayerRow } from './playerRow';

const cleanValue = createCleanValue(new Map());

function derive(player: PlayerRow) {
  deriveProcessorStats({
    cleanValue,
    defaultPossession: 50,
    getTeamPossession: () => null,
    player
  });
}

describe('deriveProcessorStats', () => {
  it('derives footedness and passing stats from raw values', () => {
    const player: PlayerRow = {
      Mins: '180',
      basic_left_foot: '4',
      basic_right_foot: '2',
      statistic_passes_completed: '90',
      statistic_passes_attempted: '120'
    };

    deriveProcessorStats({
      cleanValue,
      defaultPossession: 50,
      getTeamPossession: () => null,
      player
    });

    expect(player.basic_preferred_foot).toBe('Lewa');
    expect(player['Preferred Foot']).toBe('Lewa');
    expect(player['Pas %']).toBe('75.0');
    expect(player['Pas A/90']).toBe('60.00');
  });

  it('calculates non-penalty xG derivatives from xG and penalties', () => {
    const player: PlayerRow = {
      Mins: '90',
      xG: '1.50',
      Pens: '1',
      Gls: '2',
      'Pens S': '1'
    };

    deriveProcessorStats({
      cleanValue,
      defaultPossession: 50,
      getTeamPossession: () => null,
      player
    });

    expect(player['NP-xG/90']).toBe('0.74');
    expect(player['NP-Gls-NP-xG/90']).toBe('0.26');
  });

  it('uses team possession to derive PAdj stats and helper display fields', () => {
    const player: PlayerRow = {
      Mins: '90',
      Club: 'Legia',
      'Tck A/90': '3.00',
      'Int/90': '2.00',
      'Clr/90': '4.00',
      'Blk/90': '1.50',
      'Pres A/90': '10.00'
    };

    deriveProcessorStats({
      cleanValue,
      defaultPossession: 50,
      getTeamPossession: (clubName) => (clubName === 'Legia' ? 60 : null),
      player
    });

    expect(player['PAdj Tck A']).toBe('3.75');
    expect(player['PAdj Int']).toBe('2.50');
    expect(player['PAdj Clr']).toBe('5.00');
    expect(player['PAdj Blk']).toBe('1.88');
    expect(player['PAdj Pres A']).toBe('12.50');
    expect(player['Team Poss']).toBe('60%');
  });

  it('computes Save Efficiency from the save types, not from the save percentage', () => {
    const player: PlayerRow = {
      Mins: '90',
      Conc: '1',
      Svh: '1',
      Svt: '1',
      Svp: '2',
      statistic_goals_conceded: '1',
      statistic_saves_held: '1',
      statistic_saves_tipped: '1',
      statistic_saves_parried: '2'
    };

    deriveProcessorStats({
      cleanValue,
      defaultPossession: 50,
      getTeamPossession: () => null,
      player
    });

    expect(player['Sv %']).toBe('80.0');
    expect(player['Save Efficiency']).toBe('1.75');
  });

  it('recomputes its own fields when the penalty xG factor changes', () => {
    const player: PlayerRow = {
      Mins: '90',
      xG: '1.50',
      Pens: '1',
      Gls: '2',
      Shots: '4'
    };
    derive(player);
    expect(player['NP-xG/90']).toBe('0.74');

    useSettingsStore.getState().applySettings({ penaltyXGFactor: 1 });
    derive(player);
    useSettingsStore.setState({ settings: { ...defaultSettings } });

    expect(player['NP-xG/90']).toBe('0.50');
    expect(player['NP-Gls-NP-xG/90']).toBe('1.50');
    expect(player['Non-pen xGC']).toBe('0.50');
    expect(player['Non-pen xGC/90']).toBe('0.50');
  });

  it('keeps imported values of derivable fields', () => {
    const player: PlayerRow = { Mins: '90', xG: '1.50', 'NP-xG/90': '0.11' };
    derive(player);
    derive(player);

    expect(player['NP-xG/90']).toBe('0.11');
  });

  it('adjusts derived per-90 values for possession on the first run', () => {
    const player: PlayerRow = { Mins: '180', 'Pres A': '20' };

    derive(player);

    expect(player['PAdj Pres A']).toBe('10.00');
  });

  it('leaves the duel win rate empty below the minimum attempts', () => {
    const player: PlayerRow = { Mins: '180', 'Hdrs A': '3', 'Tck A': '4' };

    derive(player);

    expect(player['Duels Win %']).toBeUndefined();
  });
});

describe('deriveProcessorStats shooting rates of a player without a goal', () => {
  it('reads real zeros from the imported totals', () => {
    const player: PlayerRow = {
      Mins: '900',
      statistic_goals: 0,
      statistic_shots: 8,
      statistic_shots_outside_box_per_90: 0.2
    };

    derive(player);

    expect(player).toMatchObject({ 'In Box Conv %': '0.00', 'Shts In %': '75.00' });
    expect(player['Gls In Box %']).toBeUndefined();
  });

  it('reads a real zero in the box without a column of goals from outside', () => {
    const player: PlayerRow = {
      Gls: '0',
      Mins: '900',
      Shots: '8',
      'Shots Outside Box/90': '0.2'
    };

    derive(player);

    expect(player['In Box Conv %']).toBe('0.00');
  });

  it('leaves the rates empty without a shot', () => {
    const player: PlayerRow = {
      Mins: '900',
      statistic_goals: 0,
      statistic_shots: 0,
      statistic_shots_outside_box_per_90: 0
    };

    derive(player);

    expect(player['In Box Conv %']).toBeUndefined();
    expect(player['Shts In %']).toBeUndefined();
  });
});

describe('deriveProcessorStats on a merged player', () => {
  it('divides a total by the minutes of the files that carry it', () => {
    const player: PlayerRow = {
      Mins: '1800',
      statistic_passes_attempted: 900,
      statMinutes: { statistic_passes_attempted: 900 }
    };

    deriveProcessorStats({
      cleanValue,
      defaultPossession: 50,
      getTeamPossession: () => null,
      player
    });

    expect(player).toMatchObject({ 'Pas A/90': '90.00', statistic_passes_attempted: 900 });
  });
});

describe('deriveProcessorStats input names and totals', () => {
  it('reads the columns under the names imported rows carry', () => {
    const player: PlayerRow = {
      Ast: 5,
      Clear: 20,
      'Goals Outside Box': 1,
      Gls: 4,
      Mins: 900,
      'Ps C': 450
    };

    derive(player);

    expect(player).toMatchObject({
      'Clr/90': '2.00',
      'Gls In Box %': '75.00',
      'Goal Contributions': '9',
      'Minutes/Assist': '180.0',
      'Non-pen Goal Contributions': '9',
      'Pas C/90': '45.00'
    });
  });

  it('keeps totals from the files that carry their inputs', () => {
    const player: PlayerRow = {
      Ast: 5,
      Gls: 4,
      Hdrs: 30,
      'Hdrs A': 50,
      Mins: 1800,
      statMinutes: { Ast: 900, Hdrs: 900, 'Hdrs A': 900 }
    };

    derive(player);

    expect(player).toMatchObject({
      'Goal Contributions': '9',
      'Goal Contributions/90': '0.70',
      'Headers Lost': '20',
      'Headers Lost %': '40.00',
      'Headers Lost/90': '2.00'
    });
  });

  it('leaves a total without any input empty', () => {
    const player: PlayerRow = { Mins: 900 };

    derive(player);

    expect(player['Goal Contributions']).toBeUndefined();
    expect(player['Non-pen Goal Contributions']).toBeUndefined();
  });

  // A merged row: the file with the counts covers 1000 of the player's 1100 minutes.
  it.each([
    [
      'shots from outside the box',
      { statistic_shots: 4, statistic_shots_outside_box_per_90: '0.36' },
      'statistic_shots',
      { 'Shts In %': '0.00' }
    ],
    [
      'shots from outside the box of the export columns',
      { Shots: 4, 'Shots Outside Box/90': '0.36' },
      'Shots',
      { 'Shts In %': '0.00' }
    ],
    [
      'goals from outside the box',
      { Gls: 4, 'Goals Outside Box/90': '0.36' },
      'Gls',
      { 'Gls In Box %': '0.00' }
    ],
    // 4 chances in the file, 2 of them clear-cut.
    ['chances created', { CCC: 2, 'Ch C/90': '0.36' }, 'CCC', { 'CCC %': '50.00' }],
    // 1 tackle won at 30% is 3 attempts in the file, 3.3 over all minutes.
    ['tackle attempts', { 'Tck C': 1, 'Tck R': '30' }, 'Tck C', { 'Tck A/90': '0.27' }]
  ])('rounds %s in the minutes of the files that carry the total', (_, row, total, expected) => {
    const player: PlayerRow = { ...row, Mins: 1100, statMinutes: { [total]: 1000 } };

    derive(player);

    expect(player).toMatchObject(expected);
  });

  it('rounds penalty attempts in the minutes of the files that carry the penalties', () => {
    const player: PlayerRow = {
      Mins: 1100,
      'Pen R': '30',
      'Pens S': 1,
      Shots: 10,
      statMinutes: { 'Pens S': 1000, Shots: 1000, xG: 1000 },
      xG: 3
    };

    derive(player);

    // 3 attempts in the file: (3.3 - 0.76 * 3.3) / (11 - 3.3)
    expect(player['NP-xG/Shot']).toBe('0.10');
  });

  // Each row has the other inputs of the value, but not the column that is counted.
  it.each([
    ['Offsides/90', {}],
    ['Offside/Non-pen Goals', { Gls: 4 }],
    ['Offside/Non-pen xG', { xG: 3 }],
    ['Yellows/90', {}],
    ['Reds/90', {}],
    ['Yellows/Tackle', { 'Tck A': 20 }],
    ['Reds/Tackle', { 'Tck A': 20 }],
    ['Key Headers %', { 'Hdrs A': 40 }],
    ['Key Tackles %', { 'Tck A': 20 }],
    ['Clean Sheet Ratio', {}]
  ])('leaves %s empty for an export without its column', (name, inputs) => {
    const player: PlayerRow = { ...inputs, Mins: 900 };

    derive(player);

    expect(player[name]).toBeUndefined();
  });

  it('counts a "-" cell of a column the export has as zero', () => {
    const player: PlayerRow = { Mins: 900, Off: '-', Yel: '-' };

    derive(player);

    expect(player).toMatchObject({ 'Offsides/90': '0.00', 'Yellows/90': '0.00' });
  });

  it.each([
    ['Possession Won/90', 'Possession Lost/90'],
    ['Poss Won', 'Poss Lost']
  ])('reads the possession share from the columns %s and %s', (won, lost) => {
    const player: PlayerRow = { Mins: 900, [lost]: 4, [won]: 6 };

    derive(player);

    expect(player['Poss+/- %']).toBe('60.00');
  });

  it('reads text that is not a number as a missing value', () => {
    const player: PlayerRow = {
      'Hdrs L/90': 'n.a.',
      Mins: 900,
      statistic_assists: 'n.a.',
      xGP: 'n.a.',
      Svh: 3
    };

    derive(player);

    expect(player['Asts/90']).toBeUndefined();
    expect(player['Headers Lost/90']).toBeUndefined();
    expect(player['xSv %']).toBeUndefined();
    expect(player['xGP/90']).toBeNull();
  });

  const SAVE_VALUES = [
    'Saves/90',
    'Sv %',
    'Saves Held Ratio',
    'Saves Held/Shots Faced Ratio',
    'Saves Tipped Ratio',
    'Saves Tipped/Shots Faced Ratio',
    'Saves Parried Ratio',
    'Saves Parried/Shots Faced Ratio',
    'Saves/Goal Conceded'
  ];

  it.each([
    ['no save column', { Conc: 5 }],
    ['only one save column', { Conc: 5, Svh: 4 }]
  ])('derives nothing from saves in an export with %s', (_, inputs) => {
    const player: PlayerRow = { ...inputs, Mins: 900 };

    derive(player);

    expect(SAVE_VALUES.filter((name) => name in player)).toEqual([]);
  });

  it('keeps the imported saves and save share without the save columns', () => {
    const player: PlayerRow = { Conc: 5, Mins: 900, 'Saves/90': '2.50', 'Sv %': '71' };

    derive(player);

    expect(player).toMatchObject({ 'Saves/90': '2.50', 'Sv %': '71' });
  });

  it('needs the goals conceded for a share of the shots faced', () => {
    const player: PlayerRow = { Mins: 900, Svh: 2, Svp: 3, Svt: 5, 'Sv %': '71' };

    derive(player);

    expect(player).toMatchObject({
      'Saves/90': '1.00',
      'Saves Held Ratio': '20.00',
      'Sv %': '71'
    });
    expect(player).not.toHaveProperty('Saves Held/Shots Faced Ratio');
    expect(player).not.toHaveProperty('Saves/Goal Conceded');
  });

  it.each([
    ['statistic_passes_attempted', 'Pas %'],
    ['statistic_tackles_attempted', 'Tck %']
  ])('derives no share without the completed count (%s)', (attempts, share) => {
    const given: PlayerRow = { Mins: 900, [attempts]: 10, [share]: '80' };
    const missing: PlayerRow = { Mins: 900, [attempts]: 10 };

    derive(given);
    derive(missing);

    expect(given[share]).toBe('80');
    expect(missing[share]).toBeUndefined();
  });

  it('takes the share of key headers from their rate per 90', () => {
    // 0.30 per 90 over 900 minutes are 3 of 12 headers.
    const player: PlayerRow = { 'Hdrs A': 12, 'K Hdrs/90': '0.30', Mins: 900 };

    derive(player);

    expect(player['Key Headers %']).toBe('25.00');
  });

  it('rounds key headers in the minutes that carry the headers', () => {
    // 0.33 per 90 over the 900 minutes behind the 10 headers are 3, not 7 of 20 over all minutes.
    const player: PlayerRow = {
      'Hdrs A': 10,
      'K Hdrs/90': '0.33',
      Mins: 1800,
      statMinutes: { 'Hdrs A': 900 }
    };

    derive(player);

    expect(player['Key Headers %']).toBe('30.00');
  });

  it.each([
    [{}, '0.40'],
    [{ Svh: 3, Svp: 0, Svt: 0 }, '0.40'],
    [{ Svh: 0, Svp: 0, Svt: 0 }, null]
  ])('gives xGP per 90 unless the saves %o show that no shot came', (saves, per90) => {
    const player: PlayerRow = { Mins: 900, xGP: 4, ...saves };

    derive(player);

    expect(player['xGP/90']).toBe(per90);
  });

  it('takes the share of shots from outside the box from their rate per 90', () => {
    // 0.50 per 90 over 900 minutes are 5 of 20 shots.
    const player: PlayerRow = { Mins: 900, Shots: 20, 'Shots Outside Box/90': '0.50' };

    derive(player);

    expect(player).toMatchObject({ 'Shts In %': '75.00', 'Shts Out %': '25.00' });
  });
});
