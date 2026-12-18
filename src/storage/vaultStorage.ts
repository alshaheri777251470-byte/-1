import { CURRENT_SCHEMA_VERSION, createInitialState, DEFAULT_UNIT_CONFIGS } from '../data/initialState';
import { getRuntimePlatformLabel, isNativeIos, MortakizNativeVault } from '../native/mortakizNativeBridge';
import { ArchiveDocument, BackupSnapshot, EncryptedBackupBundle, MortakizState, TrashBinItem } from '../types/mortakiz';
import { deleteInternalIosFile, getIosSandboxFileStats, readInternalIosFile, saveBackupToIosSandbox, saveInternalIosFile } from './iosFileStorage';
import { KEYCHAIN_KEYS, keychainDelete, keychainGet, keychainSet } from './iosKeychainAuth';
import { opfsDeleteBlob, opfsGetBlob, opfsGetStats, opfsPutBlob } from './opfsStorage';
import { initSqliteDatabase, runSqliteIntegrityCheck, sqliteDeleteMeta, sqliteGetMeta, sqliteSetMeta } from './sqliteDatabase';
import { getSqliteSchemaSummary } from './sqliteSchema';

export const STORAGE_KEYS = {
  LEGACY_YAUMI: 'yaumireport-state-v2',
  MORTAKIZ_PLAIN: 'mortakiz_state_v3',
  VAULT: 'sharnamah_encrypted_vault_v1',
  PIN_HASH: 'sharnamah_owner_pin_hash_v1',
  VERIFIER: 'sharnamah_owner_pbkdf2_verifier_v2',
  SALT: 'sharnamah_vault_salt_v1',
  BACKUPS: 'sharnamah_local_backups_v1',
  CORRUPT_RAW: 'mortakiz_corrupt_raw_backup_v1',
  DRAFT: 'mortakiz_draft_autosave_v1',
  PREFS: 'mortakiz_prefs_v1',
  BIOMETRIC_META: 'mortakiz_biometric_meta_v1',
  BIOMETRIC_WRAP_KEY: 'mortakiz_biometric_wrap_key_v1',
  BIOMETRIC_WRAPPED_VAULT_KEY: 'mortakiz_biometric_wrapped_vault_key_v1',
};

export interface LightweightPrefs {
  hasVault?: boolean;
  hasPlain?: boolean;
  lastTheme?: string;
  pinKeypadPreferred?: boolean;
}

export function readLightweightPrefs(): LightweightPrefs {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.PREFS);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? (parsed as LightweightPrefs) : {};
  } catch {
    return {};
  }
}

export function writeLightweightPrefs(patch: Partial<LightweightPrefs>): void {
  try {
    const next = { ...readLightweightPrefs(), ...patch };
    localStorage.setItem(STORAGE_KEYS.PREFS, JSON.stringify(next));
  } catch {
    // Ignore lightweight pref write errors
  }
}

export interface LocalBackupItem {
  id: string;
  createdAt: string;
  reason: string;
  schemaVersion: number;
  totalRecords: number;
  villagesCount: number;
  checksum: string;
  encrypted?: boolean;
  encryptedSnapshot?: string;
  snapshot?: MortakizState;
}

export interface StorageHealthReport {
  ok: boolean;
  autoSaveHalted: boolean;
  corruptionDetected: boolean;
  corruptedKeys: string[];
  lastError: string | null;
  lastSavedAt: string | null;
  usedBytes: number;
  legacyKeyPresent: boolean;
  encryptedVaultActive: boolean;
  backupsCount: number;
  indexedDbActive?: boolean;
  indexedDbVersion?: number;
  storagePersisted?: boolean | null;
  storageUsageBytes?: number;
  storageQuotaBytes?: number;
  opfsSupported?: boolean;
  opfsAccessible?: boolean;
  opfsFilesCount?: number;
  opfsBytes?: number;
  attachmentMetaCount?: number;
  searchIndexCount?: number;
  cacheNames?: string[];
  cacheEntriesCount?: number;
  runtimePlatform?: 'ios-native' | 'android-native' | 'web-browser';
  nativeIosActive?: boolean;
  independentFromSafari?: boolean;
  sqliteActive?: boolean;
  sqliteSchemaVersion?: number;
  sqliteIntegrityOk?: boolean;
  sqliteForeignKeysOk?: boolean;
  sqliteTablesCount?: number;
  sqliteIndexesCount?: number;
  sqliteForeignKeysCount?: number;
  sqliteIncompleteOpsRecovered?: number;
  iosSandboxFilesCount?: number;
  iosSandboxBytes?: number;
  iosKeychainActive?: boolean;
  iosDatabaseDir?: string;
  iosVaultFilesDir?: string;
}

export function countRecordsByModule(state: MortakizState): Record<string, number> {
  return {
    villages: state.villages.length,
    censusRecords: state.censusRecords.length,
    residents: state.residents.length,
    figures: state.figures.length,
    schools: state.schools.length,
    teachers: state.teachers.length,
    educationPrograms: state.educationPrograms.length,
    mosques: state.mosques.length,
    facilities: state.facilities.length,
    units: state.units.length,
    tasks: state.tasks.length,
    projects: state.projects.length,
    studies: state.studies.length,
    dailyActivities: state.dailyActivities.length,
    councils: state.councils.length,
    fieldVisits: state.fieldVisits.length,
    meetings: state.meetings.length,
    courses: state.courses.length,
    reportsAndIssues: state.reportsAndIssues.length,
    socialAffairs: state.socialAffairs.length,
    safetyIncidents: state.safetyIncidents.length,
    catalogItems: state.catalogItems.length,
    archive: state.archive.length,
    customSections: state.customSections.length,
    structuredReports: (state.structuredReports || []).length,
  };
}

export function getTotalRecordsCount(state: MortakizState): number {
  const counts = countRecordsByModule(state);
  return Object.values(counts).reduce((sum, n) => sum + n, 0);
}

export async function sha256Hex(text: string): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
    return Array.from(new Uint8Array(buf))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let hash = 2166136261;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash += (hash << 1) + (hash << 4) + (hash << 7) + (hash << 8) + (hash << 24);
  }
  return ('0000000' + (hash >>> 0).toString(16)).slice(-8);
}

export async function deriveAesKey(pin: string, saltBytes: Uint8Array, extractable = false): Promise<CryptoKey> {
  const baseKey = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'PBKDF2', salt: saltBytes as BufferSource, iterations: 100000, hash: 'SHA-256' },
    baseKey,
    { name: 'AES-GCM', length: 256 },
    extractable,
    ['encrypt', 'decrypt']
  );
}

// Strong PBKDF2 authentication verifier (distinct domain tag so it never reveals raw password or AES key material)
export async function deriveAuthVerifier(password: string, saltBytes: Uint8Array): Promise<string> {
  if (typeof crypto !== 'undefined' && crypto.subtle) {
    const baseKey = await crypto.subtle.importKey(
      'raw',
      new TextEncoder().encode(`mortakiz-auth-v2:${password}`),
      'PBKDF2',
      false,
      ['deriveBits']
    );
    const bits = await crypto.subtle.deriveBits(
      { name: 'PBKDF2', salt: saltBytes as BufferSource, iterations: 100000, hash: 'SHA-256' },
      baseKey,
      256
    );
    return Array.from(new Uint8Array(bits))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  return sha256Hex(`mortakiz-auth-v2:${password}:${bytesToB64(saltBytes)}`);
}

export function bytesToB64(bytes: Uint8Array): string {
  // Chunked conversion avoids call-stack overflow on large blobs in iOS Safari
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...sub));
  }
  return btoa(parts.join(''));
}

export function b64ToBytes(b64: string): Uint8Array {
  const bin = atob(b64);
  const arr = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
  return arr;
}

export async function encryptStringWithKey(plainText: string, key: CryptoKey): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plainText);
  const cipher = await crypto.subtle.encrypt({ name: 'AES-GCM', iv }, key, encoded);
  return JSON.stringify({
    v: 2,
    iv: bytesToB64(iv),
    data: bytesToB64(new Uint8Array(cipher)),
    updatedAt: new Date().toISOString(),
  });
}

export async function decryptStringWithKey(payloadJson: string, key: CryptoKey): Promise<string> {
  const parsed = JSON.parse(payloadJson) as { iv: string; data: string };
  const plainBuf = await crypto.subtle.decrypt(
    { name: 'AES-GCM', iv: b64ToBytes(parsed.iv) as BufferSource },
    key,
    b64ToBytes(parsed.data) as BufferSource
  );
  return new TextDecoder().decode(plainBuf);
}

// ------------------------------------------------------------------
// IndexedDB v4 Primary Persistence (kv + drafts + blobs + indexed metadata/search/versions)
// ------------------------------------------------------------------
export const IDB_NAME = 'SharnamahVaultDB';
export const IDB_VERSION = 4;
export type IdbStoreName = 'kv' | 'blobs' | 'drafts' | 'attachment_meta' | 'search_index' | 'app_versions';

