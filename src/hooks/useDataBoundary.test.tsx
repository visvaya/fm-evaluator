// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { useTableStore } from '@/store/useTableStore';

import { useDataBoundary } from './useDataBoundary';

vi.mock('../lib/analysisService', () => ({ runAnalysis: () => [] }));
vi.mock('../data/handleFiles', () => ({ handleFiles: vi.fn() }));

describe('useDataBoundary', () => {
  it('keeps the table and explains when a role ranks nobody', () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    const rows = [{ name: 'Player', statScore: 0, totalScore: 0, uid: '7' }];
    const { bootstrap } = useTableStore.getState();
    useTableStore.setState({ bootstrap: { ...bootstrap, ready: true }, data: rows });
    let run: ReturnType<typeof useDataBoundary>['runAnalysis'] | undefined;
    const Probe = () => {
      run = useDataBoundary().runAnalysis;
      return null;
    };
    const root = createRoot(document.createElement('div'));
    act(() => root.render(<Probe />));

    act(() => run?.('Default', 'GK'));

    const state = useTableStore.getState();
    expect(state.data).toEqual(rows);
    expect(state.importStatus).toMatchObject({
      kind: 'info',
      message:
        'Imported 1 player rows. Analysis for GK returned 0 rows, so the imported table is shown.'
    });
    act(() => root.unmount());
  });
});
