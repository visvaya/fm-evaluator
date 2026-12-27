import { create } from 'zustand';

import { getFeatureFlags, profileOf, readRuntimeSignals } from '@/config/featureFlags';
import { getLocale, t } from '@/i18n';
import {
  getDbHealth,
  listDbBackups,
  subscribeToDbEvents,
  type BackupRecord,
  type DbHealthReport
} from '@/storage/db';
import { clearAllState, createStateBackup, restoreState } from '@/storage/state';
import { startWebVitalsSampler, type VitalName, type VitalSample } from '@/telemetry/webVitals';

import {
  attachServiceWorkerLifecycle,
  watchServiceWorkerUpdate,
  type ServiceWorkerUpdateState
} from './serviceWorkerLifecycle';
import { whenDocumentLoaded } from './whenDocumentLoaded';

export type ProfileName = 'full' | 'lite' | 'ts-only';
export type TabRole = 'primary' | 'secondary';
export type WebVitalsMode = 'force-off' | 'force-on' | 'none';

export interface ProfileReport {
  crossOriginIsolated: boolean;
  effectiveType?: string;
  hasIndexedDb: boolean;
  lowHardware: boolean;
  profile: ProfileName;
  /** Message keys of why the profile is not full. */
  reasons: string[];
  saveData: boolean;
}

export interface SwHealthPayload {
  backupAvailable: boolean;
  cachedEntries: number;
  cacheName: string;
  profile?: null | ProfileReport;
  swVersion: string;
}

interface DiagnosticsState {
  backups: BackupRecord[];
  backupsError: null | string;
  dbHealth: DbHealthReport | null;
  dbHealthError: null | string;
  dbHealthLoading: boolean;
  diagnosticsLog: string[];
  profileReport: null | ProfileReport;
  rollbackInFlight: boolean;
  serviceWorkerHealth: null | SwHealthPayload;
  serviceWorkerUpdate: ServiceWorkerUpdateState;
  tabRole: TabRole;
  webVitalsActive: boolean;
  webVitalsLog: string[];
  webVitalsManualOverride: WebVitalsMode;
  webVitalsSamples: Partial<Record<VitalName, VitalSample>>;
}

const DB_HEALTH_EVENT_NAMES = new Set([
  'audit.added',
  'db.cleared',
  'files.updated',
  'ldc.mappings.updated',
  'ldc.settings.updated',
  'settings.updated',
  'uiState.updated'
]);
const DB_HEALTH_EVENT_PREFIXES = ['backup.'];
const MAX_DIAGNOSTICS_LOG_LINES = 12;
const MAX_WEB_VITALS_LOG_LINES = 6;
const SERVER_PROBE_TIMEOUT_MS = 5000;

let unsubscribeDbEvents: (() => void) | null = null;
let dbHealthRefreshTimeout: null | number = null;
let webVitalsSamplerStop: (() => void) | null = null;

function formatLogLine(message: string) {
  const timestamp = new Date().toLocaleTimeString(getLocale(), { hour12: false });
  return `[${timestamp}] ${message}`;
}

function loadWebVitalsPreference(): WebVitalsMode {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 'none';
    const value = window.localStorage.getItem('fm.webVitalsMode');
    if (value === 'force-off' || value === 'force-on' || value === 'none') {
      return value;
    }
  } catch (error) {
    console.warn('[WebVitals] load pref failed', error);
  }
  return 'none';
}

function saveWebVitalsPreference(mode: WebVitalsMode) {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem('fm.webVitalsMode', mode);
  } catch (error) {
    console.warn('[WebVitals] save pref failed', error);
  }
}

function createInitialState(): DiagnosticsState {
  return {
    backups: [],
    backupsError: null,
    dbHealth: null,
    dbHealthError: null,
    dbHealthLoading: false,
    diagnosticsLog: [],
    profileReport: null,
    rollbackInFlight: false,
    serviceWorkerHealth: null,
    serviceWorkerUpdate: 'hidden',
    tabRole: 'primary',
    webVitalsActive: false,
    webVitalsLog: [],
    webVitalsManualOverride: loadWebVitalsPreference(),
    webVitalsSamples: {}
  };
}

