// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('@/ldcStorage', () => ({
  loadSettings: vi.fn(() => Promise.resolve(null)),
  saveSettings: vi.fn(() => Promise.resolve(true))
}));

import {
  loadSettings as loadLdcStoredSettings,
  saveSettings as saveLdcStoredSettings
} from '@/ldcStorage';

import { loadPersistedLdcSettings, savePersistedLdcSettings } from './ldcPersistence';

describe('loadPersistedLdcSettings', () => {
  beforeEach(() => {
    vi.unstubAllGlobals();
    document.body.innerHTML = '';
    vi.stubGlobal('addAudit', vi.fn());
  });

  it('canonicalizes league nations and baseLeagueNation loaded from storage', async () => {
    vi.mocked(loadLdcStoredSettings).mockResolvedValueOnce({
      alphaBasket: 1.7,
      alphaSimple: 5.3,
      baseLeague: 'Premier League',
      baseLeagueNation: 'ENG',
      enabled: true,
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
      ],
      mappings: {},
      model: 'basket'
    });

    const payload = await loadPersistedLdcSettings();

    expect(payload?.baseLeagueNation).toBe('Anglia');
    expect(payload?.leagues[0]?.nation).toBe('Anglia');
  });
  it('keeps a copy of stored settings it cannot read and reports them', async () => {
    const stored = { alphaBasket: 12, leagues: [] };
    vi.mocked(loadLdcStoredSettings).mockResolvedValueOnce(stored);
    const setItem = vi.fn();
    vi.stubGlobal('localStorage', { setItem });
    const onUnreadable = vi.fn();

    await expect(loadPersistedLdcSettings(onUnreadable)).resolves.toBeNull();

    expect(setItem).toHaveBeenCalledWith('fm-evaluator-ldc-unreadable', JSON.stringify(stored));
    expect(onUnreadable).toHaveBeenCalledWith(true);
  });
  it('does not claim a copy that could not be stored', async () => {
    vi.mocked(loadLdcStoredSettings).mockResolvedValueOnce({ alphaBasket: 12, leagues: [] });
    vi.stubGlobal('localStorage', {
      setItem: () => {
        throw new Error('quota');
      }
    });
    const onUnreadable = vi.fn();

    await loadPersistedLdcSettings(onUnreadable);

    expect(onUnreadable).toHaveBeenCalledWith(false);
  });
  it('rounds stars that are off the half step instead of rejecting the settings', async () => {
    vi.mocked(loadLdcStoredSettings).mockResolvedValueOnce({
      leagues: [{ name: 'A', nation: '', rank: 1, stars: 3.3 }]
    });

    const payload = await loadPersistedLdcSettings();

    expect(payload?.leagues[0]?.stars).toBe(3.5);
  });
  it('tells the user when the settings could not be saved', async () => {
    vi.mocked(saveLdcStoredSettings).mockResolvedValueOnce(false);

    await savePersistedLdcSettings();

    expect(document.querySelector('[role="dialog"]')?.textContent).toContain('ldc_save_failed');
  });
});
