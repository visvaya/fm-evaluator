import { describe, expect, it } from 'vitest';

import { createLeagueIdentityKey } from '@/computing/ldcMappings';
import { ldcMappingState } from '@/config/ldcConfig';
import { setPlayerRuntimeRows } from '@/lib/playerRuntimeCache';

import {
  buildRangeFilterValue,
  buildSearchFilterValue,
  getLdcMatchedDivisions,
  setSelectedValues,
  sortPositionsIntelligently,
  toggleFilterValue
} from './filterModel';

describe('filterModel', () => {
  it('normalizes search filter values and drops empty queries', () => {
    expect(buildSearchFilterValue('  Richardson ')).toBe('richardson');
    expect(buildSearchFilterValue('   ')).toBeNull();
  });

  it('builds range filter values from text inputs', () => {
    expect(buildRangeFilterValue('10', '20')).toEqual({ max: 20, min: 10 });
    expect(buildRangeFilterValue('', '5')).toEqual({ max: 5 });
    expect(buildRangeFilterValue('', '')).toBeNull();
  });

  it('toggles checkbox values without mutating the previous array', () => {
    const current = ['Legia'];

    expect(toggleFilterValue(current, 'Lech')).toEqual(['Legia', 'Lech']);
    expect(toggleFilterValue(current, 'Legia')).toEqual([]);
    expect(current).toEqual(['Legia']);
  });

  it('sets multiple visible values in and out of the selected set', () => {
    expect(setSelectedValues(['A'], ['B', 'C'], true)).toEqual(['A', 'B', 'C']);
    expect(setSelectedValues(['A', 'B', 'C'], ['B', 'C'], false)).toEqual(['A']);
  });

  it('sorts standard positions before unknown positions', () => {
    expect(sortPositionsIntelligently(['XYZ', 'ST (C)', 'GK', 'Inna/nieznana'])).toEqual([
      'GK',
      'ST (C)',
      'Inna/nieznana',
      'XYZ'
    ]);
  });

  it('matches league filter values by the rule that scores players', () => {
    setPlayerRuntimeRows([
      { 'Based In': 'POL', Division: 'Ekstraklasa' },
      { 'Based In': 'EGY', Division: 'Premier League' },
      { 'Based In': 'POL', Division: 'Alias League' },
      { 'Based In': 'POL', Division: 'Unmapped League' }
    ]);
    ldcMappingState.cache = {
      [createLeagueIdentityKey('Alias League', 'Polska')]: { name: 'Ekstraklasa', nation: 'Polska' }
    };

    const matched = getLdcMatchedDivisions({
      leagues: [
        { name: 'Ekstraklasa', nation: 'Polska' },
        { name: 'Premier League', nation: 'Anglia' }
      ]
    });

    expect([...matched]).toEqual(['Ekstraklasa', 'Alias League']);
  });
});