export interface AttachmentMetaRecord {
  id: string;
  docId?: string;
  recordType: 'archive' | 'structuredReport' | 'custom' | 'other';
  villageId?: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  storageBackend: 'opfs' | 'idb';
  encrypted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface SearchIndexRecord {
  id: string;
  module: string;
  villageId: string;
  date: string;
  title: string;
  subtitle: string;
  tokens: string;
}

export interface AppVersionEntry {
  version: string;
  installedAt: string;
  previousVersion?: string;
  note: string;
  rollbackBackupId?: string;
}

function openVaultDB(): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    try {
      if (typeof indexedDB === 'undefined') {
        resolve(null);
        return;
      }
      const req = indexedDB.open(IDB_NAME, IDB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('kv')) {
          db.createObjectStore('kv');
        }
        if (!db.objectStoreNames.contains('blobs')) {
          db.createObjectStore('blobs');
        }
        if (!db.objectStoreNames.contains('drafts')) {
          db.createObjectStore('drafts');
        }
        if (!db.objectStoreNames.contains('attachment_meta')) {
          const metaStore = db.createObjectStore('attachment_meta', { keyPath: 'id' });
          metaStore.createIndex('by_recordType', 'recordType', { unique: false });
          metaStore.createIndex('by_villageId', 'villageId', { unique: false });
          metaStore.createIndex('by_storageBackend', 'storageBackend', { unique: false });
          metaStore.createIndex('by_createdAt', 'createdAt', { unique: false });
        }
        if (!db.objectStoreNames.contains('search_index')) {
          const searchStore = db.createObjectStore('search_index', { keyPath: 'id' });
          searchStore.createIndex('by_module', 'module', { unique: false });
          searchStore.createIndex('by_villageId', 'villageId', { unique: false });
          searchStore.createIndex('by_date', 'date', { unique: false });
        }
        if (!db.objectStoreNames.contains('app_versions')) {
          db.createObjectStore('app_versions', { keyPath: 'version' });
        }
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => resolve(null);
    } catch {
      resolve(null);
    }
  });
}

export async function idbGet<T = string>(storeName: IdbStoreName, key: string): Promise<T | null> {
  const db = await openVaultDB();
  if (!db) return null;
  try {
    return await new Promise<T | null>((resolve) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).get(key);
      req.onsuccess = () => resolve(req.result !== undefined ? (req.result as T) : null);
      req.onerror = () => resolve(null);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
      tx.onabort = () => db.close();
    });
  } catch {
    db.close();
    return null;
  }
}

export async function idbGetAll<T = unknown>(storeName: IdbStoreName): Promise<T[]> {
  const db = await openVaultDB();
  if (!db) return [];
  try {
    return await new Promise<T[]>((resolve) => {
      const tx = db.transaction(storeName, 'readonly');
      const req = tx.objectStore(storeName).getAll();
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as T[]) : []);
      req.onerror = () => resolve([]);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
      tx.onabort = () => db.close();
    });
  } catch {
    db.close();
    return [];
  }
}

export async function idbPut(storeName: IdbStoreName, key: string | undefined, val: unknown): Promise<boolean> {
  const db = await openVaultDB();
  if (!db) return false;
  try {
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(storeName, 'readwrite');
      const store = tx.objectStore(storeName);
      if (store.keyPath) {
        store.put(val);
      } else {
        store.put(val, key);
      }
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
      tx.onabort = () => {
        db.close();
        resolve(false);
      };
    });
  } catch {
    db.close();
    return false;
  }
}

export async function idbDelete(storeName: IdbStoreName, key: string): Promise<boolean> {
  const db = await openVaultDB();
  if (!db) return false;
  try {
    return await new Promise<boolean>((resolve) => {
      const tx = db.transaction(storeName, 'readwrite');
      tx.objectStore(storeName).delete(key);
      tx.oncomplete = () => {
        db.close();
        resolve(true);
      };
      tx.onerror = () => {
        db.close();
        resolve(false);
      };
      tx.onabort = () => {
        db.close();
        resolve(false);
      };
    });
  } catch {
    db.close();
    return false;
  }
}

export async function saveAppVersionHistory(entry: AppVersionEntry): Promise<boolean> {
  if (isNativeIos()) {
    const existing = await getAppVersionHistory();
    const filtered = existing.filter((x) => x.version !== entry.version);
    const next = [entry, ...filtered].slice(0, 20);
    return sqliteSetMeta('app_versions_history_v1', JSON.stringify(next), false);
  }
  return idbPut('app_versions', undefined, entry);
}

export async function getAppVersionHistory(): Promise<AppVersionEntry[]> {
  if (isNativeIos()) {
    const raw = await sqliteGetMeta('app_versions_history_v1');
    if (raw) {
      try {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return (parsed as AppVersionEntry[]).sort((a, b) =>
            (b.installedAt || '').localeCompare(a.installedAt || '')
          );
        }
      } catch {
        return [];
      }
    }
    return [];
  }
  const list = await idbGetAll<AppVersionEntry>('app_versions');
  return list.sort((a, b) => (b.installedAt || '').localeCompare(a.installedAt || ''));
}

