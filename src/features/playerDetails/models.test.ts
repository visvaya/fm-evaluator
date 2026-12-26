// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { buildCalculatedScoreEntry } from '@/data/scorePostProcessing';

import { getPlayerDetailsModel } from './models';

function scoredRow(
  name: string,
  {
    attrScore = 0,
    attrWeight = 1,
    statScore = 0,
    statWeight = 1
  }: { attrScore?: number; attrWeight?: number; statScore?: number; statWeight?: number }
) {
  return buildCalculatedScoreEntry({
    attrDetails: [],
    attrScore,
    cleanValue: (value) => (typeof value === 'number' ? value : null),
    club: '-',
    coeffKeys: ['Acc'],
    filters: {},
    isLow: false,
    league: '-',
    missingAttrCount: attrWeight > 0 ? 0 : 1,
    missingStatCount: statWeight > 0 ? 0 : 1,
    name,
    player: { Mins: 900, Name: name, UID: name },
    playerPosition: '-',
    rangeAttrCount: 0,
    rangeStatCount: 0,
    statDetails: [{}],
    statScore,
    totalAttrWeight: attrWeight,
    totalStatWeight: statWeight
  });
}

describe('getPlayerDetailsModel', () => {
  it('maps legacy player data into a rich React details model', () => {
    const model = getPlayerDetailsModel({
      age: 21,
      attrDetails: [{ isMissing: false, name: 'Acc', score: 0.17, val: 12, weight: 0.0145 }],
      attrScore: 17,
      bestRole: {
        attrRole: 'AMLR',
        role: 'MLR',
        statRole: 'AMLR',
        totalRole: 'MLR'
      },
      club: 'Odiáxere',
      filters: [{ limit: 'min: 2.54', name: 'AER A/90', passed: true, val: '6.96' }],
      foot: 'Prawa',
      league: 'AF Algarve 1ª Divisão',
      leftFootValue: 1,
      mins: 2147,
      name: 'Sanele Zwane',
      pos2Array: ['OP (P)'],
      position: 'P (P)',
      positionArray: ['P (P)', 'OP (P)'],
      rightFootValue: 5,
      scorePerValue: 1.62,
      scorePerWage: 0.74,
      statDetails: [
        {
          isLow: false,
          missing: false,
          name: 'NP-xG/90',
          score: 17,
          val: 0.23,
          weight: 1.85
        }
      ],
      statScore: 15.5,
      suggestion: 'KUP',
      totalScore: 16.2,
      uid: '65042525',
      value: 0,
      wage: 'N/D'
    });

    expect(model.name).toBe('Sanele Zwane');
    expect(model.uid).toBe('65042525');
    expect(model.roleRequirements).toHaveLength(1);
    expect(model.roleRequirements[0]).toMatchObject({
      chartValue: 6.96,
      label: 'AER A/90',
      passed: true,
      sourceKey: 'AER A/90',
      value: '6.96'
    });
    expect(model.attrRows[0]).toMatchObject({
      chartValue: 12,
      label: 'Acc',
      rawValue: '12.00',
      sourceKey: 'Acc'
    });
    expect(model.statRows[0]).toMatchObject({
      chartValue: 0.23,
      label: 'NP-xG/90',
      rawValue: '0.23',
      sourceKey: 'NP-xG/90'
    });
    expect(model.ratioCards[0]).toMatchObject({ label: 'xVal Ratio', value: '1.62x' });
  });

  it('surfaces warnings for missing attributes and low-minutes stat profiles', () => {
    const model = getPlayerDetailsModel({
      age: 18,
      attrDetails: [{ isMissing: true, name: 'Bal', score: null, val: null, weight: 0.01 }],
      attrScore: 8,
      club: 'Test Club',
      filters: [],
      isLow: true,
      league: 'Test League',
      mins: 120,
      name: 'Project Player',
      statDetails: [
        { isLow: true, missing: true, name: 'NP-xG/90', score: null, val: '-', weight: 1.1 }
      ],
      statScore: 0,
      suggestion: 'ŚLEDŹ',
      totalScore: 8,
      uid: 'p-001'
    });

    expect(model.attrWarnings.length).toBeGreaterThan(0);
    expect(model.statWarnings.length).toBeGreaterThan(0);
    expect(model.ratioCards[0].value).toBe('N/A');
    expect(model.attrRows[0].chartValue).toBeNull();
  });

  it('keeps missing scores and minutes missing and a real zero a zero', () => {
    const missing = getPlayerDetailsModel({ name: 'Imported Player', uid: 'p-002' });
    const zero = getPlayerDetailsModel({
      attrScore: 0,
      mins: 0,
      name: 'Zero Player',
      statScore: 0,
      totalScore: 0,
      uid: 'p-003'
    });

    expect(missing).toMatchObject({
      attrScore: null,
      mins: '–',
      statScore: null,
      totalScore: null
    });
    expect(zero).toMatchObject({ attrScore: 0, mins: '0', statScore: 0, totalScore: 0 });
  });

  it('shows missing attribute and statistic scores as gaps and real zeros as zero', () => {
    const attrGap = getPlayerDetailsModel(
      scoredRow('Attr gap', { attrWeight: 0, statScore: 0, statWeight: 1 })
    );
    const statGap = getPlayerDetailsModel(
      scoredRow('Stat gap', { attrScore: 0, attrWeight: 1, statWeight: 0 })
    );

    expect(attrGap).toMatchObject({ attrScore: null, statScore: 0, totalScore: 0 });
    expect(statGap).toMatchObject({ attrScore: 0, statScore: null, totalScore: 0 });
  });
});
