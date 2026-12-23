// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./storage/db', () => ({
  addAudit: vi.fn(),
  deleteLdcMappingsDb: vi.fn(),
  deleteLdcSettingsDb: vi.fn(),
  loadLdcMappingsDb: vi.fn(),
  loadLdcSettingsDb: vi.fn(),
  saveLdcMappingsDb: vi.fn(),
  saveLdcSettingsDb: vi.fn()
}));

import { loadSettings, saveMappings, saveSettings } from './ldcStorage';
import {
  deleteLdcMappingsDb,
  deleteLdcSettingsDb,
  loadLdcSettingsDb,
  saveLdcMappingsDb,
  saveLdcSettingsDb
} from './storage/db';

const getItem = vi.fn();
const setItem = vi.fn();

const full = (): never => {
  throw new Error('quota');
};

describe('ldcStorage', () => {
  beforeEach(() => {
    vi.resetAllMocks();
    vi.stubGlobal('indexedDB', {});
    vi.stubGlobal('localStorage', { getItem, setItem });
    vi.spyOn(console, 'warn').mockReturnValue();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('removes the older database record when only localStorage took the save', async () => {
    vi.mocked(saveLdcSettingsDb).mockRejectedValue(new Error('quota'));
    vi.mocked(saveLdcMappingsDb).mockRejectedValue(new Error('quota'));

    await expect(saveSettings({})).resolves.toBe(true);
    await saveMappings({});

    expect(deleteLdcSettingsDb).toHaveBeenCalled();
    expect(deleteLdcMappingsDb).toHaveBeenCalled();
  });

  it('reports a save that the next load would not return', async () => {
    vi.mocked(saveLdcSettingsDb).mockRejectedValue(new Error('quota'));
    vi.mocked(deleteLdcSettingsDb).mockRejectedValue(new Error('closed'));
    vi.mocked(loadLdcSettingsDb).mockResolvedValue({});

    await expect(saveSettings({})).resolves.toBe(false);
  });

  it('reports a save that reached neither store and keeps the older record', async () => {
    vi.mocked(saveLdcSettingsDb).mockRejectedValue(new Error('quota'));
    setItem.mockImplementation(full);

    await expect(saveSettings({})).resolves.toBe(false);
    expect(deleteLdcSettingsDb).not.toHaveBeenCalled();
  });

  it('hands over unparsable stored text instead of nothing', async () => {
    vi.mocked(loadLdcSettingsDb).mockResolvedValue(null);
    getItem.mockReturnValue('{broken');

    await expect(loadSettings()).resolves.toBe('{broken');
  });

  it('counts the localStorage copy when the database cannot be opened at all', async () => {
    const closed = new Error('closed');
    vi.mocked(saveLdcSettingsDb).mockRejectedValue(closed);
    vi.mocked(deleteLdcSettingsDb).mockRejectedValue(closed);
    vi.mocked(loadLdcSettingsDb).mockRejectedValue(closed);

    await expect(saveSettings({})).resolves.toBe(true);
  });
});