export async function syncSearchAndAttachmentIndexes(state: MortakizState): Promise<void> {
  if (isNativeIos()) return;
  const db = await openVaultDB();
  if (!db) return;
  try {
    const searchItems: SearchIndexRecord[] = [];
    const pushSearch = (id: string, module: string, villageId: string, date: string, title: string, subtitle: string, rawTokens: string) => {
      searchItems.push({
        id,
        module,
        villageId: villageId || '',
        date: date || '',
        title,
        subtitle,
        tokens: rawTokens.toLowerCase(),
      });
    };

    state.villages.filter((v) => !v.archived).forEach((v) =>
      pushSearch(`v_${v.id}`, 'villages', v.id, v.updatedAt || '', v.name, `${v.pop} نسمة`, `${v.name} ${v.code} ${v.location}`)
    );
    state.schools.filter((s) => !s.archived).forEach((s) =>
      pushSearch(`s_${s.id}`, 'schools', s.villageId || '', s.updatedAt || '', s.name, s.village, `${s.name} ${s.village} ${s.principal}`)
    );
    state.mosques.filter((m) => !m.archived).forEach((m) =>
      pushSearch(`m_${m.id}`, 'mosques', m.villageId || '', m.updatedAt || '', m.name, m.village, `${m.name} ${m.village} ${m.khatib}`)
    );
    state.facilities.filter((f) => !f.archived).forEach((f) =>
      pushSearch(`f_${f.id}`, 'facilities', f.villageId || '', f.updatedAt || '', f.name, f.village, `${f.name} ${f.category} ${f.village}`)
    );
    state.projects.filter((p) => !p.archived).forEach((p) =>
      pushSearch(`p_${p.id}`, 'projects', p.villageId || '', p.startDate, p.name, p.village, `${p.name} ${p.type} ${p.village}`)
    );
    state.dailyActivities.filter((a) => !a.archived).forEach((a) =>
      pushSearch(`a_${a.id}`, 'dailyActivities', a.villageId || '', a.date, a.title, a.village, `${a.title} ${a.works} ${a.village}`)
    );
    state.archive.filter((d) => !d.archived).forEach((d) =>
      pushSearch(`d_${d.id}`, 'archive', d.villageId || '', d.date, d.title, d.linkedTo, `${d.title} ${d.linkedTo} ${d.keywords || ''}`)
    );
    (state.structuredReports || []).filter((r) => !r.archived).forEach((r) =>
      pushSearch(
        `sr_${r.id}`,
        'structuredReports',
        r.villageId || '',
        r.reportDate,
        `تقرير ${r.reportType} (${r.reportDate})`,
        r.villageName,
        `${r.reportDate} ${r.reportType} ${r.uzlah} ${r.villageName} ${r.reporterName}`
      )
    );

    await new Promise<void>((resolve) => {
      const tx = db.transaction(['search_index', 'attachment_meta'], 'readwrite');
      const searchStore = tx.objectStore('search_index');
      searchStore.clear();
      searchItems.forEach((item) => searchStore.put(item));

      const metaStore = tx.objectStore('attachment_meta');
      state.archive.forEach((doc) => {
        if (doc.blobId) {
          const req = metaStore.get(doc.blobId);
          req.onsuccess = () => {
            if (!req.result) {
              const fallbackMeta: AttachmentMetaRecord = {
                id: doc.blobId!,
                docId: doc.id,
                recordType: 'archive',
                villageId: doc.villageId || '',
                fileName: doc.fileName || 'attachment',
                mimeType: doc.fileType || 'application/octet-stream',
                sizeBytes: doc.fileSize || 0,
                storageBackend: 'idb',
                encrypted: Boolean(doc.blobEncrypted),
                createdAt: doc.createdAt || new Date().toISOString(),
                updatedAt: doc.updatedAt || new Date().toISOString(),
              };
              metaStore.put(fallbackMeta);
            }
          };
        }
      });

      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
      tx.onabort = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    db.close();
  }
}

export async function getIndexedAttachmentMeta(): Promise<AttachmentMetaRecord[]> {
  return idbGetAll<AttachmentMetaRecord>('attachment_meta');
}

export async function querySearchIndexByModule(moduleName: string): Promise<SearchIndexRecord[]> {
  const db = await openVaultDB();
  if (!db) return [];
  try {
    return await new Promise<SearchIndexRecord[]>((resolve) => {
      const tx = db.transaction('search_index', 'readonly');
      const idx = tx.objectStore('search_index').index('by_module');
      const req = idx.getAll(moduleName);
      req.onsuccess = () => resolve(Array.isArray(req.result) ? (req.result as SearchIndexRecord[]) : []);
      req.onerror = () => resolve([]);
      tx.oncomplete = () => db.close();
      tx.onerror = () => db.close();
    });
  } catch {
    db.close();
    return [];
  }
}

export function saveToIndexedDB(key: string, val: string): void {
  idbPut('kv', key, val).catch(() => {});
}

// Primary write to IndexedDB with read-back verification.
// Heavy database & vault records live in IndexedDB only (never dumped into localStorage unless IndexedDB is unavailable).
export async function writePrimaryVaultRecord(
  key: string,
  serialized: string
): Promise<{ ok: boolean; savedToIdb: boolean; savedToLocalMirror: boolean; error?: string }> {
  // Native iOS: route auth keys to Apple Keychain and database records to SQLite (100% independent of Safari)
  if (isNativeIos()) {
    const isAuthKey =
      key === STORAGE_KEYS.SALT ||
      key === STORAGE_KEYS.VERIFIER ||
      key === STORAGE_KEYS.PIN_HASH;
    if (isAuthKey) {
      const kcKey =
        key === STORAGE_KEYS.SALT
          ? KEYCHAIN_KEYS.SALT
          : key === STORAGE_KEYS.VERIFIER
            ? KEYCHAIN_KEYS.VERIFIER
            : 'mortakiz_kc_legacy_pin_v1';
      const kcOk = await keychainSet(kcKey, serialized);
      if (kcOk) {
        await sqliteSetMeta(`kc_backup_${key}`, serialized, false);
        return { ok: true, savedToIdb: true, savedToLocalMirror: false };
      }
    }
    const sqlOk = await sqliteSetMeta(key, serialized, key === STORAGE_KEYS.VAULT);
    if (sqlOk) {
      return { ok: true, savedToIdb: true, savedToLocalMirror: false };
    }
    return {
      ok: false,
      savedToIdb: false,
      savedToLocalMirror: false,
      error: 'تعذر الحفظ في قاعدة بيانات SQLite أو Keychain داخل التطبيق.',
    };
  }

  let savedToIdb = false;
  let savedToLocalMirror = false;

  const putOk = await idbPut('kv', key, serialized);
  if (putOk) {
    const verify = await idbGet<string>('kv', key);
    if (verify === serialized) {
      savedToIdb = true;
    }
  }

  const isHeavyPrimaryKey =
    key === STORAGE_KEYS.VAULT || key === STORAGE_KEYS.MORTAKIZ_PLAIN || key === STORAGE_KEYS.BACKUPS;

  if (savedToIdb) {
    // Update tiny boot marker in localStorage & remove heavy duplicate payload if previously mirrored
    if (key === STORAGE_KEYS.VAULT) {
      writeLightweightPrefs({ hasVault: true, hasPlain: false });
      try {
        localStorage.removeItem(STORAGE_KEYS.VAULT);
        localStorage.removeItem(STORAGE_KEYS.MORTAKIZ_PLAIN);
      } catch {
        // Ignore cleanup failure
      }
    } else if (key === STORAGE_KEYS.MORTAKIZ_PLAIN) {
      writeLightweightPrefs({ hasPlain: true });
      try {
        localStorage.removeItem(STORAGE_KEYS.MORTAKIZ_PLAIN);
      } catch {
        // Ignore cleanup failure
      }
    } else if (!isHeavyPrimaryKey) {
      // Keep small auth metadata keys (SALT / VERIFIER) mirrored safely for fast boot check
      try {
        localStorage.setItem(key, serialized);
        if (localStorage.getItem(key) === serialized) {
          savedToLocalMirror = true;
        }
      } catch {
        // Ignore quota
      }
    }
    return { ok: true, savedToIdb: true, savedToLocalMirror };
  }

  // Fallback only if IndexedDB itself failed/unavailable
  try {
    localStorage.setItem(key, serialized);
    if (localStorage.getItem(key) === serialized) {
      savedToLocalMirror = true;
    }
  } catch {
    // Ignored
  }

  if (savedToLocalMirror) {
    return { ok: true, savedToIdb: false, savedToLocalMirror: true };
  }
  return {
    ok: false,
    savedToIdb: false,
    savedToLocalMirror: false,
    error: 'تعذر الحفظ في قاعدة بيانات IndexedDB أو التخزين المحلي.',
  };
}

export async function readPrimaryVaultRecord(key: string): Promise<string | null> {
  if (isNativeIos()) {
    const isAuthKey =
      key === STORAGE_KEYS.SALT ||
      key === STORAGE_KEYS.VERIFIER ||
      key === STORAGE_KEYS.PIN_HASH;
    if (isAuthKey) {
      const kcKey =
        key === STORAGE_KEYS.SALT
          ? KEYCHAIN_KEYS.SALT
          : key === STORAGE_KEYS.VERIFIER
            ? KEYCHAIN_KEYS.VERIFIER
            : 'mortakiz_kc_legacy_pin_v1';
      const kcVal = await keychainGet(kcKey);
      if (typeof kcVal === 'string') return kcVal;
    }
    const sqlVal = await sqliteGetMeta(key);
    if (typeof sqlVal === 'string') return sqlVal;
    // Non-destructive legacy fallback during initial migration
    const legacyIdb = await idbGet<string>('kv', key);
    if (typeof legacyIdb === 'string') return legacyIdb;
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  const fromIdb = await idbGet<string>('kv', key);
  if (typeof fromIdb === 'string') return fromIdb;
  try {
    const fromLs = localStorage.getItem(key);
    if (typeof fromLs === 'string') {
      await idbPut('kv', key, fromLs);
      return fromLs;
    }
  } catch {
    // Ignore
  }
  return null;
}

export async function deletePrimaryVaultRecord(key: string): Promise<void> {
  if (isNativeIos()) {
    if (key === STORAGE_KEYS.SALT) await keychainDelete(KEYCHAIN_KEYS.SALT);
    if (key === STORAGE_KEYS.VERIFIER) await keychainDelete(KEYCHAIN_KEYS.VERIFIER);
    if (key === STORAGE_KEYS.PIN_HASH) await keychainDelete('mortakiz_kc_legacy_pin_v1');
    await sqliteDeleteMeta(key);
  }
  await idbDelete('kv', key);
  if (key === STORAGE_KEYS.VAULT) {
    writeLightweightPrefs({ hasVault: false });
  } else if (key === STORAGE_KEYS.MORTAKIZ_PLAIN) {
    writeLightweightPrefs({ hasPlain: false });
  }
  try {
    localStorage.removeItem(key);
  } catch {
    // Ignore
  }
}

// Storage Persistence API & Quota Diagnostics
export async function requestPersistentStorage(): Promise<{ supported: boolean; persisted: boolean }> {
  try {
    if (typeof navigator === 'undefined' || !navigator.storage) {
      return { supported: false, persisted: false };
    }
    if (typeof navigator.storage.persist === 'function') {
      const granted = await navigator.storage.persist();
      if (granted) return { supported: true, persisted: true };
    }
    if (typeof navigator.storage.persisted === 'function') {
      const already = await navigator.storage.persisted();
      return { supported: true, persisted: already };
    }
    return { supported: false, persisted: false };
  } catch {
    return { supported: false, persisted: false };
  }
}

export async function getCacheApiDiagnostics(): Promise<{ cacheNames: string[]; entriesCount: number }> {
  try {
    if (typeof caches === 'undefined') {
      return { cacheNames: [], entriesCount: 0 };
    }
    const cacheNames = await caches.keys();
    let entriesCount = 0;
    for (const name of cacheNames) {
      try {
        const cache = await caches.open(name);
        const keys = await cache.keys();
        entriesCount += keys.length;
      } catch {
        // Ignore single cache inspection failure
      }
    }
    return { cacheNames, entriesCount };
  } catch {
    return { cacheNames: [], entriesCount: 0 };
  }
}

export async function getStorageDiagnostics(): Promise<{
  indexedDbSupported: boolean;
  indexedDbVersion: number;
  persisted: boolean | null;
  usageBytes: number;
  quotaBytes: number;
  opfsSupported: boolean;
  opfsAccessible: boolean;
  opfsFilesCount: number;
  opfsBytes: number;
  attachmentMetaCount: number;
  searchIndexCount: number;
  cacheNames: string[];
  cacheEntriesCount: number;
  runtimePlatform: 'ios-native' | 'android-native' | 'web-browser';
  nativeIosActive: boolean;
  independentFromSafari: boolean;
  sqliteActive: boolean;
  sqliteSchemaVersion: number;
  sqliteIntegrityOk: boolean;
  sqliteForeignKeysOk: boolean;
  sqliteTablesCount: number;
  sqliteIndexesCount: number;
  sqliteForeignKeysCount: number;
  sqliteIncompleteOpsRecovered: number;
  iosSandboxFilesCount: number;
  iosSandboxBytes: number;
  iosKeychainActive: boolean;
  iosDatabaseDir: string;
  iosVaultFilesDir: string;
}> {
  const indexedDbSupported = typeof indexedDB !== 'undefined';
  const runtimePlatform = getRuntimePlatformLabel();
  const nativeIosActive = isNativeIos();
  const schemaSummary = getSqliteSchemaSummary();
  let persisted: boolean | null = nativeIosActive ? true : null;
  let usageBytes = 0;
  let quotaBytes = 0;

  try {
    if (typeof navigator !== 'undefined' && navigator.storage) {
      if (!nativeIosActive && typeof navigator.storage.persisted === 'function') {
        persisted = await navigator.storage.persisted();
      }
      if (typeof navigator.storage.estimate === 'function') {
        const est = await navigator.storage.estimate();
        usageBytes = Number(est.usage || 0);
        quotaBytes = Number(est.quota || 0);
      }
    }
  } catch {
    // Ignore estimate errors in restricted contexts
  }

  const [opfsStats, metaList, searchList, cacheInfo, sqliteReport, iosFileStats, sandboxDiag] = await Promise.all([
    opfsGetStats(),
    getIndexedAttachmentMeta(),
    idbGetAll<SearchIndexRecord>('search_index'),
    getCacheApiDiagnostics(),
    runSqliteIntegrityCheck(),
    getIosSandboxFileStats(),
    nativeIosActive
      ? MortakizNativeVault.getSandboxDiagnostics().catch(() => null)
      : Promise.resolve(null),
  ]);

  if (nativeIosActive && sandboxDiag && sandboxDiag.freeStorageBytes > 0) {
    quotaBytes = sandboxDiag.totalStorageBytes || quotaBytes;
    usageBytes = iosFileStats.totalBytes;
  }

  return {
    indexedDbSupported,
    indexedDbVersion: IDB_VERSION,
    persisted,
    usageBytes,
    quotaBytes,
    opfsSupported: opfsStats.supported,
    opfsAccessible: opfsStats.accessible,
    opfsFilesCount: opfsStats.filesCount,
    opfsBytes: opfsStats.totalBytes,
    attachmentMetaCount: metaList.length,
    searchIndexCount: searchList.length,
    cacheNames: cacheInfo.cacheNames,
    cacheEntriesCount: cacheInfo.entriesCount,
    runtimePlatform,
    nativeIosActive,
    independentFromSafari: Boolean(nativeIosActive && sandboxDiag?.independentFromSafari !== false),
    sqliteActive: sqliteReport.available,
    sqliteSchemaVersion: schemaSummary.schemaVersion,
    sqliteIntegrityOk: sqliteReport.integrityOk,
    sqliteForeignKeysOk: sqliteReport.foreignKeysOk,
    sqliteTablesCount: schemaSummary.tablesCount,
    sqliteIndexesCount: schemaSummary.indexesCount,
    sqliteForeignKeysCount: schemaSummary.foreignKeysCount,
    sqliteIncompleteOpsRecovered: sqliteReport.incompleteOpsRecovered,
    iosSandboxFilesCount: iosFileStats.filesCount,
    iosSandboxBytes: iosFileStats.totalBytes,
    iosKeychainActive: nativeIosActive,
    iosDatabaseDir: sandboxDiag?.databaseDirectory || 'Library/CapacitorDatabase (iOS App Sandbox)',
    iosVaultFilesDir: sandboxDiag?.vaultFilesDirectory || 'Documents/mortakiz_vault (iOS App Sandbox)',
  };
}

// Non-destructive sync & migration on boot (IndexedDB primary, preserves legacy yaumireport-state-v2)
export async function syncAuthAndVaultFromIndexedDB(): Promise<{
  indexedDbReady: boolean;
  recoveredVaultFromIdb: boolean;
  recoveredPlainState: MortakizState | null;
  backupsCount: number;
}> {
  const db = await openVaultDB();
  if (!db) {
    return {
      indexedDbReady: false,
      recoveredVaultFromIdb: false,
      recoveredPlainState: null,
      backupsCount: getLocalBackups().length,
    };
  }
  db.close();

  const keysToSync = [
    STORAGE_KEYS.SALT,
    STORAGE_KEYS.VERIFIER,
    STORAGE_KEYS.PIN_HASH,
    STORAGE_KEYS.CORRUPT_RAW,
    STORAGE_KEYS.LEGACY_YAUMI,
  ];

  for (const k of keysToSync) {
    const lsVal = localStorage.getItem(k);
    const idbVal = await idbGet<string>('kv', k);
    if (lsVal && !idbVal) {
      await idbPut('kv', k, lsVal);
    } else if (!lsVal && idbVal && k !== STORAGE_KEYS.LEGACY_YAUMI) {
      try {
        localStorage.setItem(k, idbVal);
      } catch {
        // Ignore quota
      }
    }
  }

  // Migrate encrypted vault from localStorage -> IndexedDB if needed, keep primary in IndexedDB
  let recoveredVaultFromIdb = false;
  const lsVault = localStorage.getItem(STORAGE_KEYS.VAULT);
  const idbVault = await idbGet<string>('kv', STORAGE_KEYS.VAULT);
  if (lsVault && !idbVault) {
    const saved = await idbPut('kv', STORAGE_KEYS.VAULT, lsVault);
    if (saved) {
      writeLightweightPrefs({ hasVault: true, hasPlain: false });
      try {
        localStorage.removeItem(STORAGE_KEYS.VAULT);
      } catch {
        // Ignore
      }
    }
  } else if (idbVault) {
    writeLightweightPrefs({ hasVault: true, hasPlain: false });
    if (lsVault) {
      try {
        localStorage.removeItem(STORAGE_KEYS.VAULT);
      } catch {
        // Ignore
      }
    }
  }

  // Migrate plain state from localStorage -> IndexedDB if no encrypted vault
  let recoveredPlainState: MortakizState | null = null;
  const lsPlain = localStorage.getItem(STORAGE_KEYS.MORTAKIZ_PLAIN);
  const idbPlain = await idbGet<string>('kv', STORAGE_KEYS.MORTAKIZ_PLAIN);
  if (lsPlain && !idbPlain) {
    const saved = await idbPut('kv', STORAGE_KEYS.MORTAKIZ_PLAIN, lsPlain);
    if (saved) {
      writeLightweightPrefs({ hasPlain: true });
      try {
        localStorage.removeItem(STORAGE_KEYS.MORTAKIZ_PLAIN);
      } catch {
        // Ignore
      }
    }
  } else if (idbPlain) {
    writeLightweightPrefs({ hasPlain: true });
    try {
      const parsed = JSON.parse(idbPlain);
      recoveredPlainState = migrateStateSafely(parsed);
    } catch {
      // Ignore parse error
    }
    if (lsPlain) {
      try {
        localStorage.removeItem(STORAGE_KEYS.MORTAKIZ_PLAIN);
      } catch {
        // Ignore
      }
    }
  }

  // Migrate local backups list into IndexedDB exclusively
  const lsBackups = localStorage.getItem(STORAGE_KEYS.BACKUPS);
  const idbBackups = await idbGet<string>('kv', STORAGE_KEYS.BACKUPS);
  let backupsCount = 0;
  if (lsBackups && !idbBackups) {
    await idbPut('kv', STORAGE_KEYS.BACKUPS, lsBackups);
    try {
      const arr = JSON.parse(lsBackups);
      if (Array.isArray(arr)) backupsCount = arr.length;
      localStorage.removeItem(STORAGE_KEYS.BACKUPS);
    } catch {
      // Ignore
    }
  } else if (idbBackups) {
    try {
      const arr = JSON.parse(idbBackups);
      if (Array.isArray(arr)) backupsCount = arr.length;
    } catch {
      // Ignore
    }
    if (lsBackups) {
      try {
        localStorage.removeItem(STORAGE_KEYS.BACKUPS);
      } catch {
        // Ignore
      }
    }
  }

  const hasAuth =
    Boolean(localStorage.getItem(STORAGE_KEYS.SALT) || (await idbGet<string>('kv', STORAGE_KEYS.SALT))) &&
    Boolean(
      localStorage.getItem(STORAGE_KEYS.VERIFIER) ||
        localStorage.getItem(STORAGE_KEYS.PIN_HASH) ||
        (await idbGet<string>('kv', STORAGE_KEYS.VERIFIER)) ||
        (await idbGet<string>('kv', STORAGE_KEYS.PIN_HASH))
    );

  if (hasAuth && (idbVault || lsVault)) {
    recoveredVaultFromIdb = true;
    writeLightweightPrefs({ hasVault: true });
  }

  return {
    indexedDbReady: true,
    recoveredVaultFromIdb,
    recoveredPlainState,
    backupsCount,
  };
}

export async function saveAttachmentBlob(
  blobId: string,
  dataUrl: string,
  key: CryptoKey | null,
  meta?: { docId?: string; villageId?: string; fileName?: string; mimeType?: string; recordType?: AttachmentMetaRecord['recordType'] }
): Promise<boolean> {
  try {
    if (isNativeIos()) {
      const savedIos = await saveInternalIosFile({
        fileId: blobId,
        dataUrl,
        fileName: meta?.fileName || blobId,
        mimeType: meta?.mimeType,
        encryptKey: key,
      });
      if (savedIos) {
        await sqliteSetMeta(`att_path_${blobId}`, savedIos.relativePath, false);
        return true;
      }
    }

    const payload = key ? await encryptStringWithKey(dataUrl, key) : dataUrl;
    const now = new Date().toISOString();

    // 1. Prefer OPFS for large binary/data attachments when supported
    const opfsRes = await opfsPutBlob(blobId, payload);
    let backend: 'opfs' | 'idb' = 'opfs';
    let saved = opfsRes.ok;

    if (saved) {
      // Clean up legacy IDB blob duplicate once safely migrated to OPFS
      await idbDelete('blobs', blobId);
    } else {
      backend = 'idb';
      saved = await idbPut('blobs', blobId, payload);
    }

    if (saved) {
      const record: AttachmentMetaRecord = {
        id: blobId,
        docId: meta?.docId,
        recordType: meta?.recordType || 'archive',
        villageId: meta?.villageId || '',
        fileName: meta?.fileName || blobId,
        mimeType: meta?.mimeType || 'application/octet-stream',
        sizeBytes: opfsRes.byteSize,
        storageBackend: backend,
        encrypted: Boolean(key),
        createdAt: now,
        updatedAt: now,
      };
      await idbPut('attachment_meta', undefined, record);
    }
    return saved;
  } catch {
    return false;
  }
}

export async function loadAttachmentBlob(blobId: string, key: CryptoKey | null): Promise<string | null> {
  try {
    if (isNativeIos()) {
      const directPath = blobId.startsWith('mortakiz_vault/')
        ? blobId
        : await sqliteGetMeta(`att_path_${blobId}`);
      if (directPath) {
        const fromIos = await readInternalIosFile(directPath, key);
        if (fromIos) return fromIos;
      }
    }

    // Try OPFS first, then fall back cleanly to IndexedDB blobs
    let stored = await opfsGetBlob(blobId);
    if (!stored) {
      stored = await idbGet<string>('blobs', blobId);
    }
    if (!stored) return null;
    if (stored.startsWith('{') && stored.includes('"iv"') && stored.includes('"data"')) {
      if (!key) return null;
      return await decryptStringWithKey(stored, key);
    }
    return stored;
  } catch {
    return null;
  }
}

export async function deleteAttachmentBlob(blobId: string): Promise<void> {
  if (isNativeIos()) {
    const directPath = blobId.startsWith('mortakiz_vault/')
      ? blobId
      : await sqliteGetMeta(`att_path_${blobId}`);
    if (directPath) {
      await deleteInternalIosFile(directPath);
    }
    await sqliteDeleteMeta(`att_path_${blobId}`);
  }
  await Promise.allSettled([
    opfsDeleteBlob(blobId),
    idbDelete('blobs', blobId),
    idbDelete('attachment_meta', blobId),
  ]);
}

// Offload heavy attachment data URLs to IndexedDB so startup/search/localStorage remain ultra-fast
export async function offloadArchiveBlobs(state: MortakizState, key: CryptoKey | null): Promise<MortakizState> {
  let changed = false;
  const nextArchive: ArchiveDocument[] = await Promise.all(
    state.archive.map(async (doc) => {
      if (doc.fileData && doc.fileData.length > 0) {
        const blobId = doc.blobId || `blob_${doc.id}`;
        const saved = await saveAttachmentBlob(blobId, doc.fileData, key, {
          docId: doc.id,
          villageId: doc.villageId,
          fileName: doc.fileName,
          mimeType: doc.fileType,
          recordType: 'archive',
        });
        if (saved) {
          changed = true;
          return {
            ...doc,
            blobId,
            blobEncrypted: Boolean(key),
            fileSize: doc.fileSize || doc.fileData.length,
            fileData: '',
          };
        }
      }
      return doc;
    })
  );

  // Also offload heavy attachments inside trashBin if any
  const nextTrash = state.trashBin
    ? await Promise.all(
        state.trashBin.map(async (t) => {
          if (t.collection === 'archive' && t.payload && typeof t.payload === 'object') {
            const doc = t.payload as ArchiveDocument;
            if (doc.fileData && doc.fileData.length > 0) {
              const blobId = doc.blobId || `blob_${doc.id}`;
              const saved = await saveAttachmentBlob(blobId, doc.fileData, key, {
                docId: doc.id,
                villageId: doc.villageId,
                fileName: doc.fileName,
                mimeType: doc.fileType,
                recordType: 'archive',
              });
              if (saved) {
                changed = true;
                return {
                  ...t,
                  payload: {
                    ...doc,
                    blobId,
                    blobEncrypted: Boolean(key),
                    fileSize: doc.fileSize || doc.fileData.length,
                    fileData: '',
                  },
                };
              }
            }
          }
          return t;
        })
      )
    : state.trashBin;

  if (!changed) return state;
  return {
    ...state,
    archive: nextArchive,
    trashBin: nextTrash,
  };
}

// Re-hydrate offloaded blobs when generating a complete portable backup export
export async function hydrateArchiveBlobs(state: MortakizState, key: CryptoKey | null): Promise<MortakizState> {
  const hydratedArchive = await Promise.all(
    state.archive.map(async (doc) => {
      if (!doc.fileData && doc.blobId) {
        const data = await loadAttachmentBlob(doc.blobId, key);
        if (data) {
          return { ...doc, fileData: data };
        }
      }
      return doc;
    })
  );
  return {
    ...state,
    archive: hydratedArchive,
  };
}

export function migrateStateSafely(loaded: unknown): MortakizState {
  const base = createInitialState();
  if (!loaded || typeof loaded !== 'object') return base;
  const raw = loaded as Partial<MortakizState> & Record<string, unknown>;

  const merged: MortakizState = {
    ...base,
    ...raw,
    meta: {
      ...base.meta,
      ...(raw.meta || {}),
      schemaVersion: CURRENT_SCHEMA_VERSION,
      autoLockMinutes:
        typeof raw.meta?.autoLockMinutes === 'number' && raw.meta.autoLockMinutes >= 1
          ? raw.meta.autoLockMinutes
          : base.meta.autoLockMinutes ?? 5,
      requireOwnerApprovalForExport:
        raw.meta?.requireOwnerApprovalForExport !== undefined
          ? Boolean(raw.meta.requireOwnerApprovalForExport)
          : base.meta.requireOwnerApprovalForExport ?? true,
      blockUnauthorizedCopy:
        raw.meta?.blockUnauthorizedCopy !== undefined
          ? Boolean(raw.meta.blockUnauthorizedCopy)
          : base.meta.blockUnauthorizedCopy ?? true,
      tabLabels: { ...(base.meta.tabLabels || {}), ...((raw.meta && raw.meta.tabLabels) || {}) },
    },
    central: {
      ...base.central,
      ...(raw.central || {}),
      orgStructure: Array.isArray(raw.central?.orgStructure) ? raw.central.orgStructure : base.central.orgStructure,
      committees: Array.isArray(raw.central?.committees) ? raw.central.committees : base.central.committees,
      decisions: Array.isArray(raw.central?.decisions) ? raw.central.decisions : base.central.decisions,
    },
    trashBin: Array.isArray(raw.trashBin) ? (raw.trashBin as TrashBinItem[]) : [],
    structuredReports: Array.isArray(raw.structuredReports) ? raw.structuredReports : [],
    reportMemory: {
      ...base.reportMemory,
      ...(raw.reportMemory || {}),
      mosqueMemory: { ...(base.reportMemory?.mosqueMemory || {}), ...(raw.reportMemory?.mosqueMemory || {}) },
      schoolMemory: { ...(base.reportMemory?.schoolMemory || {}), ...(raw.reportMemory?.schoolMemory || {}) },
      moduleLeaderMemory: { ...(base.reportMemory?.moduleLeaderMemory || {}), ...(raw.reportMemory?.moduleLeaderMemory || {}) },
      canonicalNames: Array.isArray(raw.reportMemory?.canonicalNames) ? raw.reportMemory.canonicalNames : [],
      nameAliases: { ...(base.reportMemory?.nameAliases || {}), ...(raw.reportMemory?.nameAliases || {}) },
      approvedSuggestedSections: Array.isArray(raw.reportMemory?.approvedSuggestedSections)
        ? raw.reportMemory.approvedSuggestedSections
        : [],
    },
  };

  const arrayKeys: Array<keyof MortakizState> = [
    'units',
    'villages',
    'censusRecords',
    'residents',
    'figures',
    'schools',
    'teachers',
    'educationPrograms',
    'mosques',
    'facilities',
    'tasks',
    'projects',
    'studies',
    'dailyActivities',
    'councils',
    'fieldVisits',
    'meetings',
    'courses',
    'reportsAndIssues',
    'socialAffairs',
    'safetyIncidents',
    'catalogItems',
    'archive',
    'operationsLog',
    'customSections',
    'customFields',
    'trashBin',
    'structuredReports',
  ];

  for (const k of arrayKeys) {
    if (!Array.isArray(merged[k])) {
      (merged as unknown as Record<string, unknown>)[k] = base[k] ?? [];
    }
  }

  // Merge unitConfigs cleanly so new modules appear even for upgraded v1/v2 data
  const existingConfigs = Array.isArray(raw.unitConfigs) ? raw.unitConfigs : [];
  const configMap = new Map(existingConfigs.map((u) => [u.key, u]));
  merged.unitConfigs = DEFAULT_UNIT_CONFIGS.map((def) => {
    const prev = configMap.get(def.key);
    return prev ? { ...def, ...prev } : def;
  });

  // Ensure villageId linkages for older records that only stored village name
  const villageByName = new Map(merged.villages.map((v) => [v.name.trim(), v.id]));
  const linkVillage = <T extends { village?: string; villageId?: string }>(items: T[]): T[] =>
    items.map((item) => {
      if (!item.villageId && item.village && villageByName.has(item.village.trim())) {
        return { ...item, villageId: villageByName.get(item.village.trim()) };
      }
      return item;
    });

  merged.residents = linkVillage(merged.residents);
  merged.figures = merged.figures.map((f) => {
    const scope = f.scope || (f.village === 'العزلة كاملة' || f.village === 'العزلة عموماً' ? 'uzlah' : 'village');
    const villageId = f.villageId || (f.village && villageByName.get(f.village.trim())) || '';
    return { ...f, scope, villageId };
  });
  merged.schools = linkVillage(merged.schools);
  merged.mosques = linkVillage(merged.mosques);
  merged.facilities = linkVillage(merged.facilities);
  merged.projects = linkVillage(merged.projects);
  merged.studies = linkVillage(merged.studies);
  merged.dailyActivities = linkVillage(merged.dailyActivities);
  merged.reportsAndIssues = linkVillage(merged.reportsAndIssues);
  merged.safetyIncidents = linkVillage(merged.safetyIncidents);
  merged.structuredReports = (merged.structuredReports || []).map((r) => ({
    ...r,
    uzlah: (r.uzlah || merged.meta.uzlah || 'العزلة').trim(),
  }));

  // Preserve unknown legacy records from yaumireport-state-v2 if any extra fields exist
  if (Array.isArray(raw.reports) && merged.dailyActivities.length === base.dailyActivities.length) {
    const legacyReports = raw.reports as Array<Record<string, unknown>>;
    legacyReports.forEach((r, idx) => {
      const id = String(r.id || `legacy_rep_${idx}`);
      if (!merged.dailyActivities.some((a) => a.id === id)) {
        merged.dailyActivities.push({
          id,
          date: String(r.date || new Date().toISOString().slice(0, 10)),
          hijri: String(r.hijri || ''),
          dayName: String(r.dayName || ''),
          title: String(r.title || r.subject || 'تقرير مرحل من الإصدار السابق'),
          type: String(r.type || 'تقرير يومي'),
          village: String(r.village || 'العزلة عموماً'),
          villageId: villageByName.get(String(r.village || '').trim()) || '',
          targetType: 'عام',
          targetName: '',
          works: String(r.works || r.description || r.summary || ''),
          results: String(r.results || ''),
          beneficiaries: Number(r.beneficiaries || 0),
          obstacles: String(r.obstacles || ''),
          notes: String(r.notes || 'مرحل بأمان من yaumireport-state-v2'),
          axis: String(r.axis || 'محور المتابعة والتواصل'),
          status: 'مكتمل',
          archived: false,
        });
      }
    });
  }

  return merged;
}

export function safeReadLocalRaw(key: string): { exists: boolean; raw: string | null; parsed: unknown; parseError: string | null } {
  try {
    const raw = localStorage.getItem(key);
    if (raw === null) return { exists: false, raw: null, parsed: null, parseError: null };
    const parsed = JSON.parse(raw);
    return { exists: true, raw, parsed, parseError: null };
  } catch (err) {
    const raw = localStorage.getItem(key);
    return {
      exists: raw !== null,
      raw,
      parsed: null,
      parseError: err instanceof Error ? err.message : 'تعذر تحليل JSON',
    };
  }
}

export function preserveCorruptRawData(key: string, raw: string, errorMsg: string): void {
  try {
    const existing = safeReadLocalRaw(STORAGE_KEYS.CORRUPT_RAW);
    const list: Array<{ key: string; capturedAt: string; error: string; raw: string }> = Array.isArray(existing.parsed)
      ? (existing.parsed as Array<{ key: string; capturedAt: string; error: string; raw: string }>)
      : [];
    const alreadySaved = list.some((item) => item.key === key && item.raw === raw);
    if (!alreadySaved) {
      list.unshift({
        key,
        capturedAt: new Date().toISOString(),
        error: errorMsg,
        raw,
      });
      localStorage.setItem(STORAGE_KEYS.CORRUPT_RAW, JSON.stringify(list.slice(0, 5)));
    }
  } catch {
    // Ignore if storage completely full
  }
}

export function writeWithVerification(key: string, serialized: string): { ok: boolean; error?: string } {
  try {
    localStorage.setItem(key, serialized);
    const readBack = localStorage.getItem(key);
    if (readBack !== serialized) {
      return { ok: false, error: 'فشل التحقق بعد الكتابة: البيانات المقروءة لا تطابق المكتوبة.' };
    }
    saveToIndexedDB(key, serialized);
    return { ok: true };
  } catch (err) {
    const message =
      err instanceof DOMException && (err.name === 'QuotaExceededError' || err.code === 22)
        ? 'امتلاء مساحة التخزين المحلية في المتصفح (QuotaExceededError). يرجى تصدير نسخة احتياطية ونقل المرفقات الكبيرة.'
        : err instanceof Error
          ? err.message
          : 'خطأ غير متوقع أثناء الحفظ المحلي.';
    return { ok: false, error: message };
  }
}

export async function createBackupSnapshot(state: MortakizState): Promise<BackupSnapshot> {
  const createdAt = new Date().toISOString();
  const countsByModule = countRecordsByModule(state);
  const canonicalPayload = JSON.stringify({
    app: 'MortakizSystem',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    countsByModule,
    state,
  });
  const checksum = await sha256Hex(canonicalPayload);
  return {
    app: 'MortakizSystem',
    schemaVersion: CURRENT_SCHEMA_VERSION,
    createdAt,
    countsByModule,
    checksum,
    state,
  };
}

export async function createFullBackupSnapshot(state: MortakizState, key: CryptoKey | null): Promise<BackupSnapshot> {
  const hydrated = await hydrateArchiveBlobs(state, key);
  return createBackupSnapshot(hydrated);
}

export async function createEncryptedBackupBundle(
  snapshot: BackupSnapshot,
  password: string
): Promise<EncryptedBackupBundle> {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const key = await deriveAesKey(password.trim(), salt);
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const plainJson = JSON.stringify(snapshot);
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(plainJson)
  );
  return {
    app: 'MortakizEncryptedBackup',
    v: 1,
    createdAt: snapshot.createdAt,
    schemaVersion: snapshot.schemaVersion,
    recordsCount: getTotalRecordsCount(snapshot.state),
    salt: bytesToB64(salt),
    iv: bytesToB64(iv),
    data: bytesToB64(new Uint8Array(cipher)),
    checksum: snapshot.checksum,
  };
}

export async function validateBackupFile(
  rawText: string,
  decryptPassword?: string
): Promise<{
  valid: boolean;
  error?: string;
  needsPassword?: boolean;
  snapshot?: BackupSnapshot;
  isLegacyFormat?: boolean;
  wasEncrypted?: boolean;
}> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { valid: false, error: 'الملف تالف أو لا يحتوي على صيغة JSON صالحة.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { valid: false, error: 'بنية ملف النسخة الاحتياطية غير صالحة.' };
  }

  const obj = parsed as Record<string, unknown>;

  // Password-encrypted Mortakiz backup bundle
  if (obj.app === 'MortakizEncryptedBackup' && typeof obj.salt === 'string' && typeof obj.iv === 'string' && typeof obj.data === 'string') {
    if (!decryptPassword || !decryptPassword.trim()) {
      return {
        valid: false,
        needsPassword: true,
        error: 'هذه النسخة الاحتياطية مشفرة بكلمة مرور. يرجى إدخال كلمة المرور لفك التشفير والتحقق.',
      };
    }
    try {
      const saltBytes = b64ToBytes(obj.salt);
      const key = await deriveAesKey(decryptPassword.trim(), saltBytes);
      const plainBuf = await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: b64ToBytes(obj.iv) as BufferSource },
        key,
        b64ToBytes(obj.data) as BufferSource
      );
      const plainStr = new TextDecoder().decode(plainBuf);
      const inner = await validateBackupFile(plainStr);
      return { ...inner, wasEncrypted: true };
    } catch {
      return {
        valid: false,
        needsPassword: true,
        error: 'كلمة مرور فك التشفير غير صحيحة أو الملف تعرض للتلف.',
      };
    }
  }

  // Modern Mortakiz snapshot with checksum verification
  if (obj.app === 'MortakizSystem' && obj.state && typeof obj.state === 'object') {
    const snap = obj as unknown as BackupSnapshot;
    if (!snap.checksum || !snap.schemaVersion) {
      return { valid: false, error: 'النسخة الاحتياطية تفتقر إلى رمز التحقق (checksum) أو رقم الإصدار.' };
    }
    if (snap.schemaVersion > CURRENT_SCHEMA_VERSION) {
      return {
        valid: false,
        error: `إصدار المخطط (${snap.schemaVersion}) أحدث من إصدار التطبيق الحالي (${CURRENT_SCHEMA_VERSION}).`,
      };
    }
    const canonicalPayload = JSON.stringify({
      app: 'MortakizSystem',
      schemaVersion: snap.schemaVersion,
      countsByModule: snap.countsByModule,
      state: snap.state,
    });
    const expected = await sha256Hex(canonicalPayload);
    if (expected !== snap.checksum) {
      return {
        valid: false,
        error: 'فشل التحقق من سلامة الملف (Checksum mismatch): الملف تعرض للتعديل أو التلف.',
      };
    }
    return { valid: true, snapshot: snap };
  }

  // Legacy SharnamahSystem export compatibility
  if (obj.app === 'SharnamahSystem' && obj.state && typeof obj.state === 'object') {
    const migrated = migrateStateSafely(obj.state);
    const wrapped = await createBackupSnapshot(migrated);
    return { valid: true, snapshot: wrapped, isLegacyFormat: true };
  }

  // Raw state compatibility (e.g. yaumireport-state-v2)
  if (Array.isArray(obj.villages) || Array.isArray(obj.dailyActivities)) {
    const migrated = migrateStateSafely(obj);
    const wrapped = await createBackupSnapshot(migrated);
    return { valid: true, snapshot: wrapped, isLegacyFormat: true };
  }

  return { valid: false, error: 'الملف ليس نسخة احتياطية معتمدة لنظام مرتكز أو للنظام السابق.' };
}

