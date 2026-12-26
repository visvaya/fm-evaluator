import { describe, expect, it } from 'vitest';

import {
  applyBestRoleViewScores,
  applySelectedRoleBestScores,
  buildCalculatedScoreEntry,
  buildFilterResults
} from './scorePostProcessing';

describe('scorePostProcessing', () => {
  it('builds filter results and marks skipped stats as failed visually', () => {
    const result = buildFilterResults({
      cleanValue: (value) => (value === '' ? null : value),
      filters: {
        Agg: 10,
        'CCC/90': { max: 15 }
      },
      player: {
        Agg: 11,
        'CCC/90': '',
        uid: 'player-1'
      }
    });

    expect(result.passesFilters).toBe(true);
    expect(result.filterResults).toEqual([
      { limit: 'min 10', name: 'Agg', passed: true, skipped: false, val: '11.00' },
      { limit: 'max 15', name: 'CCC/90', passed: false, skipped: true, val: '-' }
    ]);
  });

  it('shows a filter-only rate without attempts as a gap, not as a failed 0', () => {
    const result = buildFilterResults({
      cleanValue: (value) => (value === undefined ? null : Number(value)),
      filters: { 'Conv %': 10, 'Gls In Box %': 60 },
      player: { 'Conv %': '0', Shots: 0, uid: 'player-1' }
    });

    expect(result.filterResults).toEqual([
      { limit: 'min 10', name: 'Conv %', passed: false, skipped: true, val: '-' },
      { limit: 'min 60', name: 'Gls In Box %', passed: false, skipped: true, val: '-' }
    ]);
  });

  it('ignores skipped failures for best-role filters when requested', () => {
    const calculatedScores = [
      {
        'Conv %': 0,
        Pace: 10,
        Shots: 0,
        uid: 'player-1'
      }
    ];

    applyBestRoleViewScores({
      calculatedScores,
      cleanValue: (value) => value,
      playerBestRoles: new Map([
        [
          'player-1',
          {
            attrRole: 'DC',
            attrScore: 14,
            role: 'DC',
            statRole: 'DC',
            primaryRoleScore: {
              attrScore: 12,
              hasAttr: true,
              hasStat: true,
              role: 'DC',
              statScore: 13,
              totalScore: 15
            },
            statScore: 16,
            totalRole: 'DC',
            totalScore: 15
          }
        ]
      ]),
      positionFilters: {
        DC: {
          'Conv %': 10,
          Pace: { max: 11 }
        }
      }
    });

    // The scores are those of the role the breakdown shows, not the best of any role.
    expect(calculatedScores[0]).toMatchObject({
      attrScore: 12,
      hasStat: true,
      passesFilters: true,
      statScore: 13,
      totalScore: 15
    });
    expect(calculatedScores[0]).toHaveProperty('filters', [
      { limit: 'min 10', name: 'Conv %', passed: false, skipped: true, val: '-' },
      { limit: 'max 11', name: 'Pace', passed: true, skipped: false, val: '10.00' }
    ]);
  });

  it('applies best-role metadata and selected-role normalized scores in specific-role view', () => {
    const calculatedScores = [
      {
        attrScore: 1,
        statScore: 2,
        totalScore: 3,
        uid: 'player-1'
      }
    ];

    applySelectedRoleBestScores({
      actualPosition: 'DM',
      allPlayerBestRoles: new Map([
        [
          'player-1',
          {
            attrRole: 'DC',
            attrScore: 18,
            primaryRoleScore: {
              attrScore: 16,
              hasAttr: true,
              hasStat: true,
              role: 'DM',
              statScore: 17,
              totalScore: 17
            },
            role: 'DM',
            statRole: 'DM',
            statScore: 19,
            totalRole: 'DM',
            totalScore: 17
          }
        ]
      ]),
      allScores: new Map([
        [
          'player-1',
          [
            {
              attrScore: 18,
              hasAttr: true,
              hasStat: true,
              role: 'DC',
              statScore: 12,
              totalScore: 15
            },
            {
              attrScore: 16,
              hasAttr: true,
              hasStat: true,
              role: 'DM',
              statScore: 14,
              totalScore: 13
            }
          ]
        ]
      ]),
      calculatedScores
    });

    expect(calculatedScores[0]).toMatchObject({
      attrScore: 16,
      bestRoleAttr: { role: 'DC', score: 18 },
      bestRoleStat: { role: 'DM', score: 19 },
      bestRoleTotal: { role: 'DM', score: 17 },
      statScore: 14,
      totalScore: 13
    });
  });

  it('builds the final calculated score entry with flags, category and display fallbacks', () => {
    const entry = buildCalculatedScoreEntry({
      attrDetails: [{ name: 'Agg', val: 12 }],
      attrScore: 13,
      cleanValue: (value) => value,
      club: 'Legia',
      coeffKeys: ['Agg', 'Pace', 'Work Rate'],
      filters: {
        Agg: 10
      },
      isLow: false,
      league: 'Ekstraklasa',
      missingAttrCount: 1,
      missingStatCount: 1,
      name: 'Jan Kowalski',
      player: {
        Age: 22,
        Club: 'Legia',
        Mins: 900,
        Name: 'Jan Kowalski',
        Position: 'DM',
        UID: 'player-1',
        uid: 'player-1',
        Wage: '10K p/w',
        basic_preferred_foot: 'Right',
        basic_transfer_value_display: '€5M',
        pos2Array: ['MC'],
        positionArray: ['DM'],
        statDetails: []
      },
      playerPosition: 'DM',
      rangeAttrCount: 0,
      rangeStatCount: 1,
      statDetails: [{ name: 'Agg', skipped: false }],
      statScore: 15,
      totalAttrWeight: 3,
      totalStatWeight: 4
    });

    expect(entry).toMatchObject({
      age: 22,
      attrScore: 13,
      club: 'Legia',
      dataCategory: 'Brak/niepełne statystyki',
      foot: 'Right',
      hasAnyRange: true,
      hasManyMissing: false,
      hasMissingAttrs: true,
      hasMissingStats: true,
      hasRangeAttrs: false,
      hasRangeStats: true,
      isLow: false,
      league: 'Ekstraklasa',
      mins: 900,
      name: 'Jan Kowalski',
      passesFilters: false,
      position: 'DM',
      shouldItalicizeAttrScore: true,
      shouldItalicizeStatScore: true,
      statScore: 15,
      totalScore: 14,
      uid: 'player-1',
      value: '€5M',
      wage: '10K p/w'
    });
    expect(entry.filters).toEqual([
      { limit: 'min 10', name: 'Agg', passed: false, skipped: true, val: '-' }
    ]);
  });

  it('leaves the minutes and age of a player without them missing', () => {
    const entry = buildCalculatedScoreEntry({
      attrDetails: [],
      attrScore: 10,
      cleanValue: (value) => value ?? null,
      club: '-',
      coeffKeys: [],
      filters: {},
      isLow: true,
      league: '-',
      missingAttrCount: 0,
      missingStatCount: 0,
      name: 'Player',
      player: { uid: '1' },
      playerPosition: '-',
      rangeAttrCount: 0,
      rangeStatCount: 0,
      statDetails: [],
      statScore: 0,
      totalAttrWeight: 1,
      totalStatWeight: 0
    });

    expect(entry).toMatchObject({ age: undefined, mins: undefined });
  });

  it.each([
    { attrScore: 0, label: 'missing attributes', totalAttrWeight: 0, expect: undefined },
    { attrScore: 0, label: 'real zero attributes', totalAttrWeight: 1, expect: 0 }
  ])(
    'builds the attribute score for $label as $expect',
    ({ attrScore, expect: expected, totalAttrWeight }) => {
      const entry = buildCalculatedScoreEntry({
        attrDetails: [],
        attrScore,
        cleanValue: (value) => value,
        club: '-',
        coeffKeys: ['Acc'],
        filters: {},
        isLow: false,
        league: '-',
        missingAttrCount: totalAttrWeight > 0 ? 0 : 1,
        missingStatCount: 1,
        name: 'Player',
        player: { uid: '1' },
        playerPosition: '-',
        rangeAttrCount: 0,
        rangeStatCount: 0,
        statDetails: [{}],
        statScore: 0,
        totalAttrWeight,
        totalStatWeight: 0
      });

      expect(entry.attrScore).toBe(expected);
    }
  );

  it.each([
    { label: 'missing statistics', expected: undefined, statScore: 0, totalStatWeight: 0 },
    { label: 'real zero statistics', expected: 0, statScore: 0, totalStatWeight: 1 }
  ])(
    'builds the statistic score for $label as $expected',
    ({ expected, statScore, totalStatWeight }) => {
      const entry = buildCalculatedScoreEntry({
        attrDetails: [],
        attrScore: 0,
        cleanValue: (value) => value,
        club: '-',
        coeffKeys: ['Acc'],
        filters: {},
        isLow: false,
        league: '-',
        missingAttrCount: 1,
        missingStatCount: totalStatWeight > 0 ? 0 : 1,
        name: 'Player',
        player: { uid: '1' },
        playerPosition: '-',
        rangeAttrCount: 0,
        rangeStatCount: 0,
        statDetails: [{}],
        statScore,
        totalAttrWeight: 0,
        totalStatWeight
      });

      expect(entry.statScore).toBe(expected);
    }
  );

  it('copies gaps from the primary role in the best-role view', () => {
    const calculatedScores = [{ uid: 'player-1' }];
    applyBestRoleViewScores({
      calculatedScores,
      cleanValue: (value) => value,
      playerBestRoles: new Map([
        [
          'player-1',
          {
            attrRole: undefined,
            attrScore: undefined,
            primaryRoleScore: {
              attrScore: undefined,
              hasAttr: false,
              hasStat: false,
              role: 'GK',
              statScore: undefined,
              totalScore: 0
            },
            role: 'GK',
            statRole: undefined,
            statScore: undefined,
            totalRole: 'GK',
            totalScore: 0
          }
        ]
      ]),
      positionFilters: {}
    });

    expect(calculatedScores[0]).toMatchObject({
      attrScore: undefined,
      hasStat: false,
      statScore: undefined
    });
  });

  it('leaves best attribute and statistic roles as gaps when no role has that score', () => {
    const calculatedScores = [{ attrScore: 0, statScore: 0, totalScore: 0, uid: 'player-1' }];
    applySelectedRoleBestScores({
      actualPosition: 'GK',
      allPlayerBestRoles: new Map([
        [
          'player-1',
          {
            attrRole: undefined,
            attrScore: undefined,
            primaryRoleScore: {
              attrScore: undefined,
              hasAttr: false,
              hasStat: false,
              role: 'GK',
              statScore: undefined,
              totalScore: 0
            },
            role: 'GK',
            statRole: undefined,
            statScore: undefined,
            totalRole: 'GK',
            totalScore: 0
          }
        ]
      ]),
      allScores: new Map([
        [
          'player-1',
          [
            {
              attrScore: undefined,
              hasAttr: false,
              hasStat: false,
              role: 'GK',
              statScore: undefined,
              totalScore: 0
            }
          ]
        ]
      ]),
      calculatedScores
    });

    expect(calculatedScores[0]).toMatchObject({
      attrScore: undefined,
      bestRoleAttr: undefined,
      bestRoleStat: undefined,
      statScore: undefined,
      totalScore: 0
    });
  });
});
