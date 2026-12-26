// @vitest-environment jsdom
import { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/ui/ldcModalHelpers', () => ({
  showAlertModal: vi.fn(),
  showConfirmModal: vi.fn((_title: string, _text: string, onConfirm: () => void) => onConfirm())
}));
vi.mock('@/ui/ldcMissing', () => ({
  addLeagues: vi.fn(),
  addLeagueWithValues: vi.fn(),
  checkMissingLeagues: vi.fn(),
  detectMissingLeagues: vi.fn(() => [])
}));

import { ldcSettings } from '@/config/ldcConfig';
import { useLdcMissingStore } from '@/features/ldc/useLdcMissingStore';
import { setLocale } from '@/i18n';
import { loadCatalogs } from '@/test/loadCatalogs';
import { addLeagues, checkMissingLeagues, detectMissingLeagues } from '@/ui/ldcMissing';

import { LdcMissingDialogs } from './LdcMissingDialogs';
import { LdcMissingPanel, LdcMissingPanelTrigger } from './LdcMissingPanel';

const sampleState = {
  groups: [
    {
      country: 'Polska',
      displayName: 'Polska',
      key: 'country-Polska',
      leagues: [
        {
          countryCode: 'POL',
          matchScore: null,
          matchType: 'none',
          name: 'Liga A',
          nation: 'Polska',
          normalized: 'Liga A',
          suggestedMatch: null,
          suggestedRank: 1,
          suggestedStars: 2.5
        }
      ],
      subGroups: [
        {
          country: 'Polska',
          displayName: 'Inne',
          key: 'other|Polska',
          leagues: [
            {
              countryCode: 'POL',
              matchScore: null,
              matchType: 'none',
              name: 'Liga A',
              nation: 'Polska',
              normalized: 'Liga A',
              suggestedMatch: null,
              suggestedRank: 1,
              suggestedStars: 2.5
            }
          ],
          normalizedName: null
        }
      ]
    }
  ],
  missingLeagues: [
    {
      countryCode: 'POL',
      matchScore: null,
      matchType: 'none',
      name: 'Liga A',
      nation: 'Polska',
      normalized: 'Liga A',
      suggestedMatch: null,
      suggestedRank: 1,
      suggestedStars: 2.5
    }
  ]
};

