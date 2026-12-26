import Dexie, { type Table } from 'dexie';

export interface AuditEntry {
  context?: any;
  createdAt: number;
  id?: number;
  level?: 'error' | 'info' | 'warn';
  message: string;
}

export interface BackupRecord {
  createdAt: number;
  id?: number;
  label?: string;
  payload: string; // base64
}

export interface DbHealthReport {
  backups: number;
  lastAudit?: number;
  tables: Record<string, number>;
  version: number;
}

export interface FileMetadata {
  id: string; // content hash or structure hash
  importedAt: number;
  name: string;
  size?: number;
  structureHash?: string;
}

export interface LdcMappingsRecord {
  id: string;
  mappings: any;
  updatedAt: number;
}

export interface LdcSettingsRecord {
  data: any;
  id: string;
  updatedAt: number;
}

export interface SettingsRecord {
  data: any;
  id: string;
  updatedAt: number;
}

export interface UIStateRecord {
  data: any;
  id: string;
  updatedAt: number;
}

/** Values held outside the database. Each one joins the backup only when its row is missing. */
export interface BackupCopies {
  ldcMappings?: unknown;
  ldcSettings?: unknown;
  uiState?: unknown;
}

interface BackupSnapshot {
  createdAt: number;
  tables: {
    audit: AuditEntry[];
    files: FileMetadata[];
    ldcMappings: LdcMappingsRecord[];
    ldcSettings: LdcSettingsRecord[];
    settings: SettingsRecord[];
    uiState: UIStateRecord[];
  };
  version: number;
}

type PrimitiveMap = Record<string, any>;

const DB_NAME = 'fm-evaluator';
const DB_VERSION = 5;
const AUTOMATIC_BACKUPS_KEPT = 3;
const BROADCAST_CHANNEL = 'fm-evaluator-dexie';
const broadcastChannel =
  typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel(BROADCAST_CHANNEL);

interface DbEvent {
  at: number;
  event: string;
  fromOtherTab?: boolean;
  payload?: PrimitiveMap | undefined;
  source: string;
}

type DbEventHandler = (message: DbEvent) => void;

// A channel does not deliver to itself, so subscribers in this tab are called directly.
const localHandlers = new Set<DbEventHandler>();

class AppDatabase extends Dexie {
  audit!: Table<AuditEntry, number>;
  backups!: Table<BackupRecord, number>;
  files!: Table<FileMetadata, string>;
  ldcMappings!: Table<LdcMappingsRecord, string>;
  ldcSettings!: Table<LdcSettingsRecord, string>;
  settings!: Table<SettingsRecord, string>;
  uiState!: Table<UIStateRecord, string>;

  constructor() {
    super(DB_NAME);
    this.version(1).stores({
      settings: 'id'
    });
    this.version(2).stores({
      audit: '++id, createdAt',
      files: 'id',
      settings: 'id'
    });
    this.version(3).stores({
      audit: '++id, createdAt',
      files: 'id',
      settings: 'id',
      uiState: 'id'
    });
    this.version(4).stores({
      audit: '++id, createdAt',
      files: 'id',
      ldcMappings: 'id',
      ldcSettings: 'id',
      settings: 'id',
      uiState: 'id'
    });
    this.version(5).stores({
      audit: '++id, createdAt',
      backups: '++id, createdAt',
      files: 'id',
      ldcMappings: 'id',
      ldcSettings: 'id',
      settings: 'id',
      uiState: 'id'
    });
  }
}

function decodePayload(encoded: string): unknown {
  const json =
    typeof atob === 'function'
      ? decodeURIComponent(escape(atob(encoded)))
      : Buffer.from(encoded, 'base64').toString('utf-8');
  return JSON.parse(json);
}

function emitDbEvent(event: string, payload?: PrimitiveMap) {
  const message = { at: Date.now(), event, payload, source: 'dexie' };
  // Queued, so that a failing subscriber cannot fail the write that reports here.
  localHandlers.forEach((handler) => queueMicrotask(() => handler(message)));
  broadcastChannel?.postMessage(message);
}

