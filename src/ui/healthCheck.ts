/**
 * Startup diagnostics for app capabilities
 * Reports what features are available/disabled based on environment
 */

import { getFeatureFlags } from '../config/featureFlags';
import { t } from '../i18n';

export interface HealthCheckItem {
  critical?: boolean;
  id: string;
  message: string;
  name: string;
  status: HealthCheckStatus;
}

export interface HealthCheckReport {
  duration: number;
  items: HealthCheckItem[];
  overall: HealthCheckStatus;
  profile: 'full' | 'lite' | 'ts-only';
  timestamp: number;
}

export type HealthCheckStatus = 'checking' | 'degraded' | 'ok' | 'unavailable';

export async function runHealthCheck(): Promise<HealthCheckReport> {
  const startTime = performance.now();
  const flags = getFeatureFlags();

  const checks = await Promise.all([
    checkCrossOriginIsolated(),
    checkIndexedDb(),
    checkServiceWorker(),
    checkOcrModels(),
    checkWebWorkers(),
    checkStorage(),
    checkNetwork()
  ]);

  const duration = performance.now() - startTime;

  // Determine overall status
  let overall: HealthCheckStatus = 'ok';
  const hasCriticalUnavailable = checks.some((c) => c.critical && c.status === 'unavailable');
  const hasUnavailable = checks.some((c) => c.status === 'unavailable');
  const hasDegraded = checks.some((c) => c.status === 'degraded');

  if (hasCriticalUnavailable) {
    overall = 'unavailable';
  } else if (hasUnavailable || hasDegraded) {
    overall = 'degraded';
  }

  return {
    duration,
    items: checks,
    overall,
    profile: flags.getProfile(),
    timestamp: Date.now()
  };
}

async function checkCrossOriginIsolated(): Promise<HealthCheckItem> {
  const isolated = typeof crossOriginIsolated !== 'undefined' && crossOriginIsolated;
  return {
    id: 'coop-coep',
    message: t(isolated ? 'health_isolation_ok' : 'health_isolation_missing'),
    name: 'COOP/COEP',
    status: isolated ? 'ok' : 'unavailable'
  };
}

async function checkIndexedDb(): Promise<HealthCheckItem> {
  const item = { id: 'indexeddb', name: 'IndexedDB' };
  if (typeof indexedDB === 'undefined') {
    const message = t('health_indexeddb_missing');
    return { ...item, critical: true, message, status: 'unavailable' };
  }

  try {
    const testDb = indexedDB.open('__fm_health_check__', 1);
    await new Promise<void>((resolve, reject) => {
      testDb.onerror = () => reject(testDb.error);
      testDb.onsuccess = () => {
        testDb.result.close();
        indexedDB.deleteDatabase('__fm_health_check__');
        resolve();
      };
    });
    return { ...item, message: t('health_indexeddb_ok'), status: 'ok' };
  } catch (error) {
    const message = t('health_indexeddb_failed', 'ui', { error: String(error) });
    return { ...item, critical: true, message, status: 'degraded' };
  }
}

async function checkNetwork(): Promise<HealthCheckItem> {
  const item = { id: 'network', name: t('health_network') };
  const { connection } = navigator as Navigator & {
    connection?: { effectiveType?: string; saveData?: boolean };
  };
  const type = connection?.effectiveType;

  if (!navigator.onLine) {
    return { ...item, message: t('health_network_offline'), status: 'unavailable' };
  }
  if (connection?.saveData === true) {
    return { ...item, message: t('health_network_save_data'), status: 'degraded' };
  }
  if (type && ['2g', 'slow-2g'].includes(type)) {
    const message = t('health_network_slow', 'ui', { type });
    return { ...item, message, status: 'degraded' };
  }

  const message = type
    ? t('health_network_online_type', 'ui', { type })
    : t('health_network_online');
  return { ...item, message, status: 'ok' };
}

async function checkOcrModels(): Promise<HealthCheckItem> {
  const item = { id: 'ocr', name: 'OCR (Tesseract)' };

  try {
    const response = await fetch('/vendor/tesseract/tesseract-core.wasm', { method: 'HEAD' });
    if (response.ok) return { ...item, message: t('health_ocr_ok'), status: 'ok' };
    return { ...item, message: t('health_ocr_missing'), status: 'degraded' };
  } catch {
    return { ...item, message: t('health_ocr_failed'), status: 'degraded' };
  }
}

async function checkServiceWorker(): Promise<HealthCheckItem> {
  const item = { id: 'service-worker', name: 'Service Worker' };
  if (!('serviceWorker' in navigator)) {
    return { ...item, message: t('health_sw_unsupported'), status: 'unavailable' };
  }

  try {
    const registration = await navigator.serviceWorker.getRegistration();
    if (!registration) {
      return { ...item, message: t('health_sw_none'), status: 'degraded' };
    }
    if (!registration.active) {
      return { ...item, message: t('health_sw_inactive'), status: 'degraded' };
    }
    return { ...item, message: t('health_sw_active'), status: 'ok' };
  } catch {
    return { ...item, message: t('health_sw_failed'), status: 'degraded' };
  }
}

async function checkStorage(): Promise<HealthCheckItem> {
  const item = { id: 'storage', name: t('health_storage') };
  if (!navigator.storage?.estimate) {
    return { ...item, message: t('health_storage_unknown'), status: 'degraded' };
  }

  try {
    const estimate = await navigator.storage.estimate();
    const used = Math.round((estimate.usage || 0) / 1024 / 1024);
    const quota = Math.round((estimate.quota || 0) / 1024 / 1024);
    const percent = quota > 0 ? Math.round((used / quota) * 100) : 0;
    const low = percent > 90;
    const message = t(low ? 'health_storage_low' : 'health_storage_used', 'ui', {
      percent,
      quota,
      used
    });
    return { ...item, message, status: low ? 'degraded' : 'ok' };
  } catch {
    return { ...item, message: t('health_storage_failed'), status: 'degraded' };
  }
}

async function checkWebWorkers(): Promise<HealthCheckItem> {
  const available = typeof Worker !== 'undefined';
  return {
    id: 'workers',
    message: t(available ? 'health_workers_ok' : 'health_workers_missing'),
    name: 'Web Workers',
    status: available ? 'ok' : 'unavailable'
  };
}

// Auto-run health check on startup
let startupReport: HealthCheckReport | null = null;

export function getStartupReport(): HealthCheckReport | null {
  return startupReport;
}

export async function initHealthCheck(): Promise<HealthCheckReport> {
  const report = await runHealthCheck();
  startupReport = report;

  if (report.overall === 'ok') {
    console.log('[HealthCheck] All systems OK', report);
  }

  return report;
}

// Export to window
if (typeof window !== 'undefined') {
  (window as any).healthCheck = {
    getStartupReport,
    init: initHealthCheck,
    run: runHealthCheck
  };
}