export const useDiagnosticsStore = create<DiagnosticsState>(() => createInitialState());

export function resetDiagnosticsStore() {
  useDiagnosticsStore.setState(createInitialState());
}

export function appendDiagnosticsLog(message: string) {
  useDiagnosticsStore.setState((state) => ({
    diagnosticsLog: [formatLogLine(message), ...state.diagnosticsLog].slice(
      0,
      MAX_DIAGNOSTICS_LOG_LINES
    )
  }));
}

export function appendWebVitalsLog(message: string) {
  useDiagnosticsStore.setState((state) => ({
    webVitalsLog: [formatLogLine(message), ...state.webVitalsLog].slice(0, MAX_WEB_VITALS_LOG_LINES)
  }));
}

export function buildDiagnosticsSnapshot() {
  const state = useDiagnosticsStore.getState();
  const profile = state.profileReport
    ? {
        crossOriginIsolated: state.profileReport.crossOriginIsolated,
        effectiveType: state.profileReport.effectiveType,
        hasIndexedDb: state.profileReport.hasIndexedDb,
        lowHardware: state.profileReport.lowHardware,
        profile: state.profileReport.profile,
        reasons: state.profileReport.reasons,
        saveData: state.profileReport.saveData
      }
    : null;
  const sw = state.serviceWorkerHealth
    ? {
        backupAvailable: state.serviceWorkerHealth.backupAvailable,
        cachedEntries: state.serviceWorkerHealth.cachedEntries,
        cacheName: state.serviceWorkerHealth.cacheName,
        profile: state.serviceWorkerHealth.profile?.profile,
        version: state.serviceWorkerHealth.swVersion
      }
    : null;
  const db = state.dbHealth
    ? {
        backups: state.dbHealth.backups,
        lastAudit: state.dbHealth.lastAudit,
        tables: state.dbHealth.tables,
        version: state.dbHealth.version
      }
    : null;
  const vitals = Object.entries(state.webVitalsSamples).reduce<Record<string, VitalSample>>(
    (acc, [name, sample]) => {
      if (sample) acc[name] = sample;
      return acc;
    },
    {}
  );

  return {
    clipboardMeta: {
      hasClipboardApi: typeof navigator !== 'undefined' && !!navigator.clipboard,
      userAgent: navigator.userAgent
    },
    dexie: db,
    profile,
    serviceWorker: sw,
    tabRole: state.tabRole,
    timestamp: Date.now(),
    webVitals: vitals,
    webVitalsLog: [...state.webVitalsLog]
  };
}

export async function copyDiagnosticsSnapshot(snapshot = buildDiagnosticsSnapshot()) {
  const payload = JSON.stringify(snapshot, null, 2);
  if (navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(payload);
    return;
  }
  const textarea = document.createElement('textarea');
  textarea.value = payload;
  textarea.style.position = 'fixed';
  textarea.style.left = '-9999px';
  document.body.append(textarea);
  textarea.select();
  const ok = document.execCommand('copy');
  textarea.remove();
  if (!ok) {
    throw new Error('Document.execCommand("copy") returned false');
  }
}

