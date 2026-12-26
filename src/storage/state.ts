import { DEFAULT_ROWS_PER_PAGE } from '../store/tableStore';

import {
  type BackupRecord,
  clearAll as clearDb,
  createDbBackup,
  loadLdcMappingsDb,
  loadLdcSettingsDb,
  loadUIStateDb,
  pruneAutomaticBackups,
  restoreDbBackup,
  saveUIStateDb
} from './db';

interface UIState {
  activeFilters: Record<string, any>;
  columnOrder: string[];
  columnWidths: Record<string, number>;
  currentSort: any;
  hiddenColumns: string[];
  pinnedColumns: string[];
  positionFilterMode: 'and' | 'or';
  possessionMap: [string, number][];
  roleFiltersEnabled: boolean;
  rowsPerPage: number;
}

const STATE_KEY = 'fm24-evaluator-state-v1';

// Every key this app writes to web storage starts with one of these; Hard Reset removes them all.
// A new key needs one of these prefixes or an entry here.
const APP_STORAGE_PREFIXES = [
  'fm24-evaluator-',
  'fm-evaluator-',
  'fm-feature-flags',
  'fm.',
  'fm_ocr_',
  'structureHash_',
  'bulkFormatSettings'
];

function removeAppKeys(storage: Storage) {
  Object.keys(storage)
    .filter((key) => APP_STORAGE_PREFIXES.some((prefix) => key.startsWith(prefix)))
    .forEach((key) => storage.removeItem(key));
}

export function clearAllState() {
  removeAppKeys(localStorage);
  removeAppKeys(sessionStorage);
  return clearDb();
}

// Web storage copies of database rows, read when the database has no row (see ldcStorage.ts).
const DB_COPIES = [
  { key: STATE_KEY, load: loadUIStateDb, table: 'uiState' },
  { key: 'fm24-evaluator-ldc-v1', load: loadLdcSettingsDb, table: 'ldcSettings' }, // gitleaks:allow (key name, not a secret)
  { key: 'fm24-evaluator-ldc-mappings-v1', load: loadLdcMappingsDb, table: 'ldcMappings' }
] as const;

/** The stored copy, or undefined when there is none that could be read back. */
function readCopy(key: string): unknown {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : undefined;
  } catch (error) {
    console.warn(`[State] Cannot read ${key}`, error);
    return undefined;
  }
}

/** A backup of what the app would load now, including values that only web storage holds. */
export function createStateBackup(label?: string) {
  const copies = Object.fromEntries(DB_COPIES.map(({ key, table }) => [table, readCopy(key)]));
  return createDbBackup(label, copies);
}

/**
 * Restores a backup and drops the web storage copies of the replaced rows, which would
 * otherwise bring the newer data back. A copy without a database row is the only one and stays.
 */
export async function restoreState(record: BackupRecord) {
  const replaced = await Promise.all(
    DB_COPIES.map(async ({ key, load }) => ((await load()) ? key : null))
  );
  await restoreDbBackup(record);
  // The restore is committed, so a copy that cannot be removed must not report it as failed.
  replaced.forEach((key) => {
    try {
      if (key) localStorage.removeItem(key);
    } catch (error) {
      console.warn(`[State] Cannot remove ${key}`, error);
    }
  });
  // Only now, because an earlier prune could delete the backup being restored.
  await pruneAutomaticBackups().catch((error: unknown) =>
    console.warn('[State] Cannot delete old automatic backups', error)
  );
}

export function loadUIState() {
  try {
    // Prefer Dexie if available
    return loadUIStateDb()
      .then((data) => {
        if (data) return data;
        const raw = localStorage.getItem(STATE_KEY);
        return raw ? JSON.parse(raw) : null;
      })
      .catch((error: unknown) => {
        console.warn('[State] Load (Dexie) failed', error);
        const raw = localStorage.getItem(STATE_KEY);
        return raw ? JSON.parse(raw) : null;
      });
  } catch (error) {
    console.warn('[State] Load failed', error);
    return null;
  }
}

export function saveUIState(partial: Partial<UIState>, processor: any) {
  try {
    const state: UIState = {
      activeFilters: partial.activeFilters || {},
      columnOrder: partial.columnOrder || [],
      columnWidths: partial.columnWidths || {},
      currentSort: partial.currentSort || null,
      hiddenColumns: partial.hiddenColumns || [],
      pinnedColumns: partial.pinnedColumns || [],
      positionFilterMode: partial.positionFilterMode || 'or',
      possessionMap:
        partial.possessionMap ||
        (processor?.teamPossessionMap ? [...processor.teamPossessionMap.entries()] : []),
      roleFiltersEnabled: partial.roleFiltersEnabled ?? false,
      rowsPerPage: partial.rowsPerPage ?? DEFAULT_ROWS_PER_PAGE
    };

    localStorage.setItem(STATE_KEY, JSON.stringify(state));

    // Also persist to Dexie (best-effort)
    saveUIStateDb(state).catch((error: unknown) =>
      console.warn('[State] Failed to save UI state to Dexie', error)
    );
  } catch (error) {
    console.warn('[State] Save failed', error);
  }
}
