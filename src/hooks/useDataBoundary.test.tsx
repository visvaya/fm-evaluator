// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { useTableStore } from '@/store/useTableStore';

import { handleFiles } from '../data/handleFiles';

import { useDataBoundary } from './useDataBoundary';

const { bootstrap: appBootstrap } = vi.hoisted(() => {
  let finish!: () => void;
  const done = new Promise<void>((resolve) => {
    finish = resolve;
  });
  return { bootstrap: { done, finish: () => finish() } };
});

vi.mock('@/lib/legacyBootstrap', () => ({
  initializeLegacyBootstrap: () => appBootstrap.done
}));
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

  it('imports a file that arrives during the bootstrap once the bootstrap ends', async () => {
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    useTableStore.setState({ bootstrap: { error: null, ready: false } });
    let processFiles: ReturnType<typeof useDataBoundary>['processFiles'] | undefined;
    const Probe = () => {
      processFiles = useDataBoundary().processFiles;
      return null;
    };
    const root = createRoot(document.createElement('div'));
    act(() => root.render(<Probe />));
    const file = new File(['<table></table>'], 'stats.html');

    let run: Promise<void> | undefined;
    await act(async () => {
      run = processFiles?.([file]);
      await Promise.resolve();
    });

    expect(handleFiles).not.toHaveBeenCalled();
    expect(useTableStore.getState().importStatus.kind).toBe('processing');

    await act(async () => {
      appBootstrap.finish();
      await run;
    });

    expect(handleFiles).toHaveBeenCalledExactlyOnceWith([file]);
    act(() => root.unmount());
  });
});