export function exportDiagnosticsSnapshot(snapshot = buildDiagnosticsSnapshot()) {
  const blob = new Blob([JSON.stringify(snapshot, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `fm-diagnostics-${new Date(snapshot.timestamp).toISOString()}.json`;
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function formatRelativeTimestamp(timestamp: number) {
  const relative = new Intl.RelativeTimeFormat(getLocale(), { numeric: 'auto' });
  const minutes = Math.floor((Date.now() - timestamp) / 60000);
  if (minutes < 1) return relative.format(0, 'second');
  if (minutes < 60) return relative.format(-minutes, 'minute');
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return relative.format(-hours, 'hour');
  const days = Math.floor(hours / 24);
  if (days < 7) return relative.format(-days, 'day');
  return new Date(timestamp).toLocaleString(getLocale());
}

export function formatVitalValue(sample: VitalSample) {
  if (sample.unit === 'ms') {
    if (sample.value >= 1000) {
      return `${(sample.value / 1000).toFixed(2)} s`;
    }
    return `${Math.round(sample.value)} ms`;
  }
  return sample.value.toString();
}

const VITAL_RATING_KEYS: Record<string, string> = {
  good: 'vital_rating_good',
  'needs-improvement': 'vital_rating_needs_improvement',
  poor: 'vital_rating_poor'
};

export function ratingLabel(rating: VitalSample['rating']) {
  return t(VITAL_RATING_KEYS[rating] ?? 'vital_rating_unknown');
}

const VITALS_MODE_KEYS: Record<WebVitalsMode, string> = {
  'force-off': 'vitals_mode_off',
  'force-on': 'vitals_mode_on',
  none: 'vitals_mode_auto'
};

export function modeLabelForVitals(mode = useDiagnosticsStore.getState().webVitalsManualOverride) {
  return t(VITALS_MODE_KEYS[mode]);
}

export function getLatestVitalSample() {
  let latest: null | VitalSample = null;
  Object.values(useDiagnosticsStore.getState().webVitalsSamples).forEach((sample) => {
    if (!sample) return;
    if (!latest || sample.at > latest.at) {
      latest = sample;
    }
  });
  return latest;
}

const PROFILE_HEADLINE_KEYS: Record<ProfileName, string> = {
  full: 'profile_headline_full',
  lite: 'profile_headline_lite',
  'ts-only': 'profile_headline_simple'
};

export function getProfileHeadline(profile: ProfileName) {
  return t(PROFILE_HEADLINE_KEYS[profile]);
}

/** The message that says what a reduced profile limits; null with the full profile. */
export function getProfileNoticeKey({ hasIndexedDb, profile }: ProfileReport): null | string {
  if (profile === 'full') return null;
  if (profile === 'lite') return 'profile_notice_lite';
  return hasIndexedDb ? 'profile_notice_no_isolation' : 'profile_notice_no_storage';
}

export function getProfileDetails(
  report: ProfileReport,
  swHealth: null | SwHealthPayload,
  tabRole: TabRole
) {
  const reasons = report.reasons.map((key) => t(key)).join(' ');
  return [
    t(getProfileNoticeKey(report) ?? 'profile_details_full'),
    reasons && t('profile_reasons', 'ui', { reasons }),
    swHealth &&
      t('profile_sw_summary', 'ui', {
        answer: t(swHealth.backupAvailable ? 'answer_yes' : 'answer_no'),
        count: swHealth.cachedEntries,
        role: t(tabRole === 'primary' ? 'tab_role_primary' : 'tab_role_secondary'),
        version: swHealth.swVersion
      })
  ]
    .filter(Boolean)
    .join(' ');
}

export function getCurrentProfileReport() {
  return useDiagnosticsStore.getState().profileReport;
}

function setProfileReport(report: ProfileReport) {
  useDiagnosticsStore.setState({ profileReport: report });
}

function setTabRole(role: TabRole) {
  useDiagnosticsStore.setState({ tabRole: role });
}

function setServiceWorkerHealth(payload: null | SwHealthPayload) {
  useDiagnosticsStore.setState({ serviceWorkerHealth: payload });
}

export function setServiceWorkerUpdateState(serviceWorkerUpdate: ServiceWorkerUpdateState) {
  useDiagnosticsStore.setState({ serviceWorkerUpdate });
}

function setDbHealthState(
  partial: Pick<DiagnosticsState, 'dbHealth' | 'dbHealthError' | 'dbHealthLoading'>
) {
  useDiagnosticsStore.setState(partial);
}

function setBackups(backups: BackupRecord[], backupsError: null | string) {
  useDiagnosticsStore.setState({ backups, backupsError });
}

function setRollbackInFlight(rollbackInFlight: boolean) {
  useDiagnosticsStore.setState({ rollbackInFlight });
}

function setWebVitalsMode(mode: WebVitalsMode) {
  saveWebVitalsPreference(mode);
  useDiagnosticsStore.setState({ webVitalsManualOverride: mode });
}

function setWebVitalsActive(webVitalsActive: boolean) {
  useDiagnosticsStore.setState({ webVitalsActive });
}

function setVitalSample(sample: VitalSample) {
  useDiagnosticsStore.setState((state) => ({
    webVitalsSamples: {
      ...state.webVitalsSamples,
      [sample.name]: sample
    }
  }));
}

function detectProfile(): ProfileReport {
  const signals = readRuntimeSignals();
  const { effectiveType, lowHardware, saveData } = signals;
  const reasons = [
    !signals.crossOriginIsolated && 'profile_reason_no_isolation',
    !signals.hasIndexedDb && 'profile_reason_no_storage',
    saveData && 'profile_reason_save_data',
    signals.slowConnection && 'profile_reason_slow_connection',
    lowHardware && 'profile_reason_low_hardware'
  ].filter((key) => typeof key === 'string');

  return {
    crossOriginIsolated: signals.crossOriginIsolated,
    effectiveType,
    hasIndexedDb: signals.hasIndexedDb,
    lowHardware,
    profile: profileOf(signals),
    reasons,
    saveData
  };
}

function postToServiceWorker(message: any) {
  if (!('serviceWorker' in navigator)) return;
  navigator.serviceWorker.ready
    .then((registration) => {
      const target = registration.active || navigator.serviceWorker.controller;
      target?.postMessage(message);
    })
    .catch((error: unknown) => {
      console.warn('[ServiceWorker] postMessage failed', error);
    });
}

function postProfileReport(report: ProfileReport) {
  postToServiceWorker({
    report,
    type: 'PROFILE_REPORT'
  });
}

export function requestSwHealth() {
  postToServiceWorker({ type: 'REQUEST_SW_HEALTH' });
}

export async function refreshBackupList() {
  try {
    const backups = await listDbBackups();
    setBackups(backups, null);
  } catch (error) {
    setBackups([], t('backup_list_failed', 'ui', { error: String(error) }));
  }
}

export async function restoreBackup(record: BackupRecord) {
  if (useDiagnosticsStore.getState().tabRole !== 'primary') return;
  const date = new Date(record.createdAt).toLocaleString(getLocale());
  if (!window.confirm(t('restore_backup_confirm', 'ui', { date }))) return;
  try {
    // The restore overwrites the current data, so it is saved first.
    await createStateBackup(t('backup_before_restore'));
    appendDiagnosticsLog(t('backup_log_restoring', 'ui', { id: String(record.id) }));
    await restoreState(record);
    // The state in memory is older than the restored rows and the next save would write it back.
    window.location.reload();
  } catch (error) {
    appendDiagnosticsLog(t('backup_log_restore_failed', 'ui', { error: String(error) }));
    window.alert(t('restore_backup_failed', 'ui', { error: String(error) }));
  }
}

export async function createBackup() {
  try {
    appendDiagnosticsLog(t('backup_log_saving'));
    const record = await createStateBackup();
    appendDiagnosticsLog(t('backup_log_saved', 'ui', { id: String(record.id) }));
  } catch (error) {
    appendDiagnosticsLog(t('backup_log_failed', 'ui', { error: String(error) }));
  }
}

export async function refreshDbHealth(force = false) {
  const state = useDiagnosticsStore.getState();
  if (state.dbHealthLoading && !force) {
    return;
  }

  setDbHealthState({
    dbHealth: state.dbHealth,
    dbHealthError: state.dbHealthError,
    dbHealthLoading: true
  });

  try {
    const report = await getDbHealth();
    setDbHealthState({
      dbHealth: report,
      dbHealthError: null,
      dbHealthLoading: false
    });
  } catch (error) {
    setDbHealthState({
      dbHealth: state.dbHealth,
      dbHealthError: error instanceof Error ? error.message : String(error),
      dbHealthLoading: false
    });
  }
}

function scheduleDbHealthRefresh(delay = 1000) {
  if (dbHealthRefreshTimeout) {
    window.clearTimeout(dbHealthRefreshTimeout);
  }
  dbHealthRefreshTimeout = window.setTimeout(() => {
    dbHealthRefreshTimeout = null;
    void refreshDbHealth();
  }, delay);
}

function setupDbEventSubscription() {
  if (unsubscribeDbEvents) {
    unsubscribeDbEvents();
    unsubscribeDbEvents = null;
  }
  unsubscribeDbEvents = subscribeToDbEvents((payload) => {
    if (!payload?.event) return;
    if (payload.fromOtherTab && payload.event === 'backup.restored') {
      // The state in memory is older than the restored rows and the next save would write it back.
      window.alert(t('restored_in_other_tab'));
      window.location.reload();
      return;
    }
    if (payload.event.startsWith('backup.')) {
      void refreshBackupList();
    }
    if (
      DB_HEALTH_EVENT_NAMES.has(payload.event) ||
      DB_HEALTH_EVENT_PREFIXES.some((prefix) => payload.event.startsWith(prefix))
    ) {
      scheduleDbHealthRefresh();
    }
  });
}

function shouldAutoSampleVitals() {
  const state = useDiagnosticsStore.getState();
  const report = state.profileReport;
  if (!report) return false;
  if (state.tabRole !== 'primary') return false;
  if (report.profile !== 'full') return false;
  if (!report.crossOriginIsolated || !report.hasIndexedDb) return false;
  if (report.saveData) return false;
  const slowConnection = report.effectiveType
    ? ['2g', '3g', 'slow-2g'].includes(report.effectiveType)
    : false;
  return !slowConnection;
}

function maybeStartWebVitalsAuto() {
  if (!shouldAutoSampleVitals()) {
    if (useDiagnosticsStore.getState().webVitalsActive) {
      stopWebVitalsSampler();
    }
    return;
  }

  if (!useDiagnosticsStore.getState().webVitalsActive) {
    startWebVitalsSamplerUi();
  }
}

function startWebVitalsSamplerUi() {
  if (webVitalsSamplerStop) return true;
  if (useDiagnosticsStore.getState().tabRole !== 'primary') return false;
  if (typeof startWebVitalsSampler !== 'function') return false;
  webVitalsSamplerStop = startWebVitalsSampler((sample) => {
    setVitalSample(sample);
    appendWebVitalsLog(
      `${sample.name.toUpperCase()}: ${formatVitalValue(sample)} (${ratingLabel(sample.rating)})`
    );
  });
  setWebVitalsActive(true);
  appendWebVitalsLog(t('vitals_started'));
  return true;
}

function stopWebVitalsSampler() {
  if (webVitalsSamplerStop) {
    webVitalsSamplerStop();
    webVitalsSamplerStop = null;
  }
  setWebVitalsActive(false);
  appendWebVitalsLog(t('vitals_stopped'));
}

function syncWebVitalsState() {
  const state = useDiagnosticsStore.getState();
  if (state.tabRole !== 'primary') {
    if (state.webVitalsActive) stopWebVitalsSampler();
    return;
  }
  if (state.webVitalsManualOverride === 'force-on') {
    if (!state.webVitalsActive) startWebVitalsSamplerUi();
    return;
  }
  if (state.webVitalsManualOverride === 'force-off') {
    if (state.webVitalsActive) stopWebVitalsSampler();
    return;
  }
  maybeStartWebVitalsAuto();
}

export function cycleWebVitalsMode() {
  const currentMode = useDiagnosticsStore.getState().webVitalsManualOverride;
  const nextMode: WebVitalsMode =
    currentMode === 'none' ? 'force-on' : currentMode === 'force-on' ? 'force-off' : 'none';
  setWebVitalsMode(nextMode);

  const message = t('vitals_mode_changed', 'ui', { mode: modeLabelForVitals(nextMode) });
  appendDiagnosticsLog(message);
  appendWebVitalsLog(message);

  syncWebVitalsState();
}

function updateTabRole() {
  const isVisible = document.visibilityState === 'visible';
  const hasFocus = document.hasFocus();
  const nextRole: TabRole = isVisible && hasFocus ? 'primary' : 'secondary';
  if (nextRole === useDiagnosticsStore.getState().tabRole) return;
  setTabRole(nextRole);
  document.documentElement.dataset.tabRole = nextRole;
  if (document.body) document.body.dataset.tabRole = nextRole;
  if (nextRole !== 'primary') {
    stopWebVitalsSampler();
  }
  syncWebVitalsState();
  appendDiagnosticsLog(
    t('tab_role_changed', 'ui', {
      role: t(nextRole === 'primary' ? 'tab_role_primary' : 'tab_role_secondary')
    })
  );
}

function setupTabRoleListeners() {
  updateTabRole();
  window.addEventListener('focus', updateTabRole);
  window.addEventListener('blur', updateTabRole);
  document.addEventListener('visibilitychange', updateTabRole);
}

function setupServiceWorkerMessaging() {
  if (!navigator.serviceWorker) return;
  navigator.serviceWorker.addEventListener('message', (event) => {
    const data = event.data;
    if (!data || typeof data !== 'object') return;
    switch (data.type) {
      case 'SW_HEALTH_RESPONSE': {
        setServiceWorkerHealth(data.payload || null);
        break;
      }
      case 'SW_ROLLBACK_RESULT': {
        setRollbackInFlight(false);
        if (data.ok) {
          requestSwHealth();
          appendDiagnosticsLog(t('cache_log_restored'));
        } else {
          // The only refusal the worker sends is that it kept no previous cache.
          appendDiagnosticsLog(t('cache_log_no_previous'));
        }
        break;
      }
      default: {
        break;
      }
    }
  });
}

function registerServiceWorker() {
  if (import.meta.env?.DEV) {
    return;
  }
  if (!('serviceWorker' in navigator)) return;
  if (!(location.protocol === 'https:' || location.hostname === 'localhost')) return;

  whenDocumentLoaded(() => {
    navigator.serviceWorker
      .register('/service-worker.js', { scope: '/' })
      // A browser that blocks service workers (Playwright's serviceWorkers: 'block') resolves
      // without a registration.
      .then((reg: ServiceWorkerRegistration | undefined) => {
        if (!reg) return;
        console.log('[ServiceWorker] Registered', reg.scope);

        // No automatic activation or reload: see attachServiceWorkerLifecycle.
        watchServiceWorkerUpdate({
          isControlled: () => Boolean(navigator.serviceWorker.controller),
          onChange: setServiceWorkerUpdateState,
          registration: reg,
          schedule: (callback, delayMs) => {
            window.setTimeout(callback, delayMs);
          }
        });
        navigator.serviceWorker.ready.then(() => {
          requestSwHealth();
        });
      })
      .catch((error: unknown) => console.error('[ServiceWorker] Registration failed', error));
  });
}

function whenInstalled(worker: null | ServiceWorker): Promise<void> {
  if (worker?.state !== 'installing') return Promise.resolve();
  appendDiagnosticsLog(t('sw_update_downloading'));
  return new Promise((resolve) => {
    worker.addEventListener('statechange', () => resolve(), { once: true });
  });
}

/** User action: activate a waiting service worker update and reload once it controls the page. */
export async function applyServiceWorkerUpdate(): Promise<boolean> {
  if (!navigator.serviceWorker) return false;
  const registration = await navigator.serviceWorker.getRegistration();
  if (!registration) return false;
  // A downloaded update is applied as it is, also offline.
  if (!registration.waiting) {
    try {
      await registration.update();
    } catch (error) {
      appendDiagnosticsLog(t('sw_update_check_failed', 'ui', { error: String(error) }));
      return false;
    }
    const { installing } = registration;
    await whenInstalled(installing);
    if (installing?.state === 'redundant') {
      appendDiagnosticsLog(t('sw_update_install_failed'));
      return false;
    }
  }
  const applied = attachServiceWorkerLifecycle({
    registration,
    reload: () => window.location.reload()
  }).applyUpdate();
  if (applied) setServiceWorkerUpdateState('applying');
  appendDiagnosticsLog(t(applied ? 'sw_update_activating' : 'sw_update_none'));
  return applied;
}

export async function triggerRollback() {
  if (useDiagnosticsStore.getState().rollbackInFlight) return;
  setRollbackInFlight(true);
  appendDiagnosticsLog(t('cache_log_restoring'));
  postToServiceWorker({ type: 'REQUEST_SW_ROLLBACK' });
}

/** The worker leaves HEAD alone, so the answer comes from the server itself. */
async function isServerReachable(): Promise<boolean> {
  if (navigator.onLine === false) return false;
  try {
    const signal = AbortSignal.timeout(SERVER_PROBE_TIMEOUT_MS);
    return (await fetch('/', { cache: 'no-store', method: 'HEAD', signal })).ok;
  } catch {
    return false;
  }
}

/** `confirmMessage` is the translated text that names everything the reset deletes. */
export async function runHardReset(confirmMessage: string) {
  // Without the server the reload could not load the app again: its cache and worker would be gone.
  if (!(await isServerReachable())) {
    window.alert(t('hard_reset_offline'));
    return;
  }
  const confirmed = window.confirm(confirmMessage);
  if (!confirmed) return;

  try {
    console.log('[HardReset] Starting reset sequence...');

    if (window.caches && caches.keys) {
      const keys = await caches.keys();
      await Promise.all(
        keys.filter((k) => k.startsWith('fm-evaluator-')).map((k) => caches.delete(k))
      );
    }

    if (navigator.serviceWorker) {
      const regs = await navigator.serviceWorker.getRegistrations();
      await Promise.all(regs.map((r) => r.unregister()));
    }

    if ((window as any).clearAllDb) {
      await (window as any).clearAllDb();
    }

    await clearAllState();

    console.log('[HardReset] Reset completed successfully.');
  } catch (error) {
    console.error('[HardReset] Failed', error);
    // The audit log may be deleted or closed by now, so only an alert can report this.
    window.alert(t('hard_reset_failed', 'ui', { error: String(error) }));
  } finally {
    window.location.reload();
  }
}

export function initializeDiagnosticsRuntime(options?: {
  onProfileChange?: (report: ProfileReport) => void;
}) {
  const applyProfile = () => {
    getFeatureFlags().refresh();
    const report = detectProfile();
    setProfileReport(report);
    postProfileReport(report);
    options?.onProfileChange?.(report);
    syncWebVitalsState();
  };

  applyProfile();
  setupServiceWorkerMessaging();
  setupTabRoleListeners();
  setupDbEventSubscription();
  registerServiceWorker();
  void refreshBackupList();
  void refreshDbHealth();

  const connection = (navigator as any).connection as
    | undefined
    | { addEventListener?: (type: string, callback: () => void) => void };
  if (connection && typeof connection.addEventListener === 'function') {
    connection.addEventListener('change', applyProfile);
  }
}
