import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { getFeatureFlags } from '@/config/featureFlags';
import { clearAllState, createStateBackup, restoreState } from '@/storage/state';

import {
  applyServiceWorkerUpdate,
  buildDiagnosticsSnapshot,
  initializeDiagnosticsRuntime,
  resetDiagnosticsStore,
  restoreBackup,
  runHardReset,
  useDiagnosticsStore
} from './runtimeDiagnostics';

vi.mock('@/storage/db', () => ({
  getDbHealth: vi.fn(),
  listDbBackups: vi.fn(() => Promise.resolve([])),
  subscribeToDbEvents: vi.fn()
}));
vi.mock('@/storage/state', () => ({
  clearAllState: vi.fn(),
  createStateBackup: vi.fn(),
  restoreState: vi.fn()
}));

function stubBrowser({ confirmed = true, onLine = true, serviceWorker = undefined as unknown }) {
  const browser = {
    alert: vi.fn(),
    confirm: vi.fn(() => confirmed),
    location: { reload: vi.fn() }
  };
  vi.stubGlobal('window', browser);
  vi.stubGlobal('navigator', { onLine, serviceWorker });
  vi.stubGlobal(
    'fetch',
    vi.fn(() => Promise.resolve(new Response(null)))
  );
  return browser;
}

function stubRegistration(registration: object) {
  stubBrowser({
    serviceWorker: Object.assign(new EventTarget(), {
      getRegistration: () => Promise.resolve(registration)
    })
  });
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

describe('runHardReset', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
  });

  it('asks with the caller-supplied message and changes nothing when declined', async () => {
    const browser = stubBrowser({ confirmed: false });

    await runHardReset('Deletes the saved LDC mappings. Continue?');

    expect(browser.confirm).toHaveBeenCalledWith('Deletes the saved LDC mappings. Continue?');
    expect(clearAllState).not.toHaveBeenCalled();
    expect(browser.location.reload).not.toHaveBeenCalled();
  });

  it('refuses offline, because the reload could not load the app again', async () => {
    const browser = stubBrowser({ onLine: false });

    await runHardReset('Continue?');

    expect(browser.alert).toHaveBeenCalledWith('hard_reset_offline');
    expect(clearAllState).not.toHaveBeenCalled();
    expect(browser.location.reload).not.toHaveBeenCalled();
  });

  it.each([
    ['is unreachable', () => Promise.reject(new TypeError('refused'))],
    ['answers with an error', () => Promise.resolve(new Response(null, { status: 502 }))]
  ])('refuses when the server %s', async (_case, answer) => {
    const browser = stubBrowser({});
    vi.mocked(fetch).mockImplementationOnce(answer);

    await runHardReset('Continue?');

    expect(browser.alert).toHaveBeenCalledWith('hard_reset_offline');
    expect(clearAllState).not.toHaveBeenCalled();
    expect(browser.location.reload).not.toHaveBeenCalled();
  });

  it('deletes the data and reloads without a message', async () => {
    const browser = stubBrowser({});

    await runHardReset('Continue?');

    expect(clearAllState).toHaveBeenCalled();
    expect(browser.alert).not.toHaveBeenCalled();
    expect(browser.location.reload).toHaveBeenCalled();
  });

  it('tells the user when a delete step fails, then reloads', async () => {
    const browser = stubBrowser({});
    vi.mocked(clearAllState).mockRejectedValueOnce(new Error('blocked'));

    await runHardReset('Continue?');

    expect(browser.alert).toHaveBeenCalledWith('hard_reset_failed');
    expect(browser.location.reload).toHaveBeenCalled();
  });
});

describe('restoreBackup', () => {
  const record = { createdAt: 0, id: 3, payload: '' };
  const stored = { createdAt: 1, id: 4, payload: '' };

  beforeEach(() => {
    resetDiagnosticsStore();
    vi.mocked(createStateBackup).mockResolvedValue(stored);
  });

  it('changes nothing when the confirmation is declined', async () => {
    const browser = stubBrowser({ confirmed: false });

    await restoreBackup(record);

    expect(browser.confirm).toHaveBeenCalledWith('restore_backup_confirm');
    expect(createStateBackup).not.toHaveBeenCalled();
    expect(restoreState).not.toHaveBeenCalled();
  });

  it('writes the backup date in the language of the interface', async () => {
    stubBrowser({ confirmed: false });
    const format = vi.spyOn(Date.prototype, 'toLocaleString');

    await restoreBackup(record);

    expect(format).toHaveBeenCalledWith('en');
    format.mockRestore();
  });

  it('saves the current data, restores, then reloads the page', async () => {
    const browser = stubBrowser({});

    await restoreBackup(record);

    expect(createStateBackup).toHaveBeenCalledWith('backup_before_restore');
    expect(vi.mocked(createStateBackup).mock.invocationCallOrder[0]).toBeLessThan(
      vi.mocked(restoreState).mock.invocationCallOrder[0] ?? 0
    );
    expect(restoreState).toHaveBeenCalledWith(record);
    expect(browser.location.reload).toHaveBeenCalled();
  });

  it('does not restore when the current data cannot be saved', async () => {
    const browser = stubBrowser({});
    vi.mocked(createStateBackup).mockRejectedValueOnce(new Error('quota'));

    await restoreBackup(record);

    expect(restoreState).not.toHaveBeenCalled();
    expect(browser.location.reload).not.toHaveBeenCalled();
    expect(useDiagnosticsStore.getState().diagnosticsLog[0]).toContain('backup_log_restore_failed');
  });

  it('keeps the page when the restore fails', async () => {
    const browser = stubBrowser({});
    vi.mocked(restoreState).mockRejectedValueOnce(new Error('broken'));

    await restoreBackup(record);

    expect(browser.location.reload).not.toHaveBeenCalled();
    expect(browser.alert).toHaveBeenCalledWith('restore_backup_failed');
    expect(useDiagnosticsStore.getState().diagnosticsLog[0]).toContain('backup_log_restore_failed');
  });
});

