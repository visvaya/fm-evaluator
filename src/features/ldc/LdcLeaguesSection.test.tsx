// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ldcSettings } from '@/config/ldcConfig';

import { LdcLeaguesSection } from './LdcLeaguesSection';
import { useLdcStore } from './useLdcStore';

import type { LeagueData } from '@/config/ldcConfig';

const makeLeague = (overrides: Partial<LeagueData>): LeagueData => ({
  inputScore: 0,
  ldcRaw: 0,
  multiplier: 1,
  name: 'League',
  nation: '',
  rank: 1,
  stars: 3,
  ...overrides
});

const getInput = (selector: string): HTMLInputElement => {
  const input = document.querySelector<HTMLInputElement>(selector);
  if (!input) {
    throw new Error(`no ${selector}`);
  }

  return input;
};

const leaveField = (field: string, value: string) => {
  const selector = `input[data-field="${field}"]`;
  const input = getInput(selector);
  act(() => input.focus());
  input.value = value;
  act(() => input.blur());
  return () => getInput(selector);
};

describe('LdcLeaguesSection', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    vi.stubGlobal('addAudit', vi.fn());
    ldcSettings.leagues = [makeLeague({ id: 'ldc-ui-1', name: 'Stored' })];
    useLdcStore.setState({
      isLeaguesExpanded: true,
      leagueFilter: 'all',
      searchTerm: '',
      settings: { ...useLdcStore.getState().settings, leagues: ldcSettings.leagues }
    });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    act(() => {
      root.render(<LdcLeaguesSection />);
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
  });

  it('adds a league with an id that no stored league uses', () => {
    act(() => {
      container.querySelector<HTMLButtonElement>('#ldc-add-league-btn')?.click();
    });

    const ids = ldcSettings.leagues.map((league) => league.id);
    expect(ids).toHaveLength(2);
    expect(new Set(ids).size).toBe(2);
  });
  it('rounds typed stars to the half star that storage accepts', () => {
    const field = leaveField('stars', '3.3');

    expect(ldcSettings.leagues[0]?.stars).toBe(3.5);
    expect(field().value).toBe('3.5');
  });

  it('keeps the league name when the field is cleared', () => {
    const field = leaveField('name', '  ');

    expect(ldcSettings.leagues[0]?.name).toBe('Stored');
    expect(field().value).toBe('Stored');
  });
});
