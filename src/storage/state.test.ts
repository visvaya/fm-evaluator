// @vitest-environment jsdom
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';

import { loadLdcSettingsDb, loadUIStateDb, pruneAutomaticBackups, restoreDbBackup } from './db';
import { clearAllState, loadUIState, restoreState, saveUIState } from './state';

// Mock the Dexie db module – we test localStorage path only (sync)
vi.mock('./db', () => ({
  clearAll: vi.fn(() => Promise.resolve()),
  loadLdcMappingsDb: vi.fn(() => Promise.resolve(null)),
  loadLdcSettingsDb: vi.fn(() => Promise.resolve(null)),
  pruneAutomaticBackups: vi.fn(() => Promise.resolve()),
  restoreDbBackup: vi.fn(() => Promise.resolve()),
  loadUIStateDb: vi.fn(() => Promise.resolve(null)),
  saveUIStateDb: vi.fn(() => Promise.resolve())
}));

const STATE_KEY = 'fm24-evaluator-state-v1';
const REMEMBER_LANG_KEY = 'fm24-evaluator-remember-language-choice';

describe('storage/state', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  describe('saveUIState', () => {
    it('should leave the remember-language choice to the settings dialog', () => {
      localStorage.setItem(REMEMBER_LANG_KEY, 'true');

      saveUIState({ pinnedColumns: ['basic_name'] }, null);

      expect(localStorage.getItem(REMEMBER_LANG_KEY)).toBe('true');
    });

    it('should save state to localStorage', () => {
      const partial = {
        activeFilters: { position: 'MC' },
        columnOrder: ['basic_name', 'basic_club'],
        columnWidths: { basic_name: 200 },
        currentSort: { dir: 'asc', key: 'basic_name' },
        hiddenColumns: ['basic_dob'],
        pinnedColumns: ['basic_name'],
        positionFilterMode: 'and' as const,
        possessionMap: [['Manchester', 55]] as [string, number][],
        roleFiltersEnabled: true,
        rowsPerPage: 25
      };

      saveUIState(partial, null);

      const savedState = JSON.parse(localStorage.getItem(STATE_KEY));
      expect(savedState.activeFilters).toEqual({ position: 'MC' });
      expect(savedState.hiddenColumns).toEqual(['basic_dob']);
      expect(savedState.rowsPerPage).toBe(25);
      expect(savedState.positionFilterMode).toBe('and');
      expect(savedState.possessionMap).toEqual([['Manchester', 55]]);
    });

    it('should use defaults for missing partial fields', () => {
      saveUIState({}, null);
      const state = JSON.parse(localStorage.getItem(STATE_KEY));
      expect(state.activeFilters).toEqual({});
      expect(state.hiddenColumns).toEqual([]);
      expect(state.pinnedColumns).toEqual([]);
      expect(state.roleFiltersEnabled).toBe(false);
      expect(state.rowsPerPage).toBe(50);
      expect(state.currentSort).toBeNull();
      expect(state.positionFilterMode).toBe('or');
    });

    it('should extract possession map from processor if not in partial', () => {
      const fakeProcessor = {
        teamPossessionMap: new Map([
          ['Arsenal', 58],
          ['Chelsea', 52]
        ])
      };
      saveUIState({}, fakeProcessor);
      const state = JSON.parse(localStorage.getItem(STATE_KEY));
      expect(state.possessionMap).toEqual([
        ['Arsenal', 58],
        ['Chelsea', 52]
      ]);
    });
  });

  describe('loadUIState', () => {
    it('should prefer the Dexie record', async () => {
      localStorage.setItem(STATE_KEY, '{"rowsPerPage":25}');
      vi.mocked(loadUIStateDb).mockResolvedValueOnce({ rowsPerPage: 100 });

      await expect(loadUIState()).resolves.toEqual({ rowsPerPage: 100 });
    });

    it.each([
      ['has no record', () => Promise.resolve(null)],
      ['fails', () => Promise.reject(new Error('blocked'))]
    ])('should fall back to localStorage when Dexie %s', async (_name, load) => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      localStorage.setItem(STATE_KEY, '{"rowsPerPage":25}');
      vi.mocked(loadUIStateDb).mockImplementationOnce(load);

      await expect(loadUIState()).resolves.toEqual({ rowsPerPage: 25 });
    });
  });

  describe('restoreState', () => {
    const record = { createdAt: 1, id: 1, payload: '' };
    const LDC_KEY = 'fm24-evaluator-ldc-v1'; // gitleaks:allow (localStorage key name, not a secret)
    const MAPPINGS_KEY = 'fm24-evaluator-ldc-mappings-v1';

    it('drops the web storage copies of current database rows', async () => {
      vi.mocked(loadUIStateDb).mockResolvedValueOnce({ rowsPerPage: 100 });
      vi.mocked(loadLdcSettingsDb).mockResolvedValueOnce({ enabled: true });
      localStorage.setItem(STATE_KEY, '{}');
      localStorage.setItem(LDC_KEY, '{}');
      // No database row: this copy is the only one, so it stays.
      localStorage.setItem(MAPPINGS_KEY, '{}');

      await restoreState(record);

      expect(restoreDbBackup).toHaveBeenCalledWith(record);
      expect(localStorage.getItem(STATE_KEY)).toBeNull();
      expect(localStorage.getItem(LDC_KEY)).toBeNull();
      expect(localStorage.getItem(MAPPINGS_KEY)).toBe('{}');
    });

    it('succeeds when a copy of a restored row cannot be removed', async () => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      vi.mocked(loadUIStateDb).mockResolvedValueOnce({ rowsPerPage: 100 });
      const removal = vi.spyOn(Storage.prototype, 'removeItem').mockImplementation(() => {
        throw new Error('blocked');
      });
      onTestFinished(() => removal.mockRestore());

      await expect(restoreState(record)).resolves.toBeUndefined();

      expect(restoreDbBackup).toHaveBeenCalledWith(record);
    });

    it('deletes old automatic backups only after a successful restore', async () => {
      vi.mocked(pruneAutomaticBackups).mockClear();
      vi.mocked(restoreDbBackup).mockRejectedValueOnce(new Error('broken'));

      await expect(restoreState(record)).rejects.toThrow('broken');
      expect(pruneAutomaticBackups).not.toHaveBeenCalled();

      await restoreState(record);
      expect(pruneAutomaticBackups).toHaveBeenCalledOnce();
    });

    it('keeps the copies when the restore fails', async () => {
      vi.mocked(loadUIStateDb).mockResolvedValueOnce({ rowsPerPage: 100 });
      vi.mocked(restoreDbBackup).mockRejectedValueOnce(new Error('broken'));
      localStorage.setItem(STATE_KEY, '{}');

      await expect(restoreState(record)).rejects.toThrow('broken');

      expect(localStorage.getItem(STATE_KEY)).toBe('{}');
    });
  });

  describe('clearAllState', () => {
    it('should remove every app-owned web storage key and keep foreign ones', async () => {
      const localKeys = [
        STATE_KEY,
        REMEMBER_LANG_KEY,
        'fm24-evaluator-settings-v1',
        'fm24-evaluator-possession-v1',
        'fm24-evaluator-ldc-v1', // gitleaks:allow (localStorage key name, not a secret)
        'fm24-evaluator-ldc-mappings-v1',
        'fm24-evaluator-file-language-choice',
        'fm24-evaluator-ui-locale',
        'fm-evaluator-ui-locale',
        'fm-feature-flags',
        'fm.webVitalsMode',
        'fm.diagnosticsPanel.visible',
        'fm_ocr_areas',
        'fm_ocr_settings',
        'structureHash_abc123'
      ];
      const sessionKeys = ['bulkFormatSettings', 'fm24-evaluator-file-language-choice'];
      localKeys.forEach((key) => localStorage.setItem(key, 'x'));
      sessionKeys.forEach((key) => sessionStorage.setItem(key, 'x'));
      localStorage.setItem('unrelated', 'keep');

      await clearAllState();

      expect(localKeys.filter((key) => localStorage.getItem(key) !== null)).toEqual([]);
      expect(sessionKeys.filter((key) => sessionStorage.getItem(key) !== null)).toEqual([]);
      expect(localStorage.getItem('unrelated')).toBe('keep');
    });
  });
});