export function mergeArraysById<T extends { id: string; updatedAt?: string }>(current: T[], incoming: T[]): { merged: T[]; added: number; updated: number } {
  const map = new Map<string, T>();
  current.forEach((item) => {
    if (item && item.id) map.set(item.id, item);
  });
  let added = 0;
  let updated = 0;
  incoming.forEach((item) => {
    if (!item || !item.id) return;
    const existing = map.get(item.id);
    if (!existing) {
      map.set(item.id, item);
      added++;
    } else {
      const existingTime = existing.updatedAt ? new Date(existing.updatedAt).getTime() : 0;
      const incomingTime = item.updatedAt ? new Date(item.updatedAt).getTime() : 0;
      if (incomingTime >= existingTime) {
        map.set(item.id, { ...existing, ...item });
        updated++;
      }
    }
  });
  return { merged: Array.from(map.values()), added, updated };
}

export function mergeStatesNonDestructively(
  current: MortakizState,
  incomingRaw: MortakizState
): { merged: MortakizState; summary: string } {
  const incoming = migrateStateSafely(incomingRaw);
  let totalAdded = 0;
  let totalUpdated = 0;

  const mergeCol = <T extends { id: string; updatedAt?: string }>(a: T[], b: T[]): T[] => {
    const res = mergeArraysById(a, b);
    totalAdded += res.added;
    totalUpdated += res.updated;
    return res.merged;
  };

  const merged: MortakizState = {
    ...current,
    meta: {
      ...current.meta,
      tabLabels: { ...current.meta.tabLabels, ...(incoming.meta.tabLabels || {}) },
    },
    central: {
      ...current.central,
      orgStructure: mergeArraysById(current.central.orgStructure, incoming.central.orgStructure).merged,
      committees: mergeArraysById(current.central.committees, incoming.central.committees).merged,
      decisions: mergeArraysById(current.central.decisions, incoming.central.decisions).merged,
    },
    units: mergeCol(current.units, incoming.units),
    villages: mergeCol(current.villages, incoming.villages),
    censusRecords: mergeCol(current.censusRecords, incoming.censusRecords),
    residents: mergeCol(current.residents, incoming.residents),
    figures: mergeCol(current.figures, incoming.figures),
    schools: mergeCol(current.schools, incoming.schools),
    teachers: mergeCol(current.teachers, incoming.teachers),
    educationPrograms: mergeCol(current.educationPrograms, incoming.educationPrograms),
    mosques: mergeCol(current.mosques, incoming.mosques),
    facilities: mergeCol(current.facilities, incoming.facilities),
    tasks: mergeCol(current.tasks, incoming.tasks),
    projects: mergeCol(current.projects, incoming.projects),
    studies: mergeCol(current.studies, incoming.studies),
    dailyActivities: mergeCol(current.dailyActivities, incoming.dailyActivities),
    councils: mergeCol(current.councils, incoming.councils),
    fieldVisits: mergeCol(current.fieldVisits, incoming.fieldVisits),
    meetings: mergeCol(current.meetings, incoming.meetings),
    courses: mergeCol(current.courses, incoming.courses),
    reportsAndIssues: mergeCol(current.reportsAndIssues, incoming.reportsAndIssues),
    socialAffairs: mergeCol(current.socialAffairs, incoming.socialAffairs),
    safetyIncidents: mergeCol(current.safetyIncidents, incoming.safetyIncidents),
    catalogItems: mergeCol(current.catalogItems, incoming.catalogItems),
    archive: mergeCol(current.archive, incoming.archive),
    operationsLog: mergeArraysById(
      current.operationsLog.map((o) => ({ ...o, updatedAt: o.timestamp })),
      incoming.operationsLog.map((o) => ({ ...o, updatedAt: o.timestamp }))
    ).merged,
    customSections: mergeArraysById(
      current.customSections.map((cs) => ({ ...cs, updatedAt: '' })),
      incoming.customSections.map((cs) => ({ ...cs, updatedAt: '' }))
    ).merged,
    customFields: mergeArraysById(
      current.customFields.map((cf) => ({ ...cf, updatedAt: '' })),
      incoming.customFields.map((cf) => ({ ...cf, updatedAt: '' }))
    ).merged,
    trashBin: mergeArraysById(
      (current.trashBin || []).map((t) => ({ ...t, updatedAt: t.deletedAt })),
      (incoming.trashBin || []).map((t) => ({ ...t, updatedAt: t.deletedAt }))
    ).merged,
    structuredReports: mergeCol(current.structuredReports || [], incoming.structuredReports || []),
    reportMemory: {
      lastReporterName: incoming.reportMemory?.lastReporterName || current.reportMemory?.lastReporterName,
      lastStandLeader: incoming.reportMemory?.lastStandLeader || current.reportMemory?.lastStandLeader,
      lastMeetingOrganizer: incoming.reportMemory?.lastMeetingOrganizer || current.reportMemory?.lastMeetingOrganizer,
      lastCourseTrainer: incoming.reportMemory?.lastCourseTrainer || current.reportMemory?.lastCourseTrainer,
      mosqueMemory: { ...(current.reportMemory?.mosqueMemory || {}), ...(incoming.reportMemory?.mosqueMemory || {}) },
      schoolMemory: { ...(current.reportMemory?.schoolMemory || {}), ...(incoming.reportMemory?.schoolMemory || {}) },
      moduleLeaderMemory: { ...(current.reportMemory?.moduleLeaderMemory || {}), ...(incoming.reportMemory?.moduleLeaderMemory || {}) },
      canonicalNames: Array.from(
        new Set([...(current.reportMemory?.canonicalNames || []), ...(incoming.reportMemory?.canonicalNames || [])])
      ),
      nameAliases: { ...(current.reportMemory?.nameAliases || {}), ...(incoming.reportMemory?.nameAliases || {}) },
      approvedSuggestedSections: Array.from(
        new Set([
          ...(current.reportMemory?.approvedSuggestedSections || []),
          ...(incoming.reportMemory?.approvedSuggestedSections || []),
        ])
      ),
    },
    unitConfigs: current.unitConfigs,
  };

  return {
    merged,
    summary: `تم الدمج الآمن: إضافة ${totalAdded} سجل جديد وتحديث ${totalUpdated} سجل متطابق دون حذف أي سجل حالي.`,
  };
}

