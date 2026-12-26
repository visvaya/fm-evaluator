import { describe, expect, it } from 'vitest';

import { ensureRoleDistributions, type FilterDistribution } from './roleDistributions';

import type { StatDistribution } from './computeStatScore';

function cleanValue(value: unknown) {
  if (value === null || value === undefined || value === '' || value === '-') {
    return null;
  }

  if (typeof value === 'number') {
    return value;
  }

  const parsed = Number(value);
  return Number.isNaN(parsed) ? value : parsed;
}

function strikerShots(rate: number, shots: number) {
  return { Position: 'STC', 'ShT %': rate, Shots: shots };
}

describe('ensureRoleDistributions', () => {
  it('builds and caches stat and filter distributions for a role', () => {
    const statDistributionCache = new Map<string, Record<string, StatDistribution>>();
    const filterDistributionCache = new Map<string, Record<string, FilterDistribution>>();
    const mergedData = [
      {
        Position: 'STC',
        'NP-xG/90': '0.10',
        'Pas %': '70.00',
        'Shot/90': '1.20',
        'Poss Lost/90': '9.00'
      },
      {
        Position: 'STC',
        'NP-xG/90': '0.30',
        'Pas %': '80.00',
        'Shot/90': '1.60',
        'Poss Lost/90': '7.00'
      },
      {
        Position: 'GK',
        'NP-xG/90': '0.01',
        'Pas %': '65.00',
        'Shot/90': '0.00',
        'Poss Lost/90': '4.00'
      }
    ];

    const result = ensureRoleDistributions({
      cleanValue,
      filterDistributionCache,
      keyStats: ['NP-xG/90', 'Pas %'],
      mergedData,
      role: 'STC',
      statDistributionCache,
      threshold: null
    });

    expect(result.statDist['NP-xG/90']).toEqual(
      expect.objectContaining({
        iqr: expect.any(Number) as unknown,
        median: expect.any(Number) as unknown
      })
    );
    expect(result.filterDist?.['Shot/90']).toEqual({
      max: 1.6,
      min: 1.2,
      values: [1.2, 1.6]
    });
    expect(statDistributionCache.get('STC')).toBe(result.statDist);
    expect(filterDistributionCache.get('STC')).toBe(result.filterDist);
  });

  it('reuses existing cached distributions', () => {
    const statDist = { foo: { median: 1 } };
    const filterDist = { bar: { max: 2, min: 1, values: [1, 2] } };
    const statDistributionCache = new Map([['STC', statDist]]);
    const filterDistributionCache = new Map([['STC', filterDist]]);

    const result = ensureRoleDistributions({
      cleanValue,
      filterDistributionCache,
      keyStats: ['NP-xG/90'],
      mergedData: [{ Position: 'STC', 'NP-xG/90': '0.20' }],
      role: 'STC',
      statDistributionCache,
      threshold: null
    });

    expect(result.statDist).toBe(statDist);
    expect(result.filterDist).toBe(filterDist);
  });

  it('leaves players below the minutes threshold out of the distributions', () => {
    const result = ensureRoleDistributions({
      cleanValue,
      filterDistributionCache: new Map<string, Record<string, FilterDistribution>>(),
      keyStats: ['Shot/90'],
      mergedData: [
        { Position: 'STC', Mins: 900, 'Shot/90': 1 },
        { Position: 'STC', Mins: 900, 'Shot/90': 2 },
        { Position: 'STC', Mins: 10, 'Shot/90': 30 }
      ],
      role: 'STC',
      statDistributionCache: new Map(),
      threshold: 450
    });

    expect(result.statDist).toMatchObject({ 'Shot/90': { median: 2 } });
    expect(result.filterDist).toMatchObject({ 'Shot/90': { values: [1, 2] } });
  });

  it('leaves a rate without attempts out of the distributions, as scoring does', () => {
    const statDistributionCache = new Map<string, Record<string, StatDistribution>>();
    const result = ensureRoleDistributions({
      cleanValue,
      filterDistributionCache: new Map<string, Record<string, FilterDistribution>>(),
      keyStats: ['ShT %'],
      mergedData: [
        strikerShots(0, 0),
        strikerShots(0, 0),
        strikerShots(40, 10),
        strikerShots(60, 10)
      ],
      role: 'STC',
      statDistributionCache,
      threshold: null
    });

    expect(statDistributionCache.get('STC')).toEqual({ 'ShT %': { iqr: 20, median: 60 } });
    expect(result.filterDist).toMatchObject({ 'ShT %': { values: [40, 60] } });
  });
});
