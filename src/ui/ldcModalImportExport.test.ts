// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadLeagueMappings, saveLeagueMappings } from '@/computing/ldcMappings';
import { DEFAULT_LDC_SETTINGS, ldcMappingState, ldcSettings } from '@/config/ldcConfig';

import {
  exportLdcMappingsAction,
  exportLdcSettingsAction,
  importLdcMappingsFileAction,
  importLdcSettingsFileAction
} from './ldcModalImportExport';

const league = (name: string, rank: number) => ({
  inputScore: 0,
  ldcRaw: 0,
  multiplier: 1,
  name,
  nation: 'ENG',
  rank,
  stars: 3
});

const actions = () => ({
  calculateLDC: vi.fn(),
  onMappingsChanged: vi.fn(),
  onSettingsChanged: vi.fn()
});

const clickElement = (selector: string) => document.querySelector<HTMLElement>(selector)?.click();
const leagueNames = () => ldcSettings.leagues.map((entry) => entry.name);

const DEFAULT_STORED: Record<string, string> = { Old: 'Custom X' };

const storedKey = (name: string, nation: string) => [name, nation].join(String.fromCodePoint(31));

const importWithCustomLeague = async (
  payload: Record<string, unknown> = {},
  stored = DEFAULT_STORED
) => {
  ldcSettings.leagues = [league('Premier League', 1), league('Custom X', 2)];
  saveLeagueMappings(stored);
  const file = new File(
    [
      JSON.stringify({
        alphaBasket: 3,
        baseLeague: 'Y',
        leagues: [league('Premier League', 1), league('Y', 2)],
        mappings: { New: 'Y' },
        model: 'simple',
        ...payload
      })
    ],
    'ldc-settings.json'
  );
  await importLdcSettingsFileAction(file, actions());
};

// League ids are made up per session, so they are not part of the data.
const settingsSnapshot = () =>
  structuredClone({
    mappings: loadLeagueMappings(),
    settings: {
      ...ldcSettings,
      leagues: ldcSettings.leagues.map(({ id: _id, ...entry }) => entry)
    }
  });

