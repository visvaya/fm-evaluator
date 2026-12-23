// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadLeagueMappings } from '@/computing/ldcMappings';
import { ldcMappingState, ldcSettings } from '@/config/ldcConfig';
import { LdcMissingDialogs } from '@/features/ldc/LdcMissingDialogs';
import { useLdcMissingStore } from '@/features/ldc/useLdcMissingStore';
import { useLdcStore } from '@/features/ldc/useLdcStore';

import { addLeagueWithValues, mapMissingLeagues } from './ldcMissing';

const candidate = (name: string) => ({
  countryCode: 'POL',
  matchScore: null,
  matchType: 'none' as const,
  name,
  nation: 'Polska',
  normalized: name,
  suggestedMatch: null,
  suggestedRank: 2,
  suggestedStars: 2
});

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

  it('records a bulk add as one step', () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    act(() => {
      root.render(createElement(LdcMissingDialogs));
      useLdcMissingStore
        .getState()
        .openBulkAddDialog([candidate('Liga A'), candidate('Liga B')], 'Polska', 'Polska');
    });

    act(() => {
      [...container.querySelectorAll('button')]
        .find((button) => button.textContent === 'Dodaj wszystkie')
        ?.click();
    });

    expect(ldcSettings.leagues).toHaveLength(3);
    expect(useLdcStore.getState().historyIndex).toBe(1);
    act(() => root.unmount());
    container.remove();
  });
});
