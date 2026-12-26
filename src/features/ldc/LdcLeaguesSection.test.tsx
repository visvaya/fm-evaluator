// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import { ldcSettings } from '@/config/ldcConfig';
import { setLocale } from '@/i18n';
import { loadCatalogs } from '@/test/loadCatalogs';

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

const threeLeagues = (selected: string[] = []) => {
  ldcSettings.leagues = ['A', 'B', 'C'].map((league, index) =>
    makeLeague({ id: `ldc-ui-${league}`, name: league, rank: index + 1 })
  );
  act(() => {
    useLdcStore.setState({
      selectedLeagueIds: selected.map((league) => `ldc-ui-${league}`),
      settings: { ...useLdcStore.getState().settings, leagues: ldcSettings.leagues }
    });
  });
};
const leagueNames = () => ldcSettings.leagues.map((league) => league.name);

describe('LdcLeaguesSection', () => {
  beforeAll(() => loadCatalogs('pl'));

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

  afterEach(async () => {
    act(() => {
      root.unmount();
    });
    // The assertions read Polish; a test that switches the language must not leak it.
    await setLocale('pl');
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

  it('follows a language switch in the country warning', async () => {
    const field = leaveField('nation', 'Atlantis');

    await act(() => setLocale('en'));

    expect(field().title).toBe('This country is not on the LDC league list yet');
  });

  it('keeps the league name when the field is cleared', () => {
    const field = leaveField('name', '  ');

    expect(ldcSettings.leagues[0]?.name).toBe('Stored');
    expect(field().value).toBe('Stored');
  });

  it.each([
    ['a row button', 'button[title="Przenieś w dół"]'],
    ['the bulk button', '#ldc-bulk-move-down']
  ])('moves a league down with %s', (_label, selector) => {
    ldcSettings.leagues = [
      makeLeague({ id: 'ldc-ui-1', name: 'First', rank: 1 }),
      makeLeague({ id: 'ldc-ui-2', name: 'Second', rank: 2 })
    ];
    act(() => {
      useLdcStore.setState({
        selectedLeagueIds: ['ldc-ui-1'],
        settings: { ...useLdcStore.getState().settings, leagues: ldcSettings.leagues }
      });
    });

    act(() => {
      container.querySelector<HTMLButtonElement>(selector)?.click();
    });

    expect(ldcSettings.leagues.map((league) => [league.name, league.rank])).toEqual([
      ['Second', 1],
      ['First', 2]
    ]);
  });

  it.each([
    ['down', 'A', '3', ['B', 'C', 'A']],
    ['up', 'C', '1', ['C', 'A', 'B']],
    ['one place down', 'A', '2', ['B', 'A', 'C']],
    ['past the end', 'A', '99', ['B', 'C', 'A']],
    ['to a rank below one, which is ignored', 'B', '0', ['A', 'B', 'C']]
  ])('moves a league %s when its rank is typed', (_label, name, typed, expected) => {
    threeLeagues();
    const input = getInput(`input[data-field="rank"][data-row-id="ldc-ui-${name}"]`);

    act(() => input.focus());
    input.value = typed;
    act(() => input.blur());

    expect(ldcSettings.leagues.map((league) => [league.name, league.rank])).toEqual(
      expected.map((league, index) => [league, index + 1])
    );
  });

  it.each([
    ['down', ['A'], '3', ['B', 'C', 'A']],
    ['up', ['C'], '1', ['C', 'A', 'B']],
    ['past the end', ['A'], '99', ['B', 'C', 'A']],
    ['together', ['A', 'B'], '2', ['C', 'A', 'B']]
  ])('moves selected leagues %s to the rank set in bulk', (_label, selected, typed, expected) => {
    threeLeagues(selected);
    vi.stubGlobal('prompt', () => typed);

    act(() => {
      container.querySelector<HTMLButtonElement>('#ldc-bulk-change-rank')?.click();
    });

    expect(ldcSettings.leagues.map((league) => [league.name, league.rank])).toEqual(
      expected.map((league, index) => [league, index + 1])
    );
  });

  it.each([
    ['past the end on the last league', 'C', '99', '3'],
    ['below one', 'B', '0', '2'],
    ['with a fraction', 'A', '2.9', '1'],
    ['in exponent form', 'A', '1e1', '1']
  ])('shows the stored rank again after one %s', (_label, name, typed, shown) => {
    threeLeagues();
    const selector = `input[data-field="rank"][data-row-id="ldc-ui-${name}"]`;
    const input = getInput(selector);

    act(() => input.focus());
    input.value = typed;
    act(() => input.blur());

    expect(leagueNames()).toEqual(['A', 'B', 'C']);
    expect(getInput(selector).value).toBe(shown);
  });

  it.each(['2.9', '3abc', '1e1'])('ignores %s as a bulk rank', (typed) => {
    threeLeagues(['A']);
    vi.stubGlobal('prompt', () => typed);

    act(() => {
      container.querySelector<HTMLButtonElement>('#ldc-bulk-change-rank')?.click();
    });

    expect(leagueNames()).toEqual(['A', 'B', 'C']);
  });
});
