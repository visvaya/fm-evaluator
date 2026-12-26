// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadLeagueMappings } from '@/computing/ldcMappings';
import { ldcMappingState, ldcSettings } from '@/config/ldcConfig';
import { LdcMissingDialogs } from '@/features/ldc/LdcMissingDialogs';
import { useLdcMissingStore } from '@/features/ldc/useLdcMissingStore';
import { useLdcStore } from '@/features/ldc/useLdcStore';
import { loadCatalogs } from '@/test/loadCatalogs';

import { addLeagues, addLeagueWithValues, mapMissingLeagues } from './ldcMissing';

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

const existingLeague = (name: string, rank: number) => ({
  inputScore: 0,
  ldcRaw: 0,
  multiplier: 1,
  name,
  nation: 'Anglia',
  rank,
  stars: 3
});
const addedLeague = (name: string, rank: number) => ({ name, nation: 'Polska', rank, stars: 3 });
const leagueOrder = () => ldcSettings.leagues.map((league) => `${league.rank} ${league.name}`);

const renderDialogs = (open: () => void) => {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  act(() => {
    root.render(createElement(LdcMissingDialogs));
    open();
  });

  return {
    click: (label: string) =>
      act(() => {
        [...container.querySelectorAll('button')]
          .find((button) => button.textContent === label)
          ?.click();
      }),
    close: () => {
      act(() => root.unmount());
      container.remove();
    },
    type: (selector: string, value: string) =>
      act(() => {
        const input = container.querySelector<HTMLInputElement>(selector);
        Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(
          input,
          value
        );
        input?.dispatchEvent(new Event('input', { bubbles: true }));
      })
  };
};

const undoAndRedo = () => {
  useLdcStore.getState().undo();
  useLdcStore.getState().redo();
};

describe('ldcMissing draft history', () => {
  beforeAll(() => loadCatalogs('pl'));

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

  describe('position of added leagues', () => {
    beforeEach(() => {
      ldcSettings.leagues = [
        existingLeague('A', 1),
        existingLeague('B', 2),
        existingLeague('C', 3)
      ];
    });

    it('puts an added league at the rank it was given', () => {
      addLeagueWithValues('New', 'Polska', 3, 2);

      expect(leagueOrder()).toEqual(['1 A', '2 New', '3 B', '4 C']);
    });

    it('gives each of several added leagues its rank, whatever their order', () => {
      addLeagues([addedLeague('Third', 3), addedLeague('First', 1)]);

      expect(leagueOrder()).toEqual(['1 First', '2 A', '3 Third', '4 B', '5 C']);
    });

    it('keeps leagues sharing a rank next to each other in the given order', () => {
      addLeagues([addedLeague('X', 2), addedLeague('Y', 2)]);

      expect(leagueOrder()).toEqual(['1 A', '2 X', '3 Y', '4 B', '5 C']);
    });

    it('puts ranks above the league count last, lowest rank first', () => {
      addLeagues([addedLeague('Far', 90), addedLeague('Near', 40)]);

      expect(leagueOrder()).toEqual(['1 A', '2 B', '3 C', '4 Near', '5 Far']);
    });

    it('keeps a league ranked past the list last when others are added above it', () => {
      addLeagues([addedLeague('Unmatched', 4), addedLeague('X', 1)]);

      expect(leagueOrder()).toEqual(['1 X', '2 A', '3 B', '4 C', '5 Unmatched']);
    });

    it.each(['-5', '0', '1e1', '2.9'])(
      'puts a league last when the add dialog gets %s',
      (typed) => {
        const { click, type, close } = renderDialogs(() =>
          useLdcMissingStore.getState().openAddDialog(candidate('New'))
        );

        type('input[type="number"][min="1"]', typed);
        click('Dodaj');

        expect(leagueOrder()).toEqual(['1 A', '2 B', '3 C', '4 New']);
        close();
      }
    );

    it.each(['-5', '1e1'])('puts leagues last when the bulk dialog gets %s', (typed) => {
      const { click, type, close } = renderDialogs(() =>
        useLdcMissingStore
          .getState()
          .openBulkAddDialog([candidate('X'), candidate('Y')], 'Polska', 'Polska')
      );

      type('input[placeholder="Rank"]', typed);
      click('Dodaj wszystkie');

      expect(leagueOrder()).toEqual(['1 A', '2 B', '3 C', '4 X', '5 Y']);
      close();
    });

    it('treats a rank below one as the first place', () => {
      addLeagueWithValues('New', 'Polska', 3, -5);

      expect(leagueOrder()).toEqual(['1 New', '2 A', '3 B', '4 C']);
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