export async function getLocalBackupsAsync(): Promise<LocalBackupItem[]> {
  if (isNativeIos()) {
    try {
      const fromSql = await sqliteGetMeta(STORAGE_KEYS.BACKUPS);
      if (fromSql) {
        const parsed = JSON.parse(fromSql);
        if (Array.isArray(parsed)) return parsed as LocalBackupItem[];
      }
    } catch {
      // Continue to fallback
    }
  }
  try {
    const fromIdb = await idbGet<string>('kv', STORAGE_KEYS.BACKUPS);
    if (fromIdb) {
      const parsed = JSON.parse(fromIdb);
      if (Array.isArray(parsed)) return parsed as LocalBackupItem[];
    }
  } catch {
    // Fallback to localStorage
  }
  return getLocalBackups();
}

export async function saveLocalBackupItem(
  state: MortakizState,
  reason: string,
  key: CryptoKey | null = null
): Promise<{ ok: boolean; error?: string; item?: LocalBackupItem }> {
  const snap = await createBackupSnapshot(state);
  const encryptedSnapshot = key ? await encryptStringWithKey(JSON.stringify(state), key) : undefined;
  const item: LocalBackupItem = {
    id: `bak_${Date.now().toString(36)}`,
    createdAt: new Date().toLocaleString('ar-YE'),
    reason,
    schemaVersion: snap.schemaVersion,
    totalRecords: getTotalRecordsCount(state),
    villagesCount: state.villages.length,
    checksum: snap.checksum,
    encrypted: Boolean(encryptedSnapshot),
    ...(encryptedSnapshot ? { encryptedSnapshot } : { snapshot: state }),
  };

  const list = await getLocalBackupsAsync();
  const next = [item, ...list].slice(0, 15);
  const serialized = JSON.stringify(next);

  if (isNativeIos()) {
    await initSqliteDatabase();
    const sqlOk = await sqliteSetMeta(STORAGE_KEYS.BACKUPS, serialized, Boolean(key));
    await saveBackupToIosSandbox(
      `${item.id}.json`,
      encryptedSnapshot || JSON.stringify(snap)
    ).catch(() => {});
    if (sqlOk) return { ok: true, item };
  }

  const idbSaved = await idbPut('kv', STORAGE_KEYS.BACKUPS, serialized);

  if (idbSaved) {
    try {
      localStorage.removeItem(STORAGE_KEYS.BACKUPS);
    } catch {
      // Ignore cleanup failure
    }
    return { ok: true, item };
  }

  // Fallback to localStorage only when IndexedDB is unavailable
  try {
    localStorage.setItem(STORAGE_KEYS.BACKUPS, JSON.stringify(next.slice(0, 4)));
    return { ok: true, item };
  } catch {
    return { ok: false, error: 'تعذر حفظ النسخة الاحتياطية في قاعدة بيانات الجهاز.' };
  }
}

