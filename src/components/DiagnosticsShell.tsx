import { X } from 'lucide-react';
import { useEffect, useRef } from 'react';

import { NetworkBanner } from '@/components/NetworkBanner';
import {
  applyServiceWorkerUpdate,
  buildDiagnosticsSnapshot,
  copyDiagnosticsSnapshot,
  createBackup,
  cycleWebVitalsMode,
  exportDiagnosticsSnapshot,
  formatRelativeTimestamp,
  formatVitalValue,
  getLatestVitalSample,
  getProfileDetails,
  getProfileHeadline,
  modeLabelForVitals,
  ratingLabel,
  refreshDbHealth,
  requestSwHealth,
  restoreBackup,
  triggerRollback,
  useDiagnosticsStore
} from '@/features/diagnostics/runtimeDiagnostics';
import { useUiText } from '@/hooks/useUiText';
import { getLocale } from '@/i18n';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

const vitalOrder = ['cls', 'fcp', 'lcp', 'ttfb'] as const;

export function DiagnosticsShell() {
  const t = useUiText();
  const closeDiagnostics = useWorkspaceStore((state) => state.closeDiagnostics);
  const isOpen = useWorkspaceStore((state) => state.isDiagnosticsOpen);
  const {
    backups,
    backupsError,
    dbHealth,
    dbHealthError,
    dbHealthLoading,
    diagnosticsLog,
    profileReport,
    rollbackInFlight,
    serviceWorkerHealth,
    tabRole,
    webVitalsActive,
    webVitalsLog,
    webVitalsManualOverride,
    webVitalsSamples
  } = useDiagnosticsStore();

  const totalRecords = dbHealth
    ? Object.values(dbHealth.tables).reduce((sum, value) => sum + (value ?? 0), 0)
    : 0;
  const lastChange = dbHealth?.lastAudit ? formatRelativeTimestamp(dbHealth.lastAudit) : null;
  const dbSummary = dbHealthLoading
    ? t('diag_db_checking')
    : dbHealthError
      ? t('diag_db_error', 'ui', { error: dbHealthError })
      : dbHealth
        ? t('diag_db_summary', 'ui', {
            backups: dbHealth.backups,
            last: lastChange ?? t('diag_no_changes'),
            total: totalRecords
          })
        : t('diag_db_none');
  const panelRef = useRef<HTMLElement>(null);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleClickOutside = (e: MouseEvent) => {
      if (panelRef.current && !panelRef.current.contains(e.target as Node)) {
        closeDiagnostics();
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [isOpen, closeDiagnostics]);

  const latestSample = getLatestVitalSample();
  const webVitalsSummary = webVitalsActive
    ? latestSample
      ? t('vitals_last_update', 'ui', {
          time: new Date(latestSample.at).toLocaleTimeString(getLocale())
        })
      : t('vitals_no_data')
    : null;
  const swBackupAnswer = serviceWorkerHealth
    ? t(serviceWorkerHealth.backupAvailable ? 'answer_yes' : 'answer_no')
    : '–';
  const vitalsMode = modeLabelForVitals(webVitalsManualOverride);

  return (
    <>
      <NetworkBanner />
      <aside
        ref={panelRef}
        id="diagnostics-panel"
        className={`${isOpen ? 'absolute' : 'hidden'} right-4 top-16 z-[125] w-80 rounded-2xl border border-border bg-background p-4 shadow-2xl`}
      >
        <div className="flex items-center justify-between">
          <h2 className="text-sm font-semibold uppercase tracking-wide">{t('diagnostics')}</h2>
          <button
            id="sw-toggle-diagnostics"
            type="button"
            className="inline-flex h-8 w-8 items-center justify-center rounded-xl border border-border text-text-secondary transition hover:bg-surface hover:text-text-primary"
            aria-label={t('close')}
            onClick={closeDiagnostics}
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="mt-3 max-h-[calc(100vh-12rem)] overflow-y-auto space-y-2 pr-0.5 text-xs text-text-secondary">
          <div className="rounded-lg border border-border/50 p-2.5 space-y-1">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
              {t('diag_runtime')}
            </p>
            <div id="profile-banner" aria-live="polite" data-profile={profileReport?.profile}>
              <div id="profile-banner-headline" className="font-semibold text-text-primary">
                {profileReport
                  ? getProfileHeadline(profileReport.profile)
                  : t('diag_profile_unknown')}
              </div>
              <div id="profile-banner-details">
                {profileReport
                  ? getProfileDetails(profileReport, serviceWorkerHealth, tabRole)
                  : null}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-border/50 p-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted mb-1.5">
              {t('diag_sw')}
            </p>
            <div id="sw-diagnostics" className="space-y-0.5">
              <div id="sw-diag-version">
                {t('diag_sw_version', 'ui', { version: serviceWorkerHealth?.swVersion ?? '–' })}
              </div>
              <div id="sw-diag-cache">
                {t('diag_sw_name', 'ui', { name: serviceWorkerHealth?.cacheName || '–' })}
              </div>
              <div id="sw-diag-entries">
                {t('diag_sw_entries', 'ui', { count: serviceWorkerHealth?.cachedEntries ?? '–' })}
              </div>
              <div id="sw-diag-profile">
                {t('diag_sw_profile', 'ui', {
                  profile: serviceWorkerHealth?.profile?.profile || '–'
                })}
              </div>
              <div
                id="sw-diag-backup"
                data-status={serviceWorkerHealth?.backupAvailable ? 'ok' : 'warn'}
              >
                {t('diag_sw_copy', 'ui', { answer: swBackupAnswer })}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-border/50 p-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted mb-1.5">
              {t('diag_database')}
            </p>
            <div id="db-health-summary" className="mb-1">
              {dbSummary}
            </div>
            <div className="space-y-0.5">
              <div id="db-health-version">
                {t('diag_db_version', 'ui', { version: dbHealth?.version ?? '–' })}
              </div>
              <div id="db-health-backups">
                {t('diag_backups_count', 'ui', { count: dbHealth?.backups ?? '–' })}
              </div>
              <div id="db-health-lastAudit">
                {t('diag_last_change', 'ui', { last: lastChange ?? '–' })}
              </div>
            </div>
            <div className="mt-1.5 grid grid-cols-2 gap-x-3 gap-y-0.5">
              <div id="db-health-settings">settings: {dbHealth?.tables.settings ?? '–'}</div>
              <div id="db-health-files">files: {dbHealth?.tables.files ?? '–'}</div>
              <div id="db-health-audit">audit: {dbHealth?.tables.audit ?? '–'}</div>
              <div id="db-health-uiState">uiState: {dbHealth?.tables.uiState ?? '–'}</div>
              <div id="db-health-ldcSettings">
                ldcSettings: {dbHealth?.tables.ldcSettings ?? '–'}
              </div>
              <div id="db-health-ldcMappings">
                ldcMappings: {dbHealth?.tables.ldcMappings ?? '–'}
              </div>
            </div>
          </div>

          <div className="rounded-lg border border-border/50 p-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted mb-1.5">
              {t('diag_backups')}
            </p>
            <div id="db-backup-list" className="space-y-1.5">
              {backupsError ? (
                <div>{backupsError}</div>
              ) : backups.length === 0 ? (
                <div>{t('diag_backups_none')}</div>
              ) : (
                backups.map((backup) => (
                  <div
                    key={backup.id ?? backup.createdAt}
                    className="flex items-center justify-between gap-2 rounded-lg bg-surface/70 px-2.5 py-1.5"
                  >
                    <span className="min-w-0 truncate">
                      {backup.label || t('diag_backup_name', 'ui', { id: String(backup.id) })} (
                      {new Date(backup.createdAt).toLocaleString(getLocale())})
                    </span>
                    <button
                      type="button"
                      className="shrink-0 rounded-lg border border-border px-2 py-1 text-[11px] font-semibold transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40"
                      disabled={tabRole !== 'primary'}
                      onClick={() => {
                        void restoreBackup(backup);
                      }}
                    >
                      {t('diag_backup_restore')}
                    </button>
                  </div>
                ))
              )}
            </div>
          </div>

          <div className="rounded-lg border border-border/50 p-2.5">
            <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted mb-1.5">
              {t('diag_log')}
            </p>
            <div
              id="sw-diagnostics-log"
              className="rounded-lg bg-surface/70 p-2.5 whitespace-pre-line leading-relaxed"
            >
              {diagnosticsLog.length > 0 ? diagnosticsLog.join('\n') : t('diag_log_empty')}
            </div>
          </div>

          <div
            id="web-vitals-panel"
            className="rounded-lg border border-border/50 p-2.5 space-y-1.5"
          >
            <p className="text-[10px] font-semibold uppercase tracking-wide text-text-muted">
              {t('vitals_title')}
            </p>
            <div id="web-vitals-status">
              {t(webVitalsActive ? 'vitals_on' : 'vitals_off', 'ui', { mode: vitalsMode })}
            </div>
            <div id="web-vitals-summary">{webVitalsSummary}</div>
            <div className="space-y-0.5">
              {vitalOrder.map((name) => {
                const sample = webVitalsSamples[name];
                return (
                  <div key={name} className="grid grid-cols-2 gap-2">
                    <div id={`vital-${name}-rating`} data-rating={sample?.rating || 'unknown'}>
                      {name.toUpperCase()}: {sample ? ratingLabel(sample.rating) : '–'}
                    </div>
                    <div id={`vital-${name}-value`}>{sample ? formatVitalValue(sample) : '–'}</div>
                  </div>
                );
              })}
            </div>
            <div
              id="web-vitals-log"
              className="rounded-lg bg-surface/70 p-2.5 whitespace-pre-line leading-relaxed"
            >
              {webVitalsLog.length > 0
                ? webVitalsLog.join('\n')
                : t(webVitalsActive ? 'vitals_collecting' : 'vitals_log_empty')}
            </div>
          </div>
        </div>
        <div className="mt-4 flex flex-wrap gap-2">
          <button
            id="sw-refresh-health"
            type="button"
            className="rounded-xl border border-border px-3 py-2 text-xs font-semibold transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40"
            onClick={() => {
              requestSwHealth();
            }}
          >
            {t('diag_refresh_cache')}
          </button>
          <button
            id="sw-apply-update"
            type="button"
            className="rounded-xl border border-border px-3 py-2 text-xs font-semibold transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40"
            onClick={() => {
              void applyServiceWorkerUpdate();
            }}
          >
            {t('sw_apply_update')}
          </button>
          <button
            id="sw-trigger-rollback"
            type="button"
            className="rounded-xl border border-border px-3 py-2 text-xs font-semibold transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40"
            disabled={rollbackInFlight}
            onClick={() => {
              void triggerRollback();
            }}
          >
            {t('diag_rollback')}
          </button>
          <button
            id="db-refresh-health"
            type="button"
            className="rounded-xl border border-border px-3 py-2 text-xs font-semibold transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40"
            disabled={dbHealthLoading}
            onClick={() => {
              void refreshDbHealth(true);
            }}
          >
            {t('diag_refresh_db')}
          </button>
          <button
            id="db-create-backup"
            type="button"
            className="rounded-xl border border-border px-3 py-2 text-xs font-semibold transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40"
            onClick={() => {
              void createBackup();
            }}
          >
            {t('diag_create_backup')}
          </button>
          <button
            id="web-vitals-toggle"
            type="button"
            className="rounded-xl border border-border px-3 py-2 text-xs font-semibold transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40"
            disabled={tabRole !== 'primary'}
            onClick={() => {
              cycleWebVitalsMode();
            }}
          >
            {t('vitals_mode', 'ui', { mode: vitalsMode })}
          </button>
          <button
            id="copy-diagnostics"
            type="button"
            className="rounded-xl border border-border px-3 py-2 text-xs font-semibold transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40"
            onClick={() => {
              void copyDiagnosticsSnapshot(buildDiagnosticsSnapshot());
            }}
          >
            {t('copy')}
          </button>
          <button
            id="export-diagnostics"
            type="button"
            className="rounded-xl border border-border px-3 py-2 text-xs font-semibold transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-40"
            onClick={() => {
              exportDiagnosticsSnapshot(buildDiagnosticsSnapshot());
            }}
          >
            {t('diag_export')}
          </button>
        </div>
      </aside>
    </>
  );
}
