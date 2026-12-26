import {
  addAudit,
  deleteLdcMappingsDb,
  deleteLdcSettingsDb,
  loadLdcMappingsDb,
  loadLdcSettingsDb,
  saveLdcMappingsDb,
  saveLdcSettingsDb
} from './storage/db';

const LDC_SETTINGS_KEY = 'fm24-evaluator-ldc-v1'; // gitleaks:allow (localStorage key name, not a secret)
const LDC_MAPPINGS_KEY = 'fm24-evaluator-ldc-mappings-v1';

export async function loadMappings(): Promise<unknown> {
  try {
    const fromDb: unknown = await loadLdcMappingsDb();
    if (fromDb) return fromDb;
  } catch (error) {
    console.warn('[LDC] Dexie load mappings failed', error);
  }
  try {
    const raw = localStorage.getItem(LDC_MAPPINGS_KEY);
    const stored: unknown = raw ? JSON.parse(raw) : {};
    return stored;
  } catch (error) {
    console.warn('[LDC] Local load mappings failed', error);
    return {};
  }
}

export async function loadSettings(): Promise<unknown> {
  try {
    const fromDb: unknown = await loadLdcSettingsDb();
    if (fromDb) return fromDb;
  } catch (error) {
    console.warn('[LDC] Dexie load settings failed', error);
  }
  let raw: null | string = null;
  try {
    raw = localStorage.getItem(LDC_SETTINGS_KEY);
    const stored: unknown = raw ? JSON.parse(raw) : null;
    return stored;
  } catch (error) {
    console.warn('[LDC] Local load settings failed', error);
    // Text that does not parse goes on to validation, which keeps a copy of it.
    return raw;
  }
}

interface SaveTarget {
  auditAction: string;
  key: string;
  put: (data: unknown) => Promise<void>;
  read: () => Promise<unknown>;
  removeStale: () => Promise<void>;
}

/** Saves to IndexedDB and localStorage. False when the next load would not return `data`. */
async function saveToBoth(data: unknown, { auditAction, key, put, read, removeStale }: SaveTarget) {
  const hasDb = typeof indexedDB !== 'undefined';
  let isInDb = false;
  if (hasDb) {
    try {
      await put(data);
      isInDb = true;
    } catch (error) {
      console.warn(`[LDC] Dexie save failed (${key})`, error);
      addAudit(auditAction, { error: String(error), target: 'dexie' }, 'warn');
    }
  }
  try {
    localStorage.setItem(key, JSON.stringify(data));
  } catch (error) {
    console.warn(`[LDC] Local save failed (${key})`, error);
    addAudit(auditAction, { error: String(error), target: 'localStorage' }, 'warn');
    return isInDb;
  }
  if (isInDb || !hasDb) return true;

  // The database is read first, so its older record would hide the copy just written.
  try {
    await removeStale();
    return true;
  } catch (error) {
    console.warn(`[LDC] Dexie delete failed (${key})`, error);
  }
  // A database that cannot be read either is skipped by the next load.
  try {
    return !(await read());
  } catch {
    return true;
  }
}

export async function saveMappings(mappings: unknown) {
  return saveToBoth(mappings, {
    auditAction: 'ldc_mappings_save_error',
    key: LDC_MAPPINGS_KEY,
    put: saveLdcMappingsDb,
    read: loadLdcMappingsDb,
    removeStale: deleteLdcMappingsDb
  });
}

export async function saveSettings(data: unknown) {
  return saveToBoth(data, {
    auditAction: 'ldc_save_error',
    key: LDC_SETTINGS_KEY,
    put: saveLdcSettingsDb,
    read: loadLdcSettingsDb,
    removeStale: deleteLdcSettingsDb
  });
}