function encodePayload(input: object): string {
  const json = JSON.stringify(input);
  return typeof btoa === 'function'
    ? btoa(unescape(encodeURIComponent(json)))
    : Buffer.from(json, 'utf-8').toString('base64');
}

const db = new AppDatabase();

export async function addAudit(
  message: string,
  context?: any,
  level: 'error' | 'info' | 'warn' = 'info'
) {
  await db.audit.add({ context, createdAt: Date.now(), level, message });
  emitDbEvent('audit.added');
}

export async function clearAll() {
  await db.delete();
  emitDbEvent('db.cleared');
}

const withCopy = <Row extends { id: string }>(rows: Row[], copy: unknown, row: Row): Row[] =>
  copy === undefined || rows.some(({ id }) => id === row.id) ? rows : [...rows, row];

export async function createDbBackup(
  label?: string,
  copies: BackupCopies = {}
): Promise<BackupRecord> {
  const createdAt = Date.now();
  const snapshot: BackupSnapshot = {
    createdAt,
    tables: {
      audit: await db.audit.toArray(),
      files: await db.files.toArray(),
      ldcMappings: withCopy(await db.ldcMappings.toArray(), copies.ldcMappings, {
        id: 'mappings',
        mappings: copies.ldcMappings,
        updatedAt: createdAt
      }),
      ldcSettings: withCopy(await db.ldcSettings.toArray(), copies.ldcSettings, {
        data: copies.ldcSettings,
        id: 'ldc',
        updatedAt: createdAt
      }),
      settings: await db.settings.toArray(),
      uiState: withCopy(await db.uiState.toArray(), copies.uiState, {
        data: copies.uiState,
        id: 'ui',
        updatedAt: createdAt
      })
    },
    version: DB_VERSION
  };
  const payload = encodePayload(snapshot);
  const record: BackupRecord = { createdAt: snapshot.createdAt, label, payload };
  const id = await db.backups.add(record);
  const stored = { ...record, id };
  emitDbEvent('backup.created', { id, label });
  return stored;
}

export async function getDbHealth(): Promise<DbHealthReport> {
  const [
    settingsCount,
    filesCount,
    auditCount,
    uiStateCount,
    ldcSettingsCount,
    ldcMappingsCount,
    backupsCount
  ] = await Promise.all([
    db.settings.count(),
    db.files.count(),
    db.audit.count(),
    db.uiState.count(),
    db.ldcSettings.count(),
    db.ldcMappings.count(),
    db.backups?.count() ?? Promise.resolve(0)
  ]);
  const lastAudit = await db.audit.orderBy('createdAt').last();
  return {
    backups: backupsCount,
    lastAudit: lastAudit?.createdAt,
    tables: {
      audit: auditCount,
      files: filesCount,
      ldcMappings: ldcMappingsCount,
      ldcSettings: ldcSettingsCount,
      settings: settingsCount,
      uiState: uiStateCount
    },
    version: DB_VERSION
  };
}

/** All backups, newest first. */
export async function listDbBackups(): Promise<BackupRecord[]> {
  const backups = await db.backups.orderBy('createdAt').toArray();
  return backups.toReversed();
}

/** Deletes all but the newest automatic backups. Only the app labels a backup, never the user. */
export async function pruneAutomaticBackups(): Promise<void> {
  const backups = await listDbBackups();
  const automatic = backups.filter(({ label }) => label);
  await db.backups.bulkDelete(
    automatic
      .slice(AUTOMATIC_BACKUPS_KEPT)
      .map(({ id }) => id)
      .filter((id) => id !== undefined)
  );
}

export async function listFiles(): Promise<FileMetadata[]> {
  return db.files.toArray();
}

export async function loadLdcMappingsDb(): Promise<any | null> {
  if (!db.ldcMappings) return null;
  const record = await db.ldcMappings.get('mappings');
  return record ? record.mappings : null;
}