describe('applyServiceWorkerUpdate', () => {
  beforeEach(() => {
    resetDiagnosticsStore();
  });

  it('applies a downloaded update without asking the server', async () => {
    const waiting = Object.assign(new EventTarget(), {
      postMessage: vi.fn(),
      state: 'installed'
    });
    const update = vi.fn(() => Promise.reject(new TypeError('offline')));
    stubRegistration({ update, waiting });

    await expect(applyServiceWorkerUpdate()).resolves.toBe(true);

    expect(update).not.toHaveBeenCalled();
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
    expect(useDiagnosticsStore.getState().serviceWorkerUpdate).toBe('applying');
  });

  it('logs a failed update check', async () => {
    stubRegistration({ update: () => Promise.reject(new TypeError('offline')), waiting: null });

    await expect(applyServiceWorkerUpdate()).resolves.toBe(false);

    expect(useDiagnosticsStore.getState().diagnosticsLog[0]).toContain('sw_update_check_failed');
  });

  it('reports an update that failed to install', async () => {
    const worker = Object.assign(new EventTarget(), { state: 'installing' });
    stubRegistration({ installing: worker, update: vi.fn(), waiting: null });

    const applied = applyServiceWorkerUpdate();
    await vi.waitFor(() =>
      expect(useDiagnosticsStore.getState().diagnosticsLog[0]).toContain('sw_update_downloading')
    );
    worker.state = 'redundant';
    worker.dispatchEvent(new Event('statechange'));

    await expect(applied).resolves.toBe(false);
    expect(useDiagnosticsStore.getState().diagnosticsLog[0]).toContain('sw_update_install_failed');
  });

  it('waits for an update that is still installing', async () => {
    const worker = Object.assign(new EventTarget(), { state: 'installing' });
    const waiting = Object.assign(new EventTarget(), {
      postMessage: vi.fn(),
      state: 'installed'
    });
    const registration = { installing: worker, update: vi.fn(), waiting: null as unknown };
    stubRegistration(registration);

    const applied = applyServiceWorkerUpdate();
    await vi.waitFor(() =>
      expect(useDiagnosticsStore.getState().diagnosticsLog[0]).toContain('sw_update_downloading')
    );
    worker.state = 'installed';
    registration.waiting = waiting;
    worker.dispatchEvent(new Event('statechange'));

    await expect(applied).resolves.toBe(true);
    expect(waiting.postMessage).toHaveBeenCalledWith({ type: 'SKIP_WAITING' });
  });
});

describe('runtimeDiagnostics', () => {
  beforeEach(() => {
    resetDiagnosticsStore();
  });

  it('builds diagnostics snapshots from the store state', () => {
    useDiagnosticsStore.setState({
      dbHealth: {
        backups: 2,
        lastAudit: 1234567890,
        tables: {
          audit: 1,
          files: 2,
          ldcMappings: 3,
          ldcSettings: 4,
          settings: 5,
          uiState: 6
        },
        version: 5
      },
      profileReport: {
        crossOriginIsolated: true,
        effectiveType: '4g',
        hasIndexedDb: true,
        lowHardware: false,
        profile: 'full',
        reasons: [],
        saveData: false
      },
      serviceWorkerHealth: {
        backupAvailable: true,
        cachedEntries: 8,
        cacheName: 'fm-cache',
        profile: null,
        swVersion: '1.2.3'
      },
      tabRole: 'primary',
      webVitalsLog: ['[12:00:00] CLS: 0.04'],
      webVitalsSamples: {
        cls: {
          at: 123,
          name: 'cls',
          rating: 'good',
          unit: '',
          value: 0.04
        }
      }
    });

    const snapshot = buildDiagnosticsSnapshot();

    expect(snapshot.profile?.profile).toBe('full');
    expect(snapshot.serviceWorker?.version).toBe('1.2.3');
    expect(snapshot.dexie?.tables.files).toBe(2);
    expect(snapshot.webVitals.cls?.value).toBe(0.04);
    expect(snapshot.webVitalsLog).toEqual(['[12:00:00] CLS: 0.04']);
  });
});

describe('runtime profile', () => {
  it('stays the same as the feature flags profile after a connection change', () => {
    const connection = Object.assign(new EventTarget(), { saveData: false });
    vi.stubGlobal('window', new EventTarget());
    vi.stubGlobal(
      'document',
      Object.assign(new EventTarget(), {
        documentElement: { dataset: {} },
        hasFocus: () => false,
        visibilityState: 'hidden'
      })
    );
    vi.stubGlobal('navigator', { connection, hardwareConcurrency: 8 });
    vi.stubGlobal('crossOriginIsolated', true);
    vi.stubGlobal('indexedDB', {});
    vi.spyOn(console, 'warn').mockReturnValue();
    vi.spyOn(console, 'log').mockReturnValue();
    expect(getFeatureFlags().getProfile()).toBe('full');
    initializeDiagnosticsRuntime();

    connection.saveData = true;
    connection.dispatchEvent(new Event('change'));

    expect(buildDiagnosticsSnapshot().profile?.profile).toBe('lite');
    expect(getFeatureFlags().getProfile()).toBe('lite');
  });
});
