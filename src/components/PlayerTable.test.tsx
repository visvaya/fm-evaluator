// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { store as legacyTableStore } from '@/store/tableStore';
import { useTableStore } from '@/store/useTableStore';

import PlayerTable from './PlayerTable';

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
    useTableStore.setState({ data: [], filteredData: [] });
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
});