export async function readLocalBackupSnapshot(item: LocalBackupItem, key: CryptoKey | null): Promise<MortakizState | null> {
  if (item.snapshot) {
    return migrateStateSafely(item.snapshot);
  }
  if (item.encryptedSnapshot && key) {
    try {
      const plain = await decryptStringWithKey(item.encryptedSnapshot, key);
      return migrateStateSafely(JSON.parse(plain));
    } catch {
      return null;
    }
  }
  return null;
}

export function getLocalBackups(): LocalBackupItem[] {
  const res = safeReadLocalRaw(STORAGE_KEYS.BACKUPS);
  return Array.isArray(res.parsed) ? (res.parsed as LocalBackupItem[]) : [];
}

export function getCorruptedRawBackups(): Array<{ key: string; capturedAt: string; error: string; raw: string }> {
  const res = safeReadLocalRaw(STORAGE_KEYS.CORRUPT_RAW);
  return Array.isArray(res.parsed) ? (res.parsed as Array<{ key: string; capturedAt: string; error: string; raw: string }>) : [];
}

export function computeLocalStorageBytes(): number {
  let total = 0;
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const k = localStorage.key(i);
      if (k) {
        const v = localStorage.getItem(k) || '';
        total += (k.length + v.length) * 2;
      }
    }
  } catch {
    // Ignore
  }
  return total;
}