describe('LdcMissingPanel', () => {
  beforeAll(() => loadCatalogs('pl'));

  let container: HTMLDivElement;
  let root: Root;
  let scrollIntoView: ReturnType<typeof vi.fn<(arg?: boolean | ScrollIntoViewOptions) => void>>;

  beforeEach(() => {
    vi.useFakeTimers();
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    scrollIntoView = vi.fn<(arg?: boolean | ScrollIntoViewOptions) => void>();
    Element.prototype.scrollIntoView = scrollIntoView;
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({ matches: false, media: query }))
    );
    useLdcMissingStore.setState({
      groups: sampleState.groups,
      hasCheckedMissingLeagues: false,
      isPanelVisible: false,
      isRechecking: false,
      missingLeagues: sampleState.missingLeagues,
      recheckSummary: null,
      selectedLeagueNames: []
    });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    act(() => {
      root.unmount();
    });
    // The assertions read Polish; a test that switches the language must not leak it.
    await setLocale('pl');
    container.remove();
    vi.useRealTimers();
    vi.clearAllMocks();
  });

  it('shows the panel from the CTA and updates selection count', () => {
    act(() => {
      root.render(
        <>
          <LdcMissingPanelTrigger />
          <LdcMissingPanel />
        </>
      );
    });

    const showButton = container.querySelector<HTMLButtonElement>('#ldc-show-missing-btn');
    expect(showButton?.textContent).toContain('Brakujące ligi');

    act(() => {
      showButton?.click();
    });

    expect(checkMissingLeagues).toHaveBeenCalledTimes(1);
    expect(useLdcMissingStore.getState().isPanelVisible).toBe(true);

    const countryToggle = container.querySelector<HTMLInputElement>('.ldc-country-checkbox');
    act(() => {
      countryToggle?.click();
    });

    expect(container.querySelector('#ldc-selected-count')?.textContent).toContain('1 zaznaczona');
    expect(container.querySelector('#ldc-add-selected-btn')?.className.includes('hidden')).toBe(
      false
    );
  });

  it('adds leagues without a suggestion with the default stars', () => {
    ldcSettings.leagues = [
      {
        inputScore: 0,
        ldcRaw: 0,
        multiplier: 1,
        name: 'Last League',
        nation: 'Polska',
        rank: 1,
        stars: 1.5
      }
    ];
    useLdcMissingStore.setState({
      isPanelVisible: true,
      missingLeagues: sampleState.missingLeagues.map((league) => ({
        ...league,
        suggestedStars: null
      }))
    });

    act(() => {
      root.render(<LdcMissingPanel />);
    });
    act(() => {
      container.querySelector<HTMLButtonElement>('#ldc-add-missing-btn')?.click();
    });

    expect(addLeagues).toHaveBeenCalledWith([expect.objectContaining({ stars: 1.5 })]);
    ldcSettings.leagues = [];
  });

  it('expands country and subgroup sections when clicking their text buttons', () => {
    useLdcMissingStore.setState({
      groups: [
        {
          country: 'Portugalia',
          displayName: 'Portugalia',
          key: 'country-Portugalia',
          leagues: [
            {
              countryCode: 'POR',
              matchScore: null,
              matchType: 'normalized',
              name: 'AF Aveiro Campeonato Sabseg',
              nation: 'Portugalia',
              normalized: 'Divisões Regionais',
              suggestedMatch: {
                name: 'Divisões Regionais',
                nation: 'Portugalia',
                rank: 18,
                stars: 0.5
              },
              suggestedRank: 18,
              suggestedStars: 0.5
            }
          ],
          subGroups: [
            {
              country: 'Portugalia',
              displayName: 'Divisões Regionais',
              key: 'divisoes|Portugalia',
              leagues: [
                {
                  countryCode: 'POR',
                  matchScore: null,
                  matchType: 'normalized',
                  name: 'AF Aveiro Campeonato Sabseg',
                  nation: 'Portugalia',
                  normalized: 'Divisões Regionais',
                  suggestedMatch: {
                    name: 'Divisões Regionais',
                    nation: 'Portugalia',
                    rank: 18,
                    stars: 0.5
                  },
                  suggestedRank: 18,
                  suggestedStars: 0.5
                }
              ],
              normalizedName: 'Divisões Regionais'
            }
          ]
        }
      ],
      hasCheckedMissingLeagues: true,
      isPanelVisible: true,
      isRechecking: false,
      missingLeagues: [
        {
          countryCode: 'POR',
          matchScore: null,
          matchType: 'normalized',
          name: 'AF Aveiro Campeonato Sabseg',
          nation: 'Portugalia',
          normalized: 'Divisões Regionais',
          suggestedMatch: {
            name: 'Divisões Regionais',
            nation: 'Portugalia',
            rank: 18,
            stars: 0.5
          },
          suggestedRank: 18,
          suggestedStars: 0.5
        }
      ],
      recheckSummary: null,
      selectedLeagueNames: []
    });

    act(() => {
      root.render(
        <>
          <LdcMissingPanelTrigger />
          <LdcMissingPanel />
        </>
      );
    });

    expect(container.textContent).not.toContain('Divisões Regionais');

    const countryToggleButtons = [...container.querySelectorAll<HTMLButtonElement>('button')];
    const countryButton = countryToggleButtons.find((button) =>
      button.textContent?.includes('Portugalia')
    );

    act(() => {
      countryButton?.click();
    });

    expect(container.textContent).toContain('Divisões Regionais');
    expect(useLdcMissingStore.getState().selectedLeagueNames).toEqual([]);

    const subgroupButton = [...container.querySelectorAll<HTMLButtonElement>('button')].find(
      (button) => button.textContent?.includes('Divisões Regionais')
    );

    act(() => {
      subgroupButton?.click();
    });

    expect(container.textContent).toContain('AF Aveiro Campeonato Sabseg');
  });

  it('shows a calm success state when missing leagues were checked and none remain', () => {
    useLdcMissingStore.setState({
      groups: [],
      hasCheckedMissingLeagues: true,
      isPanelVisible: true,
      isRechecking: false,
      missingLeagues: [],
      recheckSummary: null,
      selectedLeagueNames: []
    });

    act(() => {
      root.render(
        <>
          <LdcMissingPanelTrigger />
          <LdcMissingPanel />
        </>
      );
    });

    expect(container.querySelector('#ldc-show-missing-btn')?.textContent).toContain(
      'Brakujące ligi'
    );
    expect(container.textContent).toContain('Nie wykryto brakujących lig');
  });

  const showGroupWithoutCountry = (country: string) => {
    const leagues = sampleState.missingLeagues
      .slice(0, 1)
      .map((sample) => ({ ...sample, nation: '' }));
    useLdcMissingStore.setState({
      activeDialog: null,
      groups: [{ country, displayName: country, key: country, leagues, subGroups: [] }],
      hasCheckedMissingLeagues: true,
      isPanelVisible: true,
      missingLeagues: leagues
    });
    act(() => {
      root.render(
        <>
          <LdcMissingPanel />
          <LdcMissingDialogs />
        </>
      );
    });
  };

  it('leaves the country empty when a group without one is added in bulk', () => {
    showGroupWithoutCountry('Inne');

    act(() => {
      container.querySelector<HTMLButtonElement>('.ldc-group-add-btn')?.click();
    });

    const name = [...container.querySelectorAll('span.font-mono')].find(
      (cell) => cell.textContent === 'Liga A'
    );
    expect(name?.parentElement?.querySelector('input')?.value).toBe('');
  });

  it.each([
    ['Inne', 'Other'],
    ['Nieznany kraj', 'Unknown country']
  ])('words the catch-all group %s in English', async (country, label) => {
    await act(() => setLocale('en'));
    showGroupWithoutCountry(country);

    expect(container.querySelector('#ldc-missing-leagues-list')?.textContent).toContain(label);
  });

  it('follows a language switch in the recheck summary', async () => {
    vi.mocked(detectMissingLeagues)
      .mockReturnValueOnce(sampleState.missingLeagues)
      .mockReturnValueOnce([]);
    act(() => {
      root.render(<LdcMissingPanel />);
      useLdcMissingStore.getState().showPanel();
    });
    act(() => {
      container.querySelector<HTMLButtonElement>('#ldc-recheck-missing-btn')?.click();
      vi.advanceTimersByTime(100);
    });

    await act(() => setLocale('en'));

    expect(container.querySelector('#ldc-recheck-result')?.textContent).toContain(
      'All leagues have been added'
    );
  });

  it('runs recheck through the compat wrapper and shows a summary', () => {
    vi.mocked(detectMissingLeagues)
      .mockReturnValueOnce(sampleState.missingLeagues)
      .mockReturnValueOnce([]);

    act(() => {
      root.render(
        <>
          <LdcMissingPanelTrigger />
          <LdcMissingPanel />
        </>
      );
      useLdcMissingStore.getState().showPanel();
    });

    const recheckButton = container.querySelector<HTMLButtonElement>('#ldc-recheck-missing-btn');
    act(() => {
      recheckButton?.click();
      vi.advanceTimersByTime(100);
    });

    expect(checkMissingLeagues).toHaveBeenCalledTimes(1);
    expect(container.querySelector('#ldc-recheck-result')?.textContent).toContain(
      'Wszystkie ligi zostały dodane'
    );
    expect(scrollIntoView).toHaveBeenCalledWith({
      behavior: 'smooth',
      block: 'nearest'
    });
  });

  it('scrolls without animation when the user prefers reduced motion', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn((query: string) => ({
        matches: query === '(prefers-reduced-motion: reduce)',
        media: query
      }))
    );
    vi.mocked(detectMissingLeagues)
      .mockReturnValueOnce(sampleState.missingLeagues)
      .mockReturnValueOnce([]);

    act(() => {
      root.render(<LdcMissingPanel />);
      useLdcMissingStore.getState().showPanel();
    });
    act(() => {
      container.querySelector<HTMLButtonElement>('#ldc-recheck-missing-btn')?.click();
      vi.advanceTimersByTime(100);
    });

    expect(scrollIntoView).toHaveBeenCalledWith({
      behavior: 'auto',
      block: 'nearest'
    });
  });
});
