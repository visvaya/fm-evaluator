// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadLeagueMappings } from '@/computing/ldcMappings';
import { ldcMappingState, ldcSettings } from '@/config/ldcConfig';
import { useLdcStore } from '@/features/ldc/useLdcStore';

import { addLeagueWithValues, mapMissingLeagues } from './ldcMissing';

const undoAndRedo = () => {
  useLdcStore.getState().undo();
  useLdcStore.getState().redo();
};

describe('ldcMissing draft history', () => {
  beforeEach(async () => {
    vi.stubGlobal('addAudit', vi.fn());
    ldcMappingState.cache = {};
    ldcSettings.leagues = [
      {
        inputScore: 100,
        ldcRaw: 1,
        multiplier: 1,
        name: 'Premier League',
        nation: 'Anglia',
        rank: 1,
        stars: 5
      }
    ];
    useLdcStore.setState({ historyIndex: -1, historyStack: [], sessionBaseline: null });
    await useLdcStore.getState().syncFromLegacy();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('keeps the mapping of an added league through undo and redo', () => {
    addLeagueWithValues('Ekstraklasa', 'Polska', 3, 2);

    undoAndRedo();

    expect(Object.values(loadLeagueMappings())).toContainEqual({
      name: 'Ekstraklasa',
      nation: 'Polska'
    });
  });

  it('records mapping missing leagues as one step', () => {
    mapMissingLeagues([{ name: 'EPL', nation: 'Anglia' }], {
      name: 'Premier League',
      nation: 'Anglia'
    });

    expect(useLdcStore.getState().historyIndex).toBe(1);
    useLdcStore.getState().undo();
    expect(loadLeagueMappings()).toEqual({});
    useLdcStore.getState().redo();
    expect(Object.keys(loadLeagueMappings())).not.toHaveLength(0);
  });
});