export async function loadLdcSettingsDb(): Promise<any | null> {
  if (!db.ldcSettings) return null;
  const record = await db.ldcSettings.get('ldc');
  return record ? record.data : null;
}

export async function loadSettings(): Promise<any | null> {
  const record = await db.settings.get('ui');
  return record ? record.data : null;
}

export async function loadUIStateDb(): Promise<any | null> {
  if (!db.uiState) return null;
  const record = await db.uiState.get('ui');
  return record ? record.data : null;
}

export async function restoreDbBackup(record: BackupRecord): Promise<void> {
  const snapshot = decodePayload(record.payload) as BackupSnapshot;
  if (!snapshot || typeof snapshot.version !== 'number') {
    throw new Error('Nieprawidłowa kopia zapasowa');
  }
  await (db as any).transaction(
    'rw',
    db.settings,
    db.files,
    db.audit,
    db.uiState,
    db.ldcSettings,
    db.ldcMappings,
    async () => {
      await Promise.all([
        db.settings.clear(),
        db.files.clear(),
        db.audit.clear(),
        db.uiState.clear(),
        db.ldcSettings.clear(),
        db.ldcMappings.clear()
      ]);
      await db.settings.bulkPut(snapshot.tables.settings);
      await db.files.bulkPut(snapshot.tables.files);
      await db.audit.bulkPut(snapshot.tables.audit);
      await db.uiState.bulkPut(snapshot.tables.uiState);
      await db.ldcSettings.bulkPut(snapshot.tables.ldcSettings);
      await db.ldcMappings.bulkPut(snapshot.tables.ldcMappings);
    }
  );
  emitDbEvent('backup.restored', { id: record.id });
}

export async function saveFileMetadata(meta: FileMetadata) {
  await db.files.put({ ...meta, importedAt: meta.importedAt ?? Date.now() });
  emitDbEvent('files.updated', { id: meta.id });
}

export async function saveLdcMappingsDb(mappings: any) {
  if (!db.ldcMappings) return;
  await db.ldcMappings.put({ id: 'mappings', mappings, updatedAt: Date.now() });
  emitDbEvent('ldc.mappings.updated');
}

export async function deleteLdcMappingsDb() {
  await db.ldcMappings.delete('mappings');
}

// Named sets of league mappings, kept as a second row of the mappings table (no schema change).
// Raw value: the caller parses it.
export async function loadLdcMappingTemplatesDb(): Promise<unknown> {
  const record = await db.ldcMappings.get('templates');
  return record ? record.mappings : null;
}

export async function saveLdcMappingTemplatesDb(templates: unknown) {
  await db.ldcMappings.put({ id: 'templates', mappings: templates, updatedAt: Date.now() });
}

// LDC settings/mappings
export async function saveLdcSettingsDb(data: any) {
  if (!db.ldcSettings) return;
  await db.ldcSettings.put({ data, id: 'ldc', updatedAt: Date.now() });
  emitDbEvent('ldc.settings.updated');
}

export async function deleteLdcSettingsDb() {
  await db.ldcSettings.delete('ldc');
}

export async function saveSettings(data: any) {
  await db.settings.put({ data, id: 'ui', updatedAt: Date.now() });
  emitDbEvent('settings.updated');
}

export async function saveUIStateDb(data: any) {
  if (!db.uiState) return;
  await db.uiState.put({ data, id: 'ui', updatedAt: Date.now() });
  emitDbEvent('uiState.updated');
}

export function subscribeToDbEvents(handler: DbEventHandler) {
  localHandlers.add(handler);
  const listener = (event: MessageEvent<DbEvent | null>) => {
    if (event.data?.source !== 'dexie') return;
    handler({ ...event.data, fromOtherTab: true });
  };
  broadcastChannel?.addEventListener('message', listener);
  return () => {
    localHandlers.delete(handler);
    broadcastChannel?.removeEventListener('message', listener);
  };
}