describe('ldcModalImportExport actions', () => {
  beforeEach(() => {
    const store: Record<string, string> = {};

    vi.stubGlobal('localStorage', {
      getItem: vi.fn((key: string) => store[key] || null),
      removeItem: vi.fn((key: string) => {
        store[key] = '';
      }),
      setItem: vi.fn((key: string, value: string) => {
        store[key] = value;
      })
    });
    vi.stubGlobal('alert', vi.fn());
    vi.stubGlobal(
      'confirm',
      vi.fn(() => false)
    );
    vi.stubGlobal('fetch', vi.fn());
    vi.stubGlobal('addAudit', vi.fn());
    vi.stubGlobal('DEFAULT_LEAGUE_DATA', [
      { name: 'Premier League', nation: 'ENG', stars: 5 },
      { name: 'Serie A', nation: 'ITA', stars: 4 }
    ]);

    ldcMappingState.cache = null;
    ldcMappingState.initPromise = null;
    ldcSettings.alphaBasket = 1.7;
    ldcSettings.alphaSimple = 5.3;
    ldcSettings.baseLeague = 'Premier League';
    ldcSettings.enabled = false;
    ldcSettings.groupBy = null;
    ldcSettings.leagues = [];
    ldcSettings.model = 'basket';
    ldcSettings.sortColumn = 'rank';
    ldcSettings.sortDirection = 'asc';
  });

  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  it('gives back the same settings after an export and an import', async () => {
    ldcSettings.alphaBasket = 2.5;
    ldcSettings.alphaSimple = 6;
    ldcSettings.baseLeague = 'Serie A';
    ldcSettings.baseLeagueNation = 'Włochy';
    ldcSettings.enabled = true;
    ldcSettings.model = 'simple';
    ldcSettings.leagues = [
      { ...league('Serie A', 1), nation: 'Włochy', stars: 4.5 },
      { ...league('Ekstraklasa', 2), nation: 'Polska', stars: null }
    ];
    saveLeagueMappings({ Liga: { name: 'Ekstraklasa', nation: 'Polska' } });
    const before = settingsSnapshot();

    const blobs: Blob[] = [];
    vi.spyOn(URL, 'createObjectURL').mockImplementation((blob) => {
      if (blob instanceof Blob) blobs.push(blob);
      return 'blob:settings';
    });
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    exportLdcSettingsAction();
    vi.restoreAllMocks();

    Object.assign(ldcSettings, DEFAULT_LDC_SETTINGS, { leagues: [] });
    saveLeagueMappings({});
    await importLdcSettingsFileAction(
      new File([(await blobs[0]?.text()) ?? ''], 'ldc-settings.json'),
      actions()
    );

    expect(settingsSnapshot()).toEqual(before);
  });

  it('words a rejected mappings file from the message catalog', async () => {
    await importLdcMappingsFileAction(new File(['{}'], 'mappings.json'), actions());

    expect(document.querySelector('h3')?.textContent).toBe('ldc_import_error_title');
  });

  it('imports mappings from a JSON file', async () => {
    const file = new File(
      [JSON.stringify({ mappings: { Ekstraklasa: 'Premier League' } })],
      'mappings.json',
      { type: 'application/json' }
    );

    await importLdcMappingsFileAction(file, {
      calculateLDC: vi.fn(),
      onMappingsChanged: vi.fn(),
      onSettingsChanged: vi.fn()
    });

    expect(loadLeagueMappings()).toEqual({
      Ekstraklasa: { name: 'Premier League', nation: '' }
    });
  });

  it('imports LDC settings and leagues from a JSON file', async () => {
    const file = new File(
      [
        JSON.stringify({
          alphaBasket: 2.2,
          alphaSimple: 6.1,
          baseLeague: 'Serie A',
          enabled: true,
          leagues: [
            {
              inputScore: 0,
              ldcRaw: 0,
              multiplier: 1,
              name: 'Serie A',
              nation: 'ITA',
              rank: 1,
              stars: 4
            }
          ],
          mappings: { Ekstraklasa: 'Serie A' },
          model: 'basket'
        })
      ],
      'ldc-settings.json',
      { type: 'application/json' }
    );
    const calculateLDC = vi.fn();
    const onSettingsChanged = vi.fn();

    await importLdcSettingsFileAction(file, {
      calculateLDC,
      onMappingsChanged: vi.fn(),
      onSettingsChanged
    });

    expect(ldcSettings.baseLeague).toBe('Serie A');
    expect(ldcSettings.enabled).toBe(true);
    expect(ldcSettings.alphaBasket).toBe(2.2);
    expect(ldcSettings.leagues).toHaveLength(1);
    expect(ldcSettings.leagues[0]?.name).toBe('Serie A');
    // JSON payloads may carry raw FM codes (from exports predating the fix,
    // or hand-edited files); imported leagues must be canonicalized.
    expect(ldcSettings.leagues[0]?.nation).toBe('Włochy');
    // The mapping target's nation is resolved from the (now canonical)
    // imported league, so it comes back as the canonical Polish name, not the raw 'ITA'.
    expect(loadLeagueMappings()).toEqual({
      Ekstraklasa: { name: 'Serie A', nation: 'Włochy' }
    });
    expect(calculateLDC).toHaveBeenCalled();
    expect(onSettingsChanged).toHaveBeenCalled();
  });

  it('canonicalizes baseLeagueNation from a JSON settings import', async () => {
    const file = new File(
      [
        JSON.stringify({
          baseLeague: 'Premier League',
          baseLeagueNation: 'ENG',
          leagues: [
            {
              inputScore: 0,
              ldcRaw: 0,
              multiplier: 1,
              name: 'Premier League',
              nation: 'ENG',
              rank: 1,
              stars: 5
            }
          ]
        })
      ],
      'ldc-settings.json',
      { type: 'application/json' }
    );

    await importLdcSettingsFileAction(file, {
      calculateLDC: vi.fn(),
      onMappingsChanged: vi.fn(),
      onSettingsChanged: vi.fn()
    });

    expect(ldcSettings.baseLeagueNation).toBe('Anglia');
  });

  it('exports mappings as a standalone JSON file', () => {
    localStorage.setItem(
      'fm24-evaluator-ldc-mappings-v1',
      JSON.stringify({ Ekstraklasa: 'Premier League' })
    );

    const click = vi.fn();
    const originalCreateElement = document.createElement.bind(document);
    const createElement = vi
      .spyOn(document, 'createElement')
      .mockImplementation((tagName: string) => {
        if (tagName === 'a') {
          const anchor = originalCreateElement('a');
          vi.spyOn(anchor, 'click').mockImplementation(click);
          return anchor;
        }
        return originalCreateElement(tagName);
      });
    const createObjectURL = vi.fn(() => 'blob:test');
    const revokeObjectURL = vi.fn();
    vi.stubGlobal('URL', {
      createObjectURL,
      revokeObjectURL
    });

    exportLdcMappingsAction();

    expect(createElement).toHaveBeenCalledWith('a');
    expect(createObjectURL).toHaveBeenCalled();
    expect(click).toHaveBeenCalled();
    expect(revokeObjectURL).toHaveBeenCalledWith('blob:test');
  });
  it('merge keeps every current league and adds the new ones', async () => {
    await importWithCustomLeague();

    clickElement('#modal-merge-btn');

    expect(leagueNames()).toEqual(['Premier League', 'Custom X', 'Y']);
  });

  it('merge adds the mappings and keeps the current model, alpha and base league', async () => {
    await importWithCustomLeague();

    clickElement('#modal-merge-btn');

    expect(Object.keys(loadLeagueMappings())).toEqual(['Old', 'New']);
    expect(ldcSettings).toMatchObject({
      alphaBasket: 1.7,
      baseLeague: 'Premier League',
      model: 'basket'
    });
  });

  it.each([true, false])('merge keeps the switch at %s', async (enabled) => {
    ldcSettings.enabled = enabled;
    await importWithCustomLeague({ enabled: !enabled });

    clickElement('#modal-merge-btn');

    expect(ldcSettings.enabled).toBe(enabled);
  });

  it('merge lets a mapping from the file take over one stored under the country name', async () => {
    const byName = storedKey('Source', 'Anglia');
    await importWithCustomLeague(
      { mappings: { [storedKey('Source', 'ENG')]: 'Y' } },
      { [byName]: 'Custom X' }
    );

    clickElement('#modal-merge-btn');

    expect(loadLeagueMappings()).toEqual({ [byName]: { name: 'Y', nation: 'Anglia' } });
  });

  it('replace takes the imported list', async () => {
    await importWithCustomLeague();

    clickElement('#modal-replace-btn');

    expect(leagueNames()).toEqual(['Premier League', 'Y']);
    expect(ldcSettings.alphaBasket).toBe(3);
  });

  it.each([
    ['cancel button', () => clickElement('#modal-cancel-btn')],
    ['backdrop', () => clickElement('body > div')]
  ])('aborts the whole import on the %s', async (_name, dismiss) => {
    await importWithCustomLeague();

    dismiss();

    expect(leagueNames()).toEqual(['Premier League', 'Custom X']);
    expect(ldcSettings.alphaBasket).toBe(1.7);
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });

  it.each([
    ['ldc-settings.JSON', JSON.stringify({ alphaBasket: 3, leagues: [] })],
    ['leagues.csv', 'name,nation,stars'],
    ['leagues.HTML', '<p>no table</p>']
  ])('reports %s as having no leagues and changes nothing', async (name, content) => {
    await importLdcSettingsFileAction(new File([content], name), actions());

    expect(document.querySelector('[role="dialog"]')).not.toBeNull();
    expect(ldcSettings.alphaBasket).toBe(1.7);
  });
  it.each([[{ Ekstraklasa: '  ' }], [{ Ekstraklasa: { name: '', nation: '' } }]])(
    'rejects mappings without a target name: %o',
    async (mappings) => {
      await importLdcMappingsFileAction(
        new File([JSON.stringify({ mappings })], 'mappings.json'),
        actions()
      );

      expect(loadLeagueMappings()).toEqual({});
    }
  );
});

