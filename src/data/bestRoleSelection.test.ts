import { describe, expect, it } from 'vitest';

import { buildPlayerBestRoleDetails, normalizeRoleScoresMap } from './bestRoleSelection';

describe('bestRoleSelection', () => {
  it('normalizes each role independently so the best player per role reaches 20', () => {
    const roleScoresMap = new Map([
      [
        'player-1',
        [
          { attrScore: 6, hasAttr: true, hasStat: true, role: 'DC', statScore: 2, totalScore: 10 },
          { attrScore: 4, hasAttr: true, hasStat: true, role: 'DM', statScore: 1, totalScore: 8 }
        ]
      ],
      [
        'player-2',
        [
          { attrScore: 10, hasAttr: true, hasStat: true, role: 'DC', statScore: 6, totalScore: 30 },
          { attrScore: 8, hasAttr: true, hasStat: true, role: 'DM', statScore: 5, totalScore: 20 }
        ]
      ]
    ]);

    normalizeRoleScoresMap({
      normalizeAttr: true,
      normalizeStat: true,
      normalizeTotal: true,
      roleScoresMap
    });

    // DC role: player-2 is best → 20; player-1 scales within DC bounds
    expect(roleScoresMap.get('player-2')?.[0]).toEqual({
      attrScore: 20,
      hasAttr: true,
      hasStat: true,
      role: 'DC',
      statScore: 20,
      totalScore: 20
    });
    expect(roleScoresMap.get('player-1')?.[0]).toEqual({
      attrScore: 0,
      hasAttr: true,
      hasStat: true,
      role: 'DC',
      statScore: 0,
      totalScore: 0
    });

    // DM role: player-2 is best → 20; player-1 scales within DM bounds (independent of DC)
    expect(roleScoresMap.get('player-2')?.[1]).toEqual({
      attrScore: 20,
      hasAttr: true,
      hasStat: true,
      role: 'DM',
      statScore: 20,
      totalScore: 20
    });
    expect(roleScoresMap.get('player-1')?.[1]).toEqual({
      attrScore: 0,
      hasAttr: true,
      hasStat: true,
      role: 'DM',
      statScore: 0,
      totalScore: 0
    });
  });

  it('recomputes total score from normalized stat and attr scores when total normalization is disabled', () => {
    const roleScoresMap = new Map([
      [
        'player-1',
        [{ attrScore: 10, hasAttr: true, hasStat: true, role: 'DC', statScore: 0, totalScore: 50 }]
      ],
      [
        'player-2',
        [{ attrScore: 20, hasAttr: true, hasStat: true, role: 'DC', statScore: 20, totalScore: 70 }]
      ]
    ]);

    normalizeRoleScoresMap({
      normalizeAttr: true,
      normalizeStat: true,
      normalizeTotal: false,
      roleScoresMap
    });

    // player-2 is best in DC → gets 20/20, total = avg(20, 20) = 20
    expect(roleScoresMap.get('player-2')?.[0]).toEqual({
      attrScore: 20,
      hasAttr: true,
      hasStat: true,
      role: 'DC',
      statScore: 20,
      totalScore: 20
    });
    // player-1: attr=(10-10)/(20-10)*20=0, stat=(0-0)/(20-0)*20=0, total=avg(0,0)=0
    expect(roleScoresMap.get('player-1')?.[0]).toEqual({
      attrScore: 0,
      hasAttr: true,
      hasStat: true,
      role: 'DC',
      statScore: 0,
      totalScore: 0
    });
  });

  it('does not average in a part the player has no score for', () => {
    const roleScoresMap = new Map([
      [
        'a',
        [
          {
            attrScore: 16,
            hasAttr: true,
            hasStat: false,
            role: 'DC',
            statScore: undefined,
            totalScore: 16
          }
        ]
      ],
      [
        'b',
        [{ attrScore: 8, hasAttr: true, hasStat: true, role: 'DC', statScore: 10, totalScore: 9 }]
      ]
    ]);

    normalizeRoleScoresMap({
      normalizeAttr: true,
      normalizeStat: false,
      normalizeTotal: false,
      roleScoresMap
    });

    expect(roleScoresMap.get('a')?.[0]?.totalScore).toBe(20);
  });

  it('builds best-role details with tied roles', () => {
    const playerBestRoles = buildPlayerBestRoleDetails(
      new Map([
        [
          'player-1',
          [
            { attrScore: 9, hasAttr: true, hasStat: true, role: 'MC', statScore: 7, totalScore: 8 },
            {
              attrScore: 8,
              hasAttr: true,
              hasStat: true,
              role: 'DC',
              statScore: 9,
              totalScore: 10
            },
            { attrScore: 7, hasAttr: true, hasStat: true, role: 'DM', statScore: 9, totalScore: 10 }
          ]
        ],
        [
          'player-2',
          [
            {
              attrScore: 6,
              hasAttr: true,
              hasStat: true,
              role: 'DC',
              statScore: 8,
              totalScore: 11
            },
            { attrScore: 5, hasAttr: true, hasStat: true, role: 'DM', statScore: 6, totalScore: 7 }
          ]
        ]
      ])
    );

    expect(playerBestRoles.get('player-1')).toEqual({
      attrRole: 'MC',
      attrScore: 9,
      primaryRoleScore: {
        attrScore: 8,
        hasAttr: true,
        hasStat: true,
        role: 'DC',
        statScore: 9,
        totalScore: 10
      },
      role: 'DC/DM',
      statRole: 'DC/DM',
      statScore: 9,
      totalRole: 'DC/DM',
      totalScore: 10
    });
    expect(playerBestRoles.get('player-2')).toEqual({
      attrRole: 'DC',
      attrScore: 6,
      primaryRoleScore: {
        attrScore: 6,
        hasAttr: true,
        hasStat: true,
        role: 'DC',
        statScore: 8,
        totalScore: 11
      },
      role: 'DC',
      statRole: 'DC',
      statScore: 8,
      totalRole: 'DC',
      totalScore: 11
    });
  });

  it('keeps a missing attribute score out of normalization bounds', () => {
    const roleScoresMap = new Map([
      [
        'a',
        [{ attrScore: 10, hasAttr: true, hasStat: true, role: 'DC', statScore: 10, totalScore: 10 }]
      ],
      [
        'b',
        [
          {
            attrScore: undefined,
            hasAttr: false,
            hasStat: true,
            role: 'DC',
            statScore: 10,
            totalScore: 10
          }
        ]
      ],
      [
        'c',
        [{ attrScore: 15, hasAttr: true, hasStat: true, role: 'DC', statScore: 20, totalScore: 15 }]
      ]
    ]);

    normalizeRoleScoresMap({
      normalizeAttr: true,
      normalizeStat: false,
      normalizeTotal: false,
      roleScoresMap
    });

    expect(roleScoresMap.get('a')?.[0]?.attrScore).toBe(0);
    expect(roleScoresMap.get('b')?.[0]?.attrScore).toBeUndefined();
    expect(roleScoresMap.get('c')?.[0]?.attrScore).toBe(20);
  });

  it('keeps a missing statistic score out of normalization bounds', () => {
    const roleScoresMap = new Map([
      [
        'a',
        [{ attrScore: 10, hasAttr: true, hasStat: true, role: 'DC', statScore: 10, totalScore: 10 }]
      ],
      [
        'b',
        [
          {
            attrScore: 10,
            hasAttr: true,
            hasStat: false,
            role: 'DC',
            statScore: undefined,
            totalScore: 10
          }
        ]
      ],
      [
        'c',
        [{ attrScore: 10, hasAttr: true, hasStat: true, role: 'DC', statScore: 15, totalScore: 15 }]
      ]
    ]);

    normalizeRoleScoresMap({
      normalizeAttr: false,
      normalizeStat: true,
      normalizeTotal: false,
      roleScoresMap
    });

    expect(roleScoresMap.get('a')?.[0]?.statScore).toBe(0);
    expect(roleScoresMap.get('b')?.[0]?.statScore).toBeUndefined();
    expect(roleScoresMap.get('c')?.[0]?.statScore).toBe(20);
  });

  it('names no best attribute or statistic role when no role has that score', () => {
    const playerBestRoles = buildPlayerBestRoleDetails(
      new Map([
        [
          'player-1',
          [
            {
              attrScore: undefined,
              hasAttr: false,
              hasStat: false,
              role: 'DC',
              statScore: undefined,
              totalScore: 0
            },
            {
              attrScore: undefined,
              hasAttr: false,
              hasStat: false,
              role: 'DM',
              statScore: undefined,
              totalScore: 0
            }
          ]
        ]
      ])
    );

    expect(playerBestRoles.get('player-1')).toMatchObject({
      attrRole: undefined,
      attrScore: undefined,
      role: 'DC/DM',
      statRole: undefined,
      statScore: undefined,
      totalRole: 'DC/DM',
      totalScore: 0
    });
  });

  it('ties only roles that actually have the score', () => {
    const playerBestRoles = buildPlayerBestRoleDetails(
      new Map([
        [
          'player-1',
          [
            {
              attrScore: undefined,
              hasAttr: false,
              hasStat: true,
              role: 'DC',
              statScore: 10,
              totalScore: 10
            },
            {
              attrScore: 0,
              hasAttr: true,
              hasStat: true,
              role: 'DM',
              statScore: 10,
              totalScore: 10
            },
            {
              attrScore: 0,
              hasAttr: true,
              hasStat: false,
              role: 'MC',
              statScore: undefined,
              totalScore: 0
            }
          ]
        ]
      ])
    );

    expect(playerBestRoles.get('player-1')).toMatchObject({
      attrRole: 'DM/MC',
      attrScore: 0,
      statRole: 'DC/DM',
      statScore: 10
    });
  });
});
