// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { store as legacyTableStore } from '@/store/tableStore';
import { useTableStore } from '@/store/useTableStore';

import { getReactTableRows, requestTableSync } from './reactTableCompat';

// A money cell of an export can be a range; the import keeps its midpoint and bounds as numbers.
const imported = (name: string, low: number, high: number) => ({
  basic_transfer_value: (low + high) / 2,
  basic_transfer_value_high: high,
  basic_transfer_value_low: low,
  name,
  uid: name,
  value: `${low / 1000}K - ${high / 1000}K`
});
const importedRange = [imported('dear', 100_000, 120_000), imported('cheap', 8000, 12_000)];

describe('reactTableCompat', () => {
  beforeEach(() => {
    vi.restoreAllMocks();
    legacyTableStore.currentSort = { col: 'name', dir: 'asc' };
    legacyTableStore.filterDirty = true;
    legacyTableStore.filteredDataCache = [];

    useTableStore.setState({
      analysisReady: false,
      compatRevision: 0,
      currentSort: { col: 'totalScore', dir: 'desc' },
      data: [],
      filteredData: [],
      searchQuery: ''
    });
  });

  it('bumps compat revision and mirrors legacy sort state', () => {
    requestTableSync();

    expect(useTableStore.getState().compatRevision).toBe(1);
    expect(useTableStore.getState().currentSort).toEqual({ col: 'name', dir: 'asc' });
  });

  it('uses legacy filtered rows when analyzed scores exist', () => {
    legacyTableStore.filterDirty = false;
    legacyTableStore.filteredDataCache = [
      { club: 'Club B', league: 'Beta', name: 'Bravo', uid: '2' },
      { club: 'Club A', league: 'Alpha', name: 'Alpha', uid: '1' }
    ];
    useTableStore.setState({
      analysisReady: true,
      data: [{ uid: 'seed' }] as any[]
    });

    const rows = getReactTableRows([], 'alp');

    expect(rows).toEqual([expect.objectContaining({ name: 'Alpha', uid: '1' })]);
  });

  it('falls back to imported rows before analysis', () => {
    useTableStore.setState({
      analysisReady: false,
      data: []
    });

    const rows = getReactTableRows(
      [
        { club: 'Club B', league: 'Beta', name: 'Bravo', statScore: 71, totalScore: 72, uid: '2' },
        { club: 'Club A', league: 'Alpha', name: 'Alpha', statScore: 81, totalScore: 82, uid: '1' }
      ],
      ''
    );

    expect(rows.map((row) => row.name)).toEqual(['Alpha', 'Bravo']);
  });

  it('sorts imported money ranges by their numbers', () => {
    legacyTableStore.currentSort = { col: 'value', dir: 'asc' };

    expect(getReactTableRows(importedRange, '').map((row) => row.name)).toEqual(['cheap', 'dear']);
  });

  it('filters imported players by any position they cover', () => {
    const rows = [
      { name: 'mid', position: 'DM, M (C)', positionArray: ['DM', 'M (C)'], uid: '1' },
      { name: 'striker', position: 'ST (C)', positionArray: ['ST (C)'], uid: '2' }
    ];
    legacyTableStore.activeFilters = { position: ['M (C)'] };

    expect(getReactTableRows(rows, '').map((row) => row.name)).toEqual(['mid']);
    legacyTableStore.activeFilters = {};
  });

  it('filters imported money ranges by their bounds', () => {
    legacyTableStore.activeFilters = { value: { max: 50_000 } };

    expect(getReactTableRows(importedRange, '').map((row) => row.name)).toEqual(['cheap']);
    legacyTableStore.activeFilters = {};
  });
});