const byCode = storedKey('Source', 'ENG');
const byName = storedKey('Source', 'Anglia');
const target = (name: string) => ({ name, nation: 'Anglia' });
const importMappings = async (mappings: Record<string, unknown>) => {
  const file = new File([JSON.stringify({ mappings })], 'ldc-mappings.json');
  await importLdcMappingsFileAction(file, actions());
};

describe('mappings import against stored keys', () => {
  beforeEach(() => {
    const store: Record<string, string> = {};
    vi.stubGlobal('localStorage', {
      getItem: (item: string) => store[item] ?? null,
      setItem: (item: string, value: string) => {
        store[item] = value;
      }
    });
    ldcSettings.leagues = [];
  });

  afterEach(() => {
    ldcMappingState.cache = null;
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  it.each([
    ['a code key beside a name key', byName, byCode],
    ['a name key beside a code key', byCode, byName]
  ])('asks before overwriting with %s', async (_label, stored, incoming) => {
    saveLeagueMappings({ [stored]: target('Old') });

    await importMappings({ [incoming]: target('New') });

    expect(loadLeagueMappings()).toEqual({ [stored]: target('Old') });
    clickElement('#modal-confirm-btn');
    expect(loadLeagueMappings()).toEqual({ [stored]: target('New') });
  });

  it('adds nothing for the same target under another spelling of the key', async () => {
    saveLeagueMappings({ [byName]: target('Old') });

    await importMappings({ [byCode]: target('Old') });

    expect(loadLeagueMappings()).toEqual({ [byName]: target('Old') });
  });

  it('takes the name key when the file holds both spellings', async () => {
    await importMappings({ [byName]: target('Name'), [byCode]: target('Code') });

    expect(loadLeagueMappings()).toEqual({ [byName]: target('Name') });
  });
});