// Draft auto-save persistence: IndexedDB ('drafts' store) primary with legacy localStorage fallback
export async function saveDraftSnapshot(formKey: string, value: unknown, key: CryptoKey | null): Promise<void> {
  try {
    const payloadObj = { updatedAt: new Date().toISOString(), value };
    const serialized = JSON.stringify(payloadObj);
    const stored = key ? await encryptStringWithKey(serialized, key) : serialized;
    if (isNativeIos()) {
      await sqliteSetMeta(`draft_${formKey}`, stored, Boolean(key));
      return;
    }
    await idbPut('drafts', formKey, stored);
  } catch {
    // Ignore draft errors cleanly
  }
}

async function loadLegacyLocalStorageDrafts(key: CryptoKey | null): Promise<Record<string, { updatedAt: string; value: unknown }>> {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.DRAFT);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object' && typeof parsed.iv === 'string' && typeof parsed.data === 'string') {
      if (!key) return {};
      const plain = await decryptStringWithKey(raw, key);
      return JSON.parse(plain) as Record<string, { updatedAt: string; value: unknown }>;
    }
    return parsed as Record<string, { updatedAt: string; value: unknown }>;
  } catch {
    return {};
  }
}

export async function loadDraftSnapshot<T>(formKey: string, key: CryptoKey | null): Promise<T | null> {
  try {
    if (isNativeIos()) {
      const sqlRaw = await sqliteGetMeta(`draft_${formKey}`);
      if (sqlRaw) {
        const parsed = JSON.parse(sqlRaw) as Record<string, unknown>;
        if (parsed && typeof parsed === 'object' && typeof parsed.iv === 'string' && typeof parsed.data === 'string') {
          if (!key) return null;
          const plain = await decryptStringWithKey(sqlRaw, key);
          const entry = JSON.parse(plain) as { updatedAt: string; value: unknown };
          return entry ? (entry.value as T) : null;
        }
        const entry = parsed as { updatedAt: string; value: unknown };
        return entry ? (entry.value as T) : null;
      }
      return null;
    }

    const idbRaw = await idbGet<string>('drafts', formKey);
    if (idbRaw) {
      const parsed = JSON.parse(idbRaw) as Record<string, unknown>;
      if (parsed && typeof parsed === 'object' && typeof parsed.iv === 'string' && typeof parsed.data === 'string') {
        if (!key) return null;
        const plain = await decryptStringWithKey(idbRaw, key);
        const entry = JSON.parse(plain) as { updatedAt: string; value: unknown };
        return entry ? (entry.value as T) : null;
      }
      const entry = parsed as { updatedAt: string; value: unknown };
      return entry ? (entry.value as T) : null;
    }

    // Fallback: migrate legacy localStorage draft into IndexedDB if present
    const allLegacy = await loadLegacyLocalStorageDrafts(key);
    const entry = allLegacy[formKey];
    if (entry) {
      await saveDraftSnapshot(formKey, entry.value, key);
      return entry.value as T;
    }
    return null;
  } catch {
    return null;
  }
}

