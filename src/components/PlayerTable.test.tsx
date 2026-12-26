// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { buildCalculatedScoreEntry } from '@/data/scorePostProcessing';
import { store as legacyTableStore } from '@/store/tableStore';
import { useTableStore } from '@/store/useTableStore';

import PlayerTable from './PlayerTable';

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

describe('PlayerTable empty states', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    legacyTableStore.activeFilters = {};
    useTableStore.setState({ analysisReady: false, data: [], filteredData: [] });
  });

  it('says that no data is loaded without rows', () => {
    act(() => {
      root.render(createElement(PlayerTable));
    });

    expect(container.textContent).toContain('no_data_loaded');
  });

  it('says that the filters match nobody and keeps the table', () => {
    legacyTableStore.activeFilters = { name: 'nobody' };
    useTableStore.setState({ data: [{ name: 'Kowalski', statScore: 0, totalScore: 0, uid: '1' }] });

    act(() => {
      root.render(createElement(PlayerTable));
    });

    expect(container.textContent).toContain('no_data_filters');
    expect(container.textContent).not.toContain('no_data_loaded');
    expect(container.querySelector('#clear-all-filters')).not.toBeNull();
  });

  it('shows a gap, not a zero, in the cell of a score the row does not have', () => {
    useTableStore.setState({
      analysisReady: true,
      data: [{ name: 'Kowalski', statScore: 0, uid: '1' }]
    });

    act(() => {
      root.render(createElement(PlayerTable));
    });

    const cells = [...container.querySelectorAll('tbody td')].map((cell) => cell.textContent);
    expect(cells.filter((text) => text === '0.0')).toHaveLength(1);
    expect(cells).not.toContain('');
  });

  it.each([
    {
      gapColumn: 'attrScore',
      attrWeight: 0,
      label: 'attribute score gap with a real zero statistic score',
      statWeight: 1,
      zeroColumn: 'statScore'
    },
    {
      gapColumn: 'statScore',
      attrWeight: 1,
      label: 'statistic score gap with a real zero attribute score',
      statWeight: 0,
      zeroColumn: 'attrScore'
    }
  ] as const)('shows a gap for a $label', ({ attrWeight, gapColumn, statWeight, zeroColumn }) => {
    legacyTableStore.filterDirty = true;
    legacyTableStore.filteredDataCache = [];
    useTableStore.setState({
      analysisReady: true,
      data: [scoredRow('Kowalski', { attrWeight, statWeight })]
    });

    act(() => {
      root.render(createElement(PlayerTable));
    });

    const gapCell = container.querySelector(`td[data-col-id="${gapColumn}"]`)?.textContent;
    const zeroCell = container.querySelector(`td[data-col-id="${zeroColumn}"]`)?.textContent;
    expect(gapCell).toContain('–');
    expect(gapCell).not.toContain('0.0');
    expect(zeroCell).toContain('0.0');
  });
});