export async function clearDraftSnapshot(formKey: string, key: CryptoKey | null): Promise<void> {
  try {
    if (isNativeIos()) {
      await sqliteDeleteMeta(`draft_${formKey}`);
      return;
    }
    await idbDelete('drafts', formKey);
    const all = await loadLegacyLocalStorageDrafts(key);
    if (formKey in all) {
      delete all[formKey];
      const serialized = JSON.stringify(all);
      const stored = key ? await encryptStringWithKey(serialized, key) : serialized;
      localStorage.setItem(STORAGE_KEYS.DRAFT, stored);
    }
  } catch {
    // Ignore
  }
}

export function loadInitialPersistedState(): {
  mode: 'setup' | 'ready' | 'locked' | 'corrupted';
  state: MortakizState | null;
  error: string | null;
  corruptedKeys: string[];
  migratedFromLegacy: boolean;
} {
  const corruptedKeys: string[] = [];

  const prefs = readLightweightPrefs();
  const verifier = localStorage.getItem(STORAGE_KEYS.VERIFIER);
  const pinHash = localStorage.getItem(STORAGE_KEYS.PIN_HASH);
  const salt = localStorage.getItem(STORAGE_KEYS.SALT);
  const vaultRaw = safeReadLocalRaw(STORAGE_KEYS.VAULT);

  // 1. Check encrypted vault integrity first without overwriting
  if (vaultRaw.exists && vaultRaw.parseError) {
    preserveCorruptRawData(STORAGE_KEYS.VAULT, vaultRaw.raw || '', vaultRaw.parseError);
    corruptedKeys.push(STORAGE_KEYS.VAULT);
    return {
      mode: 'corrupted',
      state: null,
      error: `اكتشف النظام تلفاً في الخزنة المشفرة (${STORAGE_KEYS.VAULT}): ${vaultRaw.parseError}. تم إيقاف الحفظ التلقائي والاحتفاظ بالنسخة الخام لمنع فقدان البيانات.`,
      corruptedKeys,
      migratedFromLegacy: false,
    };
  }

  // Mandatory password lock screen whenever password verifier/pin exists or vault marker is stored in prefs
  if (((verifier || pinHash) && salt) || prefs.hasVault) {
    return {
      mode: 'locked',
      state: null,
      error: null,
      corruptedKeys: [],
      migratedFromLegacy: false,
    };
  }

  // 2. Check existing plain Mortakiz storage (to preserve & encrypt on first password setup)
  const modernRaw = safeReadLocalRaw(STORAGE_KEYS.MORTAKIZ_PLAIN);
  if (modernRaw.exists) {
    if (modernRaw.parseError) {
      preserveCorruptRawData(STORAGE_KEYS.MORTAKIZ_PLAIN, modernRaw.raw || '', modernRaw.parseError);
      corruptedKeys.push(STORAGE_KEYS.MORTAKIZ_PLAIN);
      return {
        mode: 'corrupted',
        state: null,
        error: `تعذر قراءة بيانات النظام (${STORAGE_KEYS.MORTAKIZ_PLAIN}): ${modernRaw.parseError}. تم إيقاف الحفظ التلقائي لحماية بياناتك.`,
        corruptedKeys,
        migratedFromLegacy: false,
      };
    }
    return {
      mode: 'setup',
      state: migrateStateSafely(modernRaw.parsed),
      error: null,
      corruptedKeys: [],
      migratedFromLegacy: false,
    };
  }

  // 3. Check legacy key yaumireport-state-v2 (never delete or overwrite it!)
  const legacyRaw = safeReadLocalRaw(STORAGE_KEYS.LEGACY_YAUMI);
  if (legacyRaw.exists) {
    if (legacyRaw.parseError) {
      preserveCorruptRawData(STORAGE_KEYS.LEGACY_YAUMI, legacyRaw.raw || '', legacyRaw.parseError);
      corruptedKeys.push(STORAGE_KEYS.LEGACY_YAUMI);
      return {
        mode: 'corrupted',
        state: null,
        error: `تعذر تحليل بيانات الإصدار السابق (${STORAGE_KEYS.LEGACY_YAUMI}): ${legacyRaw.parseError}. تم الاحتفاظ بالنسخة الخام وإيقاف الحفظ التلقائي.`,
        corruptedKeys,
        migratedFromLegacy: false,
      };
    }
    const upgraded = migrateStateSafely(legacyRaw.parsed);
    return {
      mode: 'setup',
      state: upgraded,
      error: null,
      corruptedKeys: [],
      migratedFromLegacy: true,
    };
  }

  // 4. First launch: require password setup before entering while keeping initial 14-village dataset ready
  const initial = createInitialState();
  return {
    mode: 'setup',
    state: initial,
    error: null,
    corruptedKeys: [],
    migratedFromLegacy: false,
  };
}
