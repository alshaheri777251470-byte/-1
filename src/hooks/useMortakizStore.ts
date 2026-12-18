import { useCallback, useEffect, useRef, useState } from 'react';
import { createInitialState } from '../data/initialState';
import {
  ArchiveDocument,
  BaseRecord,
  CustomFieldDef,
  CustomSection,
  CustomSectionRecord,
  DailyActivity,
  FieldVisit,
  Meeting,
  MortakizState,
  OperationLogEntry,
  ReportSmartMemory,
  SafetyIncident,
  StructuredReport,
  TrainingCourse,
  TrashBinItem,
} from '../types/mortakiz';
import { BISMILLAH, getTodayInfo, uid } from '../utils/dateAndId';
import {
  b64ToBytes,
  bytesToB64,
  computeLocalStorageBytes,
  createFullBackupSnapshot,
  decryptStringWithKey,
  deleteAttachmentBlob,
  deletePrimaryVaultRecord,
  deriveAesKey,
  deriveAuthVerifier,
  encryptStringWithKey,
  getLocalBackups,
  getLocalBackupsAsync,
  getStorageDiagnostics,
  hydrateArchiveBlobs,
  loadInitialPersistedState,
  migrateStateSafely,
  offloadArchiveBlobs,
  readPrimaryVaultRecord,
  requestPersistentStorage,
  saveAttachmentBlob,
  saveLocalBackupItem,
  sha256Hex,
  STORAGE_KEYS,
  StorageHealthReport,
  syncAuthAndVaultFromIndexedDB,
  syncSearchAndAttachmentIndexes,
  writePrimaryVaultRecord,
  writeWithVerification,
} from '../storage/vaultStorage';
import {
  BiometricEnrollmentMeta,
  clearBiometricEnrollment,
  enrollBiometricUnlock,
  getBiometricEnrollmentStatus,
  isBiometricPlatformSupported,
  verifyBiometricAndUnwrapVaultKey,
} from '../utils/biometricAuth';
import { CURRENT_APP_VERSION } from '../utils/pwaUpdateManager';
import { isNativeIos, triggerIosHaptic } from '../native/mortakizNativeBridge';
import { readAuthMaterialFromKeychain, saveAuthMaterialToKeychain } from '../storage/iosKeychainAuth';
import {
  flushPendingSqliteRelationalSync,
  initSqliteDatabase,
  loadStateFromSqlite,
  migrateLegacyStateIntoSqlite,
  runSqliteIntegrityCheck,
  saveStateToSqliteTransactionally,
  sqliteGetMeta,
  sqliteSetMeta,
} from '../storage/sqliteDatabase';
import { getSqliteSchemaSummary } from '../storage/sqliteSchema';

export type ArrayCollectionKey =
  | 'units'
  | 'villages'
  | 'censusRecords'
  | 'residents'
  | 'figures'
  | 'schools'
  | 'teachers'
  | 'educationPrograms'
  | 'mosques'
  | 'facilities'
  | 'tasks'
  | 'projects'
  | 'studies'
  | 'dailyActivities'
  | 'councils'
  | 'fieldVisits'
  | 'meetings'
  | 'courses'
  | 'reportsAndIssues'
  | 'socialAffairs'
  | 'safetyIncidents'
  | 'catalogItems'
  | 'archive'
  | 'structuredReports';

const COLLECTION_TITLE_FIELD: Record<ArrayCollectionKey, string> = {
  units: 'name',
  villages: 'name',
  censusRecords: 'periodLabel',
  residents: 'name',
  figures: 'name',
  schools: 'name',
  teachers: 'name',
  educationPrograms: 'title',
  mosques: 'name',
  facilities: 'name',
  tasks: 'title',
  projects: 'name',
  studies: 'title',
  dailyActivities: 'title',
  councils: 'topic',
  fieldVisits: 'purpose',
  meetings: 'title',
  courses: 'title',
  reportsAndIssues: 'subject',
  socialAffairs: 'programName',
  safetyIncidents: 'description',
  catalogItems: 'title',
  archive: 'title',
  structuredReports: 'reporterName',
};

export function useMortakizStore() {
  const [boot] = useState(() => loadInitialPersistedState());
  const [state, setStateInternal] = useState<MortakizState | null>(boot.state);
  const [mode, setMode] = useState<'setup' | 'ready' | 'locked' | 'corrupted'>(boot.mode);
  const [bootChecking, setBootChecking] = useState<boolean>(() => boot.mode === 'setup');
  const [activeKey, setActiveKey] = useState<CryptoKey | null>(null);
  const [toastMsg, setToastMsg] = useState<string | null>(null);
  const [saveStatus, setSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'error'>('idle');
  const [pendingWritesCount, setPendingWritesCount] = useState<number>(0);
  const [biometricStatus, setBiometricStatus] = useState<{
    supported: boolean;
    platformAvailable: boolean;
    enrolled: boolean;
    meta?: BiometricEnrollmentMeta;
    reason?: string;
  }>({
    supported: false,
    platformAvailable: false,
    enrolled: false,
  });
  const lastActivityRef = useRef<number>(Date.now());
  const stateRef = useRef<MortakizState | null>(boot.state);
  const keyRef = useRef<CryptoKey | null>(null);
  const searchSyncTimerRef = useRef<number | null>(null);
  const persistQueueRef = useRef<Promise<boolean>>(Promise.resolve(true));

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  useEffect(() => {
    keyRef.current = activeKey;
  }, [activeKey]);

  useEffect(() => {
    return () => {
      if (searchSyncTimerRef.current) {
        window.clearTimeout(searchSyncTimerRef.current);
      }
    };
  }, []);

  const [health, setHealth] = useState<StorageHealthReport>(() => {
    const schemaSummary = getSqliteSchemaSummary();
    const nativeIos = isNativeIos();
    return {
      ok: boot.mode !== 'corrupted',
      autoSaveHalted: boot.mode === 'corrupted',
      corruptionDetected: boot.mode === 'corrupted',
      corruptedKeys: boot.corruptedKeys,
      lastError: boot.error,
      lastSavedAt: null,
      usedBytes: computeLocalStorageBytes(),
      legacyKeyPresent: localStorage.getItem(STORAGE_KEYS.LEGACY_YAUMI) !== null,
      encryptedVaultActive:
        localStorage.getItem(STORAGE_KEYS.VERIFIER) !== null ||
        localStorage.getItem(STORAGE_KEYS.PIN_HASH) !== null,
      backupsCount: getLocalBackups().length,
      indexedDbActive: typeof indexedDB !== 'undefined',
      indexedDbVersion: 4,
      storagePersisted: nativeIos ? true : null,
      storageUsageBytes: 0,
      storageQuotaBytes: 0,
      opfsSupported: false,
      opfsAccessible: false,
      opfsFilesCount: 0,
      opfsBytes: 0,
      attachmentMetaCount: 0,
      searchIndexCount: 0,
      cacheNames: [],
      cacheEntriesCount: 0,
      runtimePlatform: nativeIos ? 'ios-native' : 'web-browser',
      nativeIosActive: nativeIos,
      independentFromSafari: nativeIos,
      sqliteActive: nativeIos,
      sqliteSchemaVersion: schemaSummary.schemaVersion,
      sqliteIntegrityOk: true,
      sqliteForeignKeysOk: true,
      sqliteTablesCount: schemaSummary.tablesCount,
      sqliteIndexesCount: schemaSummary.indexesCount,
      sqliteForeignKeysCount: schemaSummary.foreignKeysCount,
      sqliteIncompleteOpsRecovered: 0,
      iosSandboxFilesCount: 0,
      iosSandboxBytes: 0,
      iosKeychainActive: nativeIos,
      iosDatabaseDir: 'Library/CapacitorDatabase (iOS App Sandbox)',
      iosVaultFilesDir: 'Documents/mortakiz_vault (iOS App Sandbox)',
    };
  });

  const refreshBiometricStatus = useCallback(async () => {
    try {
      const [support, enrollment] = await Promise.all([
        isBiometricPlatformSupported(),
        getBiometricEnrollmentStatus(),
      ]);
      setBiometricStatus({
        supported: support.supported,
        platformAvailable: support.platformAvailable,
        enrolled: enrollment.enrolled,
        meta: enrollment.meta || undefined,
        reason: support.reason,
      });
    } catch {
      // Ignore capability detection failures
    }
  }, []);

  const applyDiagnosticsToHealth = useCallback(
    (
      diag: Awaited<ReturnType<typeof getStorageDiagnostics>>,
      extras?: {
        lastSavedAt?: string | null;
        encryptedVaultActive?: boolean;
        backupsCount?: number;
        indexedDbActiveOverride?: boolean;
      }
    ) => {
      setHealth((h) => ({
        ...h,
        ok: true,
        lastError: null,
        lastSavedAt: extras?.lastSavedAt !== undefined ? extras.lastSavedAt : h.lastSavedAt,
        usedBytes: computeLocalStorageBytes(),
        legacyKeyPresent: localStorage.getItem(STORAGE_KEYS.LEGACY_YAUMI) !== null,
        encryptedVaultActive:
          extras?.encryptedVaultActive !== undefined ? extras.encryptedVaultActive : h.encryptedVaultActive,
        backupsCount: extras?.backupsCount !== undefined ? extras.backupsCount : h.backupsCount,
        indexedDbActive:
          extras?.indexedDbActiveOverride !== undefined ? extras.indexedDbActiveOverride : diag.indexedDbSupported,
        indexedDbVersion: diag.indexedDbVersion,
        storagePersisted: diag.persisted,
        storageUsageBytes: diag.usageBytes,
        storageQuotaBytes: diag.quotaBytes,
        opfsSupported: diag.opfsSupported,
        opfsAccessible: diag.opfsAccessible,
        opfsFilesCount: diag.opfsFilesCount,
        opfsBytes: diag.opfsBytes,
        attachmentMetaCount: diag.attachmentMetaCount,
        searchIndexCount: diag.searchIndexCount,
        cacheNames: diag.cacheNames,
        cacheEntriesCount: diag.cacheEntriesCount,
        runtimePlatform: diag.runtimePlatform,
        nativeIosActive: diag.nativeIosActive,
        independentFromSafari: diag.independentFromSafari,
        sqliteActive: diag.sqliteActive,
        sqliteSchemaVersion: diag.sqliteSchemaVersion,
        sqliteIntegrityOk: diag.sqliteIntegrityOk,
        sqliteForeignKeysOk: diag.sqliteForeignKeysOk,
        sqliteTablesCount: diag.sqliteTablesCount,
        sqliteIndexesCount: diag.sqliteIndexesCount,
        sqliteForeignKeysCount: diag.sqliteForeignKeysCount,
        sqliteIncompleteOpsRecovered: diag.sqliteIncompleteOpsRecovered,
        iosSandboxFilesCount: diag.iosSandboxFilesCount,
        iosSandboxBytes: diag.iosSandboxBytes,
        iosKeychainActive: diag.iosKeychainActive,
        iosDatabaseDir: diag.iosDatabaseDir,
        iosVaultFilesDir: diag.iosVaultFilesDir,
      }));
    },
    []
  );

  const refreshHealth = useCallback(async () => {
    const [diag, baks, verifierVal, pinVal, support, enrollment] = await Promise.all([
      getStorageDiagnostics(),
      getLocalBackupsAsync(),
      readPrimaryVaultRecord(STORAGE_KEYS.VERIFIER),
      readPrimaryVaultRecord(STORAGE_KEYS.PIN_HASH),
      isBiometricPlatformSupported(),
      getBiometricEnrollmentStatus(),
    ]);
    setBiometricStatus({
      supported: support.supported,
      platformAvailable: support.platformAvailable,
      enrolled: enrollment.enrolled,
      meta: enrollment.meta || undefined,
      reason: support.reason,
    });
    applyDiagnosticsToHealth(diag, {
      encryptedVaultActive: Boolean(verifierVal || pinVal),
      backupsCount: baks.length,
    });
  }, [applyDiagnosticsToHealth]);

  const requestPersistentStorageNow = useCallback(async () => {
    const res = await requestPersistentStorage();
    await refreshHealth();
    return res;
  }, [refreshHealth]);

  const checkDatabaseIntegrityNow = useCallback(async () => {
    const report = await runSqliteIntegrityCheck();
    await refreshHealth();
    return report;
  }, [refreshHealth]);

  // On boot: initialize native SQLite + Keychain on iOS (or reconcile IndexedDB in browser) safely
  useEffect(() => {
    let active = true;
    (async () => {
      if (isNativeIos()) {
        await initSqliteDatabase();
        const [kcAuth, sqlVault, sqlPlain, syncRes] = await Promise.all([
          readAuthMaterialFromKeychain(),
          sqliteGetMeta('vault_state_v1'),
          sqliteGetMeta(STORAGE_KEYS.MORTAKIZ_PLAIN),
          syncAuthAndVaultFromIndexedDB(),
        ]);
        if (!active) return;

        // Migrate Keychain auth keys from legacy IDB/localStorage if present and Keychain empty
        if (!kcAuth.saltB64 || !kcAuth.verifier) {
          const legacySalt = await readPrimaryVaultRecord(STORAGE_KEYS.SALT);
          const legacyVerifier = await readPrimaryVaultRecord(STORAGE_KEYS.VERIFIER);
          if (legacySalt && legacyVerifier) {
            await saveAuthMaterialToKeychain(legacySalt, legacyVerifier);
          }
        }

        const refreshedAuth = await readAuthMaterialFromKeychain();
        const hasKeychainVaultAuth = Boolean(refreshedAuth.saltB64 && refreshedAuth.verifier);

        if ((hasKeychainVaultAuth && sqlVault) || syncRes.recoveredVaultFromIdb) {
          if (!sqlVault && syncRes.recoveredVaultFromIdb) {
            const legacyVaultPayload = await readPrimaryVaultRecord(STORAGE_KEYS.VAULT);
            if (legacyVaultPayload) {
              await sqliteSetMeta('vault_state_v1', legacyVaultPayload, true);
            }
          }
          setStateInternal(null);
          setMode('locked');
        } else if (sqlPlain && !hasKeychainVaultAuth) {
          try {
            const parsedPlain = migrateStateSafely(JSON.parse(sqlPlain));
            setStateInternal(parsedPlain);
          } catch {
            // Keep existing state
          }
        } else if (
          syncRes.recoveredPlainState &&
          localStorage.getItem(STORAGE_KEYS.MORTAKIZ_PLAIN) === null &&
          localStorage.getItem(STORAGE_KEYS.LEGACY_YAUMI) === null
        ) {
          setStateInternal(syncRes.recoveredPlainState);
        }

        await refreshHealth();
        return;
      }

      await requestPersistentStorage();
      const syncRes = await syncAuthAndVaultFromIndexedDB();
      if (!active) return;

      if (boot.mode === 'setup') {
        if (syncRes.recoveredVaultFromIdb) {
          setStateInternal(null);
          setMode('locked');
        } else if (
          syncRes.recoveredPlainState &&
          localStorage.getItem(STORAGE_KEYS.MORTAKIZ_PLAIN) === null &&
          localStorage.getItem(STORAGE_KEYS.LEGACY_YAUMI) === null
        ) {
          setStateInternal(syncRes.recoveredPlainState);
        }
      }
      await refreshHealth();
    })()
      .catch(() => {})
      .finally(() => {
        if (active) setBootChecking(false);
      });

    return () => {
      active = false;
    };
  }, [boot.mode, refreshHealth]);

  const showToast = useCallback((msg: string) => {
    setToastMsg(msg);
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const timer = setTimeout(() => setToastMsg(null), 3400);
    return () => clearTimeout(timer);
  }, [toastMsg]);

  const persistState = useCallback(
    (nextState: MortakizState, keyOverride?: CryptoKey | null): Promise<boolean> => {
      if (health.autoSaveHalted) {
        showToast('تم إيقاف الحفظ التلقائي لحماية البيانات من التلف. يرجى الاستعادة من مركز البيانات.');
        return Promise.resolve(false);
      }
      const cryptoKey = keyOverride !== undefined ? keyOverride : keyRef.current;
      setPendingWritesCount((c) => c + 1);
      setSaveStatus('saving');

      const runWrite = async (): Promise<boolean> => {
        try {
          // Native iOS: Instant atomic SQLite WAL commit + iOS App Sandbox Filesystem (independent of Safari)
          if (isNativeIos()) {
            const sqlRes = await saveStateToSqliteTransactionally(nextState, cryptoKey, {
              deferRelationalSync: true,
            });
            if (!sqlRes.ok) {
              setHealth((h) => ({ ...h, ok: false, lastError: sqlRes.error || 'فشل الحفظ الآمن في SQLite' }));
              setSaveStatus('error');
              showToast(`⚠️ ${sqlRes.error || 'فشل الحفظ في قاعدة البيانات الداخلية'}`);
              return false;
            }
            setHealth((h) => ({
              ...h,
              ok: true,
              lastError: null,
              lastSavedAt: new Date().toISOString(),
              encryptedVaultActive: Boolean(cryptoKey),
              sqliteActive: true,
            }));
            setSaveStatus('saved');
            return true;
          }

          // Web / Browser mode: Offload heavy attachments to OPFS / IndexedDB blobs (encrypted when cryptoKey present)
          const compactState = await offloadArchiveBlobs(nextState, cryptoKey);
          const serializedPlain = JSON.stringify(compactState);

          if (cryptoKey) {
            const payload = await encryptStringWithKey(serializedPlain, cryptoKey);
            const res = await writePrimaryVaultRecord(STORAGE_KEYS.VAULT, payload);
            if (!res.ok) {
              setHealth((h) => ({ ...h, ok: false, lastError: res.error || 'فشل الحفظ المشفر في IndexedDB' }));
              setSaveStatus('error');
              showToast(`⚠️ ${res.error}`);
              return false;
            }
            // Ensure no plaintext copy of modern state remains exposed once encrypted vault succeeds
            await deletePrimaryVaultRecord(STORAGE_KEYS.MORTAKIZ_PLAIN);
            const [diag, baks] = await Promise.all([getStorageDiagnostics(), getLocalBackupsAsync()]);
            applyDiagnosticsToHealth(diag, {
              lastSavedAt: new Date().toISOString(),
              encryptedVaultActive: true,
              backupsCount: baks.length,
              indexedDbActiveOverride: res.savedToIdb || diag.indexedDbSupported,
            });
            setSaveStatus('saved');
            return true;
          } else {
            const res = await writePrimaryVaultRecord(STORAGE_KEYS.MORTAKIZ_PLAIN, serializedPlain);
            if (!res.ok) {
              setHealth((h) => ({ ...h, ok: false, lastError: res.error || 'فشل الحفظ المحلي في IndexedDB' }));
              setSaveStatus('error');
              showToast(`⚠️ ${res.error}`);
              return false;
            }
            const [diag, baks] = await Promise.all([getStorageDiagnostics(), getLocalBackupsAsync()]);
            applyDiagnosticsToHealth(diag, {
              lastSavedAt: new Date().toISOString(),
              backupsCount: baks.length,
              indexedDbActiveOverride: res.savedToIdb || diag.indexedDbSupported,
            });
            setSaveStatus('saved');
            return true;
          }
        } catch (err) {
          const msg = err instanceof Error ? err.message : 'خطأ في تشفير وحفظ البيانات';
          setHealth((h) => ({ ...h, ok: false, lastError: msg }));
          setSaveStatus('error');
          showToast(`⚠️ ${msg}`);
          return false;
        } finally {
          setPendingWritesCount((c) => Math.max(0, c - 1));
        }
      };

      const queued = persistQueueRef.current.then(runWrite, runWrite);
      persistQueueRef.current = queued;
      return queued;
    },
    [applyDiagnosticsToHealth, health.autoSaveHalted, showToast]
  );

  // Flush state & relational SQLite tables cleanly when page hides or iOS moves app to background
  useEffect(() => {
    const flushNow = () => {
      if (mode === 'ready' && stateRef.current && keyRef.current) {
        persistState(stateRef.current, keyRef.current)
          .then(() => {
            if (isNativeIos()) {
              return flushPendingSqliteRelationalSync();
            }
            return true;
          })
          .catch(() => {});
      }
    };
    const onIosLifecycle = (ev: Event) => {
      const detail = (ev as CustomEvent<{ state?: string }>).detail;
      if (detail?.state === 'background') {
        flushNow();
      }
    };
    window.addEventListener('pagehide', flushNow);
    window.addEventListener('mortakiz:ios-lifecycle', onIosLifecycle);
    return () => {
      window.removeEventListener('pagehide', flushNow);
      window.removeEventListener('mortakiz:ios-lifecycle', onIosLifecycle);
    };
  }, [mode, persistState]);

  const lockVault = useCallback(() => {
    if (stateRef.current && keyRef.current) {
      persistState(stateRef.current, keyRef.current)
        .then(() => {
          if (isNativeIos()) {
            return flushPendingSqliteRelationalSync();
          }
          return true;
        })
        .catch(() => {});
    }
    triggerIosHaptic('medium');
    setActiveKey(null);
    keyRef.current = null;
    stateRef.current = null;
    setStateInternal(null);
    setMode('locked');
  }, [persistState]);

  // Automatic inactivity logout / lock
  const autoLockMinutes = state?.meta.autoLockMinutes ?? 5;
  useEffect(() => {
    if (mode !== 'ready') return;
    lastActivityRef.current = Date.now();
    const timeoutMs = Math.max(1, autoLockMinutes) * 60 * 1000;

    const bump = () => {
      lastActivityRef.current = Date.now();
    };
    const events: Array<keyof WindowEventMap> = ['pointerdown', 'keydown', 'touchstart', 'scroll'];
    events.forEach((ev) => window.addEventListener(ev, bump, { passive: true }));

    const checker = window.setInterval(() => {
      if (Date.now() - lastActivityRef.current >= timeoutMs) {
        lockVault();
        showToast('تم قفل التطبيق تلقائياً بعد فترة عدم استخدام لحماية بياناتك');
      }
    }, 10000);

    const checkElapsedLock = () => {
      if (Date.now() - lastActivityRef.current >= timeoutMs) {
        lockVault();
        showToast('تم قفل التطبيق تلقائياً لحماية البيانات');
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        checkElapsedLock();
      }
    };
    const onIosForeground = (ev: Event) => {
      const detail = (ev as CustomEvent<{ state?: string }>).detail;
      if (detail?.state === 'foreground') {
        checkElapsedLock();
      }
    };
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('mortakiz:ios-lifecycle', onIosForeground);

    return () => {
      events.forEach((ev) => window.removeEventListener(ev, bump));
      window.clearInterval(checker);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('mortakiz:ios-lifecycle', onIosForeground);
    };
  }, [mode, autoLockMinutes, lockVault, showToast]);

  const commitState = useCallback(
    (updater: (prev: MortakizState) => MortakizState, logEntry?: Omit<OperationLogEntry, 'id' | 'timestamp'>) => {
      const prev = stateRef.current;
      if (!prev) return;

      let next = updater(prev);
      if (logEntry) {
        const entry: OperationLogEntry = {
          id: uid('op'),
          timestamp: new Date().toISOString(),
          ...logEntry,
        };
        next = {
          ...next,
          operationsLog: [entry, ...(next.operationsLog || [])].slice(0, 500),
        };
        if (
          logEntry.action === 'إضافة' ||
          logEntry.action === 'تعديل' ||
          logEntry.action === 'أرشفة' ||
          logEntry.action === 'استعادة' ||
          logEntry.action === 'حذف' ||
          logEntry.action === 'استيراد' ||
          logEntry.action === 'دمج'
        ) {
          next = {
            ...next,
            meta: {
              ...next.meta,
              changesSinceLastBackup: (next.meta.changesSinceLastBackup || 0) + 1,
            },
          };
        }
      }

      // Periodic 12h encrypted auto-backup if enabled (executed strictly outside React updater)
      let shouldCreateAutoBackup = false;
      if (next.meta.autoBackupEnabled) {
        const lastAuto = next.meta.lastAutoBackupAt ? new Date(next.meta.lastAutoBackupAt).getTime() : 0;
        if (Date.now() - lastAuto > 12 * 60 * 60 * 1000) {
          next = {
            ...next,
            meta: { ...next.meta, lastAutoBackupAt: new Date().toISOString() },
          };
          shouldCreateAutoBackup = true;
        }
      }

      // Keep synchronous ref updated first so rapid back-to-back commits stack without losing edits
      stateRef.current = next;
      setStateInternal(next);

      if (shouldCreateAutoBackup) {
        saveLocalBackupItem(next, 'نسخة احتياطية دورية تلقائية', keyRef.current).catch(() => {});
      }
      persistState(next).catch(() => {});
      if (searchSyncTimerRef.current) window.clearTimeout(searchSyncTimerRef.current);
      searchSyncTimerRef.current = window.setTimeout(() => {
        syncSearchAndAttachmentIndexes(next).catch(() => {});
      }, 600);
    },
    [persistState]
  );

  const markBackupExported = useCallback(() => {
    commitState((prev) => ({
      ...prev,
      meta: {
        ...prev.meta,
        lastBackupExportedAt: new Date().toISOString(),
        changesSinceLastBackup: 0,
      },
    }));
  }, [commitState]);

  const markZipBackupExported = useCallback(() => {
    const now = new Date().toISOString();
    commitState((prev) => ({
      ...prev,
      meta: {
        ...prev.meta,
        lastZipBackupAt: now,
        lastBackupExportedAt: now,
        appVersion: CURRENT_APP_VERSION,
        changesSinceLastBackup: 0,
      },
    }));
  }, [commitState]);

  const dismissBackupReminder = useCallback(() => {
    commitState((prev) => ({
      ...prev,
      meta: {
        ...prev.meta,
        backupReminderDismissedAt: new Date().toISOString(),
      },
    }));
  }, [commitState]);

  const addRecord = useCallback(
    <K extends ArrayCollectionKey>(
      collection: K,
      moduleLabel: string,
      record: Omit<MortakizState[K][number], 'id' | 'createdAt' | 'updatedAt' | 'archived'>,
      displayTitle: string
    ) => {
      const now = new Date().toISOString();
      const id = uid(collection.slice(0, 3));
      const fullRecord = {
        ...record,
        id,
        archived: false,
        createdAt: now,
        updatedAt: now,
        history: [{ at: now, action: 'إنشاء', summary: `تم إنشاء السجل: ${displayTitle}` }],
      } as unknown as MortakizState[K][number];

      commitState(
        (prev) => ({
          ...prev,
          [collection]: [fullRecord, ...(prev[collection] as BaseRecord[])],
        }),
        {
          action: 'إضافة',
          moduleKey: collection,
          moduleLabel,
          recordId: id,
          recordTitle: displayTitle,
          result: 'نجاح',
        }
      );
      showToast(`تم حفظ "${displayTitle}" بنجاح`);
      return fullRecord;
    },
    [commitState, showToast]
  );

  const updateRecord = useCallback(
    <K extends ArrayCollectionKey>(
      collection: K,
      moduleLabel: string,
      id: string,
      patch: Partial<MortakizState[K][number]>,
      displayTitle: string
    ) => {
      const now = new Date().toISOString();
      commitState(
        (prev) => ({
          ...prev,
          [collection]: (prev[collection] as BaseRecord[]).map((item) => {
            if (item.id !== id) return item;
            const prevHistory = Array.isArray(item.history) ? item.history : [];
            return {
              ...item,
              ...patch,
              updatedAt: now,
              history: [{ at: now, action: 'تعديل', summary: `تحديث بيانات: ${displayTitle}` }, ...prevHistory].slice(0, 30),
            };
          }),
        }),
        {
          action: 'تعديل',
          moduleKey: collection,
          moduleLabel,
          recordId: id,
          recordTitle: displayTitle,
          result: 'نجاح',
        }
      );
      showToast(`تم تحديث "${displayTitle}" بنجاح`);
    },
    [commitState, showToast]
  );

  const archiveRecord = useCallback(
    <K extends ArrayCollectionKey>(
      collection: K,
      moduleLabel: string,
      id: string,
      archived: boolean,
      displayTitle: string
    ) => {
      const now = new Date().toISOString();
      commitState(
        (prev) => ({
          ...prev,
          [collection]: (prev[collection] as BaseRecord[]).map((item) => {
            if (item.id !== id) return item;
            const prevHistory = Array.isArray(item.history) ? item.history : [];
            return {
              ...item,
              archived,
              updatedAt: now,
              history: [
                { at: now, action: archived ? 'أرشفة' : 'استعادة', summary: archived ? 'نقل السجل إلى الأرشيف' : 'استعادة السجل من الأرشيف' },
                ...prevHistory,
              ].slice(0, 30),
            };
          }),
        }),
        {
          action: archived ? 'أرشفة' : 'استعادة',
          moduleKey: collection,
          moduleLabel,
          recordId: id,
          recordTitle: displayTitle,
          result: 'نجاح',
        }
      );
      showToast(archived ? `تمت أرشفة "${displayTitle}" دون حذفه` : `تمت استعادة "${displayTitle}" بنجاح`);
    },
    [commitState, showToast]
  );

  // Move deleted item safely to Trash Bin instead of instant permanent erasure
  const deleteRecord = useCallback(
    <K extends ArrayCollectionKey>(collection: K, moduleLabel: string, id: string, displayTitle: string) => {
      const now = new Date().toISOString();
      commitState(
        (prev) => {
          const list = prev[collection] as BaseRecord[];
          const target = list.find((item) => item.id === id);
          if (!target) return prev;
          const titleKey = COLLECTION_TITLE_FIELD[collection];
          const resolvedTitle =
            displayTitle ||
            String((target as unknown as Record<string, unknown>)[titleKey] || 'سجل محذوف');
          const trashItem: TrashBinItem = {
            id: uid('trsh'),
            deletedAt: now,
            sourceType: 'collection',
            collection,
            moduleLabel,
            recordTitle: resolvedTitle,
            payload: target,
          };
          return {
            ...prev,
            [collection]: list.filter((item) => item.id !== id),
            trashBin: [trashItem, ...(prev.trashBin || [])],
          };
        },
        {
          action: 'حذف',
          moduleKey: collection,
          moduleLabel,
          recordId: id,
          recordTitle: displayTitle,
          result: 'نجاح',
          details: 'نُقل إلى سلة المحذوفات بعد التأكيد المزدوج',
        }
      );
      showToast(`تم نقل "${displayTitle}" إلى سلة المحذوفات`);
    },
    [commitState, showToast]
  );

  const moveOrgItemToTrash = useCallback(
    (kind: 'orgStructure' | 'committees' | 'decisions', id: string) => {
      const now = new Date().toISOString();
      const kindLabels: Record<typeof kind, string> = {
        orgStructure: 'الهيكل التنظيمي',
        committees: 'اللجان',
        decisions: 'القرارات الإدارية',
      };
      commitState(
        (prev) => {
          const arr = prev.central[kind] as Array<Record<string, unknown> & { id: string }>;
          const target = arr.find((x) => x.id === id);
          if (!target) return prev;
          const label = String(target.role || target.name || target.title || 'بند تنظيمي');
          const trashItem: TrashBinItem = {
            id: uid('trsh'),
            deletedAt: now,
            sourceType: 'orgItem',
            orgKind: kind,
            moduleLabel: kindLabels[kind],
            recordTitle: label,
            payload: target,
          };
          return {
            ...prev,
            central: {
              ...prev.central,
              [kind]: arr.filter((x) => x.id !== id),
            },
            trashBin: [trashItem, ...(prev.trashBin || [])],
          };
        },
        {
          action: 'حذف',
          moduleKey: 'central',
          moduleLabel: kindLabels[kind],
          recordId: id,
          recordTitle: kindLabels[kind],
          result: 'نجاح',
          details: 'نُقل إلى سلة المحذوفات',
        }
      );
      showToast('تم نقل البند إلى سلة المحذوفات');
    },
    [commitState, showToast]
  );

  const moveCustomFieldToTrash = useCallback(
    (field: CustomFieldDef) => {
      const now = new Date().toISOString();
      commitState(
        (prev) => {
          const trashItem: TrashBinItem = {
            id: uid('trsh'),
            deletedAt: now,
            sourceType: 'customField',
            moduleLabel: 'حقل مخصص',
            recordTitle: field.label,
            payload: field,
          };
          return {
            ...prev,
            customFields: prev.customFields.filter((x) => x.id !== field.id),
            trashBin: [trashItem, ...(prev.trashBin || [])],
          };
        },
        {
          action: 'حذف',
          moduleKey: 'builder',
          moduleLabel: 'الحقول المخصصة',
          recordId: field.id,
          recordTitle: field.label,
          result: 'نجاح',
          details: 'نُقل إلى سلة المحذوفات',
        }
      );
      showToast(`تم نقل الحقل "${field.label}" إلى سلة المحذوفات`);
    },
    [commitState, showToast]
  );

  const moveCustomSectionRecordToTrash = useCallback(
    (section: CustomSection, rec: CustomSectionRecord) => {
      const now = new Date().toISOString();
      commitState(
        (prev) => {
          const trashItem: TrashBinItem = {
            id: uid('trsh'),
            deletedAt: now,
            sourceType: 'customSectionRecord',
            customSectionId: section.id,
            moduleLabel: section.name,
            recordTitle: rec.title,
            payload: rec,
          };
          return {
            ...prev,
            customSections: prev.customSections.map((cs) =>
              cs.id === section.id
                ? { ...cs, records: cs.records.filter((r) => r.id !== rec.id) }
                : cs
            ),
            trashBin: [trashItem, ...(prev.trashBin || [])],
          };
        },
        {
          action: 'حذف',
          moduleKey: `cs_${section.id}`,
          moduleLabel: section.name,
          recordId: rec.id,
          recordTitle: rec.title,
          result: 'نجاح',
          details: 'نُقل إلى سلة المحذوفات',
        }
      );
      showToast(`تم نقل "${rec.title}" إلى سلة المحذوفات`);
    },
    [commitState, showToast]
  );

  const restoreFromTrash = useCallback(
    (trashId: string) => {
      const now = new Date().toISOString();
      commitState(
        (prev) => {
          const trash = prev.trashBin || [];
          const item = trash.find((t) => t.id === trashId);
          if (!item) return prev;
          const remainingTrash = trash.filter((t) => t.id !== trashId);

          if (item.sourceType === 'collection' && item.collection) {
            const col = item.collection as ArrayCollectionKey;
            const currentArr = prev[col] as BaseRecord[];
            const rec = item.payload as BaseRecord;
            if (currentArr.some((x) => x.id === rec.id)) {
              return { ...prev, trashBin: remainingTrash };
            }
            const restored: BaseRecord = {
              ...rec,
              updatedAt: now,
              history: [
                { at: now, action: 'استعادة', summary: 'استعادة من سلة المحذوفات' },
                ...(Array.isArray(rec.history) ? rec.history : []),
              ].slice(0, 30),
            };
            return {
              ...prev,
              [col]: [restored, ...currentArr],
              trashBin: remainingTrash,
            };
          }

          if (item.sourceType === 'orgItem' && item.orgKind) {
            const kind = item.orgKind;
            const arr = prev.central[kind] as Array<{ id: string }>;
            const rec = item.payload as { id: string };
            return {
              ...prev,
              central: {
                ...prev.central,
                [kind]: arr.some((x) => x.id === rec.id) ? arr : [rec, ...arr],
              },
              trashBin: remainingTrash,
            };
          }

          if (item.sourceType === 'customField') {
            const cf = item.payload as CustomFieldDef;
            return {
              ...prev,
              customFields: prev.customFields.some((x) => x.id === cf.id) ? prev.customFields : [...prev.customFields, cf],
              trashBin: remainingTrash,
            };
          }

          if (item.sourceType === 'customSectionRecord' && item.customSectionId) {
            const rec = item.payload as CustomSectionRecord;
            return {
              ...prev,
              customSections: prev.customSections.map((cs) =>
                cs.id === item.customSectionId
                  ? { ...cs, records: cs.records.some((r) => r.id === rec.id) ? cs.records : [rec, ...cs.records] }
                  : cs
              ),
              trashBin: remainingTrash,
            };
          }

          return { ...prev, trashBin: remainingTrash };
        },
        {
          action: 'استعادة',
          moduleKey: 'trashBin',
          moduleLabel: 'سلة المحذوفات',
          recordId: trashId,
          recordTitle: 'استعادة سجل من سلة المحذوفات',
          result: 'نجاح',
        }
      );
      showToast('تمت استعادة السجل من سلة المحذوفات بنجاح');
    },
    [commitState, showToast]
  );

  const permanentlyDeleteFromTrash = useCallback(
    (trashId: string, title: string) => {
      const target = (stateRef.current?.trashBin || []).find((t) => t.id === trashId);
      if (target?.collection === 'archive' && target.payload && typeof target.payload === 'object') {
        const doc = target.payload as ArchiveDocument;
        if (doc.blobId) {
          deleteAttachmentBlob(doc.blobId).catch(() => {});
        }
      }
      commitState(
        (prev) => ({
          ...prev,
          trashBin: (prev.trashBin || []).filter((t) => t.id !== trashId),
        }),
        {
          action: 'حذف',
          moduleKey: 'trashBin',
          moduleLabel: 'سلة المحذوفات',
          recordId: trashId,
          recordTitle: title,
          result: 'نجاح',
          details: 'حذف نهائي بإذن صاحب التطبيق',
        }
      );
      showToast(`تم الحذف النهائي لـ "${title}"`);
    },
    [commitState, showToast]
  );

  const emptyTrash = useCallback(() => {
    const items = stateRef.current?.trashBin || [];
    items.forEach((t) => {
      if (t.collection === 'archive' && t.payload && typeof t.payload === 'object') {
        const doc = t.payload as ArchiveDocument;
        if (doc.blobId) deleteAttachmentBlob(doc.blobId).catch(() => {});
      }
    });
    commitState(
      (prev) => ({
        ...prev,
        trashBin: [],
      }),
      {
        action: 'حذف',
        moduleKey: 'trashBin',
        moduleLabel: 'سلة المحذوفات',
        recordId: 'empty_trash',
        recordTitle: `إفراغ سلة المحذوفات (${items.length} سجل)`,
        result: 'نجاح',
      }
    );
    showToast('تم إفراغ سلة المحذوفات نهائياً');
  }, [commitState, showToast]);

  const addDailyActivityWithAutoRoute = useCallback(
    (activityInput: Omit<DailyActivity, 'id' | 'createdAt' | 'updatedAt' | 'archived'>) => {
      const now = new Date().toISOString();
      const id = uid('act');
      const item: DailyActivity = {
        ...activityInput,
        id,
        bismillah: BISMILLAH,
        archived: false,
        createdAt: now,
        updatedAt: now,
        history: [{ at: now, action: 'إنشاء', summary: `تسجيل نشاط وترحيله تلقائياً` }],
      };

      const stamp = `[${item.date} - ${item.type}]: ${item.title} (${item.results || item.works})`;

      commitState(
        (prev) => {
          const nextSchools = prev.schools.map((s) =>
            item.targetType === 'مدرسة' &&
            ((item.targetId && s.id === item.targetId) || (item.targetName && (s.name.includes(item.targetName) || item.targetName.includes(s.name))))
              ? { ...s, notes: s.notes ? `${s.notes} | ${stamp}` : stamp, updatedAt: now }
              : s
          );
          const nextMosques = prev.mosques.map((m) =>
            item.targetType === 'مسجد' &&
            ((item.targetId && m.id === item.targetId) || (item.targetName && (m.name.includes(item.targetName) || item.targetName.includes(m.name))))
              ? { ...m, notes: m.notes ? `${m.notes} | ${stamp}` : stamp, updatedAt: now }
              : m
          );
          const nextFacilities = prev.facilities.map((f) =>
            item.targetType === 'مرفق' &&
            ((item.targetId && f.id === item.targetId) || (item.targetName && (f.name.includes(item.targetName) || item.targetName.includes(f.name))))
              ? { ...f, notes: f.notes ? `${f.notes} | ${stamp}` : stamp, updatedAt: now }
              : f
          );
          const nextProjects = prev.projects.map((p) =>
            item.targetType === 'مشروع' &&
            ((item.targetId && p.id === item.targetId) || (item.targetName && (p.name.includes(item.targetName) || item.targetName.includes(p.name))))
              ? { ...p, notes: p.notes ? `${p.notes} | ${stamp}` : stamp, updatedAt: now }
              : p
          );

          const archiveEntry = {
            id: uid('arc'),
            title: `تقرير نشاط: ${item.title}`,
            category: 'الأنشطة',
            linkedTo: item.village || 'عزلة الشرنمة العليا',
            villageId: item.villageId || '',
            date: item.date,
            description: `${item.works} | النتائج: ${item.results || '-'}`,
            keywords: `${item.type} ${item.village} ${item.axis}`,
            confidentiality: 'إداري داخلي' as const,
            fileName: 'daily_activity_log.txt',
            fileType: 'text/plain',
            fileSize: 0,
            fileData: '',
            archived: false,
            createdAt: now,
            updatedAt: now,
          };

          return {
            ...prev,
            dailyActivities: [item, ...prev.dailyActivities],
            schools: nextSchools,
            mosques: nextMosques,
            facilities: nextFacilities,
            projects: nextProjects,
            archive: [archiveEntry, ...prev.archive],
          };
        },
        {
          action: 'إضافة',
          moduleKey: 'dailyActivities',
          moduleLabel: 'الأنشطة والسجل اليومي',
          recordId: id,
          recordTitle: item.title,
          result: 'نجاح',
          details: `ترحيل تلقائي إلى (${item.targetType}) والأرشيف`,
        }
      );

      showToast('تم حفظ النشاط وترحيله تلقائياً للأقسام المرتبطة والأرشيف');
    },
    [commitState, showToast]
  );

  const addSafetyIncident = useCallback(
    (incidentInput: Omit<SafetyIncident, 'id' | 'createdAt' | 'updatedAt' | 'archived'>, escalateToIssue: boolean) => {
      const now = new Date().toISOString();
      const t = getTodayInfo();
      const id = uid('saf');
      const item: SafetyIncident = {
        ...incidentInput,
        id,
        archived: false,
        createdAt: now,
        updatedAt: now,
      };

      commitState(
        (prev) => {
          const nextIssues = escalateToIssue
            ? [
                {
                  id: uid('iss'),
                  recordNo: `SAF-${Math.floor(100 + Math.random() * 899)}`,
                  bismillah: BISMILLAH,
                  date: item.date || t.iso,
                  hijri: t.hijri,
                  dayName: t.dayName,
                  subject: `[سلامة: ${item.severity}] ${item.description}`,
                  villageId: item.villageId || '',
                  village: item.village,
                  issueType: item.category || 'سلامة وطوارئ',
                  priority: (item.severity === 'عاجلة' ? 'عاجلة' : 'عالية') as 'عاجلة' | 'عالية',
                  description: item.description,
                  actionTaken: item.action || 'قيد المتابعة الميدانية',
                  supervisor: prev.central.managerName,
                  status: 'قيد المعالجة',
                  closeDate: '',
                  notes: 'مرحّل تلقائياً من وحدة السلامة والطوارئ',
                  archived: false,
                  createdAt: now,
                  updatedAt: now,
                },
                ...prev.reportsAndIssues,
              ]
            : prev.reportsAndIssues;

          return {
            ...prev,
            safetyIncidents: [item, ...prev.safetyIncidents],
            reportsAndIssues: nextIssues,
          };
        },
        {
          action: 'إضافة',
          moduleKey: 'safetyIncidents',
          moduleLabel: 'السلامة والطوارئ',
          recordId: id,
          recordTitle: item.description,
          result: 'نجاح',
          details: escalateToIssue ? 'مع ترحيل تلقائي للبلاغات' : undefined,
        }
      );

      showToast(escalateToIssue ? 'تم حفظ حالة السلامة وترحيلها للبلاغات' : 'تم حفظ حالة السلامة');
    },
    [commitState, showToast]
  );

  const updateReportMemory = useCallback(
    (updater: (prev: ReportSmartMemory) => ReportSmartMemory, logLabel?: string) => {
      commitState(
        (prev) => {
          const baseMem: ReportSmartMemory = prev.reportMemory || {
            mosqueMemory: {},
            schoolMemory: {},
            moduleLeaderMemory: {},
            canonicalNames: [],
            nameAliases: {},
            approvedSuggestedSections: [],
          };
          return {
            ...prev,
            reportMemory: updater(baseMem),
          };
        },
        logLabel
          ? {
              action: 'تعديل',
              moduleKey: 'reports',
              moduleLabel: 'الذاكرة الذكية للتقارير',
              recordId: 'report_memory',
              recordTitle: logLabel,
              result: 'نجاح',
            }
          : undefined
      );
    },
    [commitState]
  );

  const applyStructuredReportLinks = useCallback(
    (
      prev: MortakizState,
      fullReport: StructuredReport,
      options: {
        isUpdate: boolean;
        schoolBackfills?: Array<{ id: string; principal?: string; studentsCount?: number }>;
        mosqueBackfills?: Array<{ id: string; khatib?: string; caretaker?: string }>;
        nextMemory: ReportSmartMemory;
      },
      now: string
    ): MortakizState => {
      const id = fullReport.id;
      const refTag = `[مرجع تقرير: ${id}]`;
      const archiveRefTag = `ref:${id}`;
      const stripTaggedSegments = (text?: string) => {
        if (!text) return '';
        if (!options.isUpdate) return text;
        return text
          .split(' | ')
          .filter((part) => !part.includes(refTag))
          .join(' | ')
          .trim();
      };

      const filterOutReportChildren = <T>(items: T[], getText: (item: T) => string | undefined): T[] =>
        options.isUpdate ? items.filter((item) => !(getText(item) || '').includes(refTag)) : items;

      const newActivities: DailyActivity[] = [];
      const newVisits: FieldVisit[] = [];
      const newMeetings: Meeting[] = [];
      const newCourses: TrainingCourse[] = [];
      const schoolStampMap = new Map<string, string[]>();
      const mosqueStampMap = new Map<string, string[]>();

      const pushSchoolStamp = (schoolId: string, line: string) => {
        if (!schoolId) return;
        const arr = schoolStampMap.get(schoolId) || [];
        arr.push(`${line} ${refTag}`);
        schoolStampMap.set(schoolId, arr);
      };

      const pushMosqueStamp = (mosqueId: string, line: string) => {
        if (!mosqueId) return;
        const arr = mosqueStampMap.get(mosqueId) || [];
        arr.push(`${line} ${refTag}`);
        mosqueStampMap.set(mosqueId, arr);
      };

      // 1. Stands -> dailyActivities
      fullReport.stands.forEach((st) => {
        newActivities.push({
          id: uid('act'),
          bismillah: BISMILLAH,
          date: fullReport.reportDate,
          hijri: fullReport.hijri,
          dayName: fullReport.dayName,
          title: st.title || `وقفة (${st.locationName})`,
          type: 'وقفة',
          villageId: st.villageId || fullReport.villageId,
          village: st.villageName || fullReport.villageName,
          location: st.locationName,
          organizer: st.leaderName || fullReport.reporterName,
          targetType: st.locationType === 'غيره' ? 'عام' : st.locationType,
          targetId: st.locationId,
          targetName: st.locationName,
          works: st.summary || st.title,
          results: `القائم: ${st.leaderName || '-'} · الحاضرون: ${st.attendeesCount}`,
          beneficiaries: Number(st.attendeesCount || 0),
          obstacles: '',
          notes: `${st.notes || ''}${st.attachmentName ? ` | مرفق: ${st.attachmentName}` : ''} ${refTag}`.trim(),
          axis: 'الوقفات والتوعية',
          status: 'منفذ',
          archived: false,
          createdAt: now,
          updatedAt: now,
        });
        if (st.locationType === 'مدرسة' && st.locationId) {
          pushSchoolStamp(st.locationId, `[${fullReport.reportDate} - وقفة]: ${st.title} (${st.attendeesCount})`);
        }
        if (st.locationType === 'مسجد' && st.locationId) {
          pushMosqueStamp(st.locationId, `[${fullReport.reportDate} - وقفة]: ${st.title} (${st.attendeesCount})`);
        }
      });

      // 2. Schools -> dailyActivities + stamps
      fullReport.schoolReports.forEach((sr) => {
        if (sr.didBroadcast) {
          newActivities.push({
            id: uid('act'),
            bismillah: BISMILLAH,
            date: fullReport.reportDate,
            hijri: fullReport.hijri,
            dayName: fullReport.dayName,
            title: `إذاعة مدرسية: ${sr.broadcastTitle || sr.schoolName}`,
            type: 'إذاعة مدرسية',
            villageId: sr.villageId,
            village: sr.villageName,
            location: sr.schoolName,
            organizer: sr.broadcastLeader,
            targetType: 'مدرسة',
            targetId: sr.schoolId,
            targetName: sr.schoolName,
            works: sr.broadcastTitle || 'إذاعة صباحية',
            results: `الطلاب الحاضرون: ${sr.broadcastAttendees} · متعلقات: ${sr.broadcastNotes || '-'}`,
            beneficiaries: Number(sr.broadcastAttendees || 0),
            obstacles: '',
            notes: `القائم بالإذاعة: ${sr.broadcastLeader} ${refTag}`,
            axis: 'التعليم والإذاعة المدرسية',
            status: 'منفذ',
            archived: false,
            createdAt: now,
            updatedAt: now,
          });
          pushSchoolStamp(sr.schoolId, `[${fullReport.reportDate} - إذاعة]: ${sr.broadcastTitle} (${sr.broadcastAttendees} طالب)`);
        }
        if (sr.didStand) {
          sr.stands.forEach((st) => {
            newActivities.push({
              id: uid('act'),
              bismillah: BISMILLAH,
              date: fullReport.reportDate,
              hijri: fullReport.hijri,
              dayName: fullReport.dayName,
              title: `وقفة مدرسية: ${st.title || sr.schoolName}`,
              type: 'وقفة مدرسية',
              villageId: sr.villageId,
              village: sr.villageName,
              location: sr.schoolName,
              organizer: st.leaderName,
              targetType: 'مدرسة',
              targetId: sr.schoolId,
              targetName: sr.schoolName,
              works: st.title,
              results: `الحاضرون: ${st.attendeesCount} · القائم: ${st.leaderName}`,
              beneficiaries: Number(st.attendeesCount || 0),
              obstacles: '',
              notes: refTag,
              axis: 'الوقفات والتوعية',
              status: 'منفذ',
              archived: false,
              createdAt: now,
              updatedAt: now,
            });
            pushSchoolStamp(sr.schoolId, `[${fullReport.reportDate} - وقفة]: ${st.title} (${st.attendeesCount})`);
          });
        }
        if (sr.hasOtherActivities) {
          sr.otherActivities.forEach((act) => {
            newActivities.push({
              id: uid('act'),
              bismillah: BISMILLAH,
              date: fullReport.reportDate,
              hijri: fullReport.hijri,
              dayName: fullReport.dayName,
              title: `نشاط مدرسي: ${act.title}`,
              type: 'نشاط مدرسي',
              villageId: sr.villageId,
              village: sr.villageName,
              location: sr.schoolName,
              organizer: act.leaderName,
              targetType: 'مدرسة',
              targetId: sr.schoolId,
              targetName: sr.schoolName,
              works: act.notes || act.title,
              results: `المشاركون: ${act.count} · القائم: ${act.leaderName}`,
              beneficiaries: Number(act.count || 0),
              obstacles: '',
              notes: refTag,
              axis: 'الأنشطة التعليمية',
              status: 'منفذ',
              archived: false,
              createdAt: now,
              updatedAt: now,
            });
            pushSchoolStamp(sr.schoolId, `[${fullReport.reportDate} - نشاط]: ${act.title}`);
          });
        }
      });

      // 3. Mosques -> dailyActivities + stamps
      fullReport.mosqueReports.forEach((mr) => {
        if (mr.hasKhatira) {
          newActivities.push({
            id: uid('act'),
            bismillah: BISMILLAH,
            date: fullReport.reportDate,
            hijri: fullReport.hijri,
            dayName: fullReport.dayName,
            title: `خاطرة: ${mr.khatiraTitle || mr.mosqueName}`,
            type: 'خاطرة',
            villageId: mr.villageId,
            village: mr.villageName,
            location: mr.mosqueName,
            organizer: mr.khatiraLeader,
            targetType: 'مسجد',
            targetId: mr.mosqueId,
            targetName: mr.mosqueName,
            works: mr.khatiraTitle,
            results: `الحاضرون: ${mr.khatiraAttendees} · القائم: ${mr.khatiraLeader}`,
            beneficiaries: Number(mr.khatiraAttendees || 0),
            obstacles: '',
            notes: refTag,
            axis: 'المساجد والتوعية',
            status: 'منفذ',
            archived: false,
            createdAt: now,
            updatedAt: now,
          });
          pushMosqueStamp(mr.mosqueId, `[${fullReport.reportDate} - خاطرة]: ${mr.khatiraTitle} (${mr.khatiraAttendees})`);
        }
        if (mr.hasQuranCircle) {
          const totalStudents = mr.circles.reduce((s, c) => s + Number(c.studentsCount || 0), 0);
          const summary = mr.circles
            .map((c, idx) => `حلقة ${idx + 1}: ${c.teacherName} (${c.studentsCount} طالب - ${c.levelAndNotes})`)
            .join(' | ');
          newActivities.push({
            id: uid('act'),
            bismillah: BISMILLAH,
            date: fullReport.reportDate,
            hijri: fullReport.hijri,
            dayName: fullReport.dayName,
            title: `حلقات قرآن (${mr.circles.length}) — ${mr.mosqueName}`,
            type: 'حلقة قرآن',
            villageId: mr.villageId,
            village: mr.villageName,
            location: mr.mosqueName,
            organizer: mr.circles[0]?.teacherName || '',
            targetType: 'مسجد',
            targetId: mr.mosqueId,
            targetName: mr.mosqueName,
            works: summary || 'انعقاد حلقات تحفيظ القرآن الكريم',
            results: `عدد الحلقات: ${mr.circles.length} · إجمالي الطلاب: ${totalStudents}`,
            beneficiaries: totalStudents,
            obstacles: '',
            notes: refTag,
            axis: 'التعليم القرآني',
            status: 'منفذ',
            archived: false,
            createdAt: now,
            updatedAt: now,
          });
          pushMosqueStamp(mr.mosqueId, `[${fullReport.reportDate} - حلقات قرآن]: ${mr.circles.length} حلقة (${totalStudents} طالب)`);
        }
        if (mr.didOfficialKhutbah) {
          newActivities.push({
            id: uid('act'),
            bismillah: BISMILLAH,
            date: fullReport.reportDate,
            hijri: fullReport.hijri,
            dayName: fullReport.dayName,
            title: `خطبة الجمعة: ${mr.khutbahTitle || mr.mosqueName}`,
            type: 'خطبة جمعة',
            villageId: mr.villageId,
            village: mr.villageName,
            location: mr.mosqueName,
            organizer: mr.khatibName,
            targetType: 'مسجد',
            targetId: mr.mosqueId,
            targetName: mr.mosqueName,
            works: mr.khutbahTitle,
            results: `الخطيب: ${mr.khatibName} · الحاضرون: ${mr.khutbahAttendees}`,
            beneficiaries: Number(mr.khutbahAttendees || 0),
            obstacles: '',
            notes: refTag,
            axis: 'المساجد والجمعة',
            status: 'منفذ',
            archived: false,
            createdAt: now,
            updatedAt: now,
          });
          pushMosqueStamp(mr.mosqueId, `[${fullReport.reportDate} - خطبة جمعة]: ${mr.khutbahTitle} (${mr.khatibName})`);
        }
        if (mr.didPostFridayStand) {
          newActivities.push({
            id: uid('act'),
            bismillah: BISMILLAH,
            date: fullReport.reportDate,
            hijri: fullReport.hijri,
            dayName: fullReport.dayName,
            title: `وقفة بعد الجمعة: ${mr.postStandTitle || mr.mosqueName}`,
            type: 'وقفة بعد الجمعة',
            villageId: mr.villageId,
            village: mr.villageName,
            location: mr.mosqueName,
            organizer: mr.postStandLeader,
            targetType: 'مسجد',
            targetId: mr.mosqueId,
            targetName: mr.mosqueName,
            works: mr.postStandTitle,
            results: `الحاضرون: ${mr.postStandAttendees} · القائم: ${mr.postStandLeader}`,
            beneficiaries: Number(mr.postStandAttendees || 0),
            obstacles: '',
            notes: refTag,
            axis: 'الوقفات والتوعية',
            status: 'منفذ',
            archived: false,
            createdAt: now,
            updatedAt: now,
          });
          pushMosqueStamp(mr.mosqueId, `[${fullReport.reportDate} - وقفة جمعة]: ${mr.postStandTitle}`);
        }
      });

      // 4. Visited Villages -> fieldVisits
      fullReport.villageVisits
        .filter((vv) => vv.visited)
        .forEach((vv) => {
          newVisits.push({
            id: uid('vis'),
            date: vv.visitDate || fullReport.reportDate,
            place: vv.villageName,
            villageId: vv.villageId,
            village: vv.villageName,
            targetEntity: `زيارة ميدانية — ${vv.villageName}`,
            purpose: vv.works || 'زيارة متابعة وتواصل ميدانية',
            notes: `${vv.metPeople ? `تمت مقابلة: ${vv.metPeople}` : ''}${vv.notes ? ` | ${vv.notes}` : ''}${vv.attachmentName ? ` | مرفق: ${vv.attachmentName}` : ''} ${refTag}`.trim(),
            needs: vv.needs || '',
            recommendations: '',
            requiredActions: vv.needs ? 'متابعة الاحتياجات المرصودة' : '',
            followUpStatus: vv.needs ? 'قيد المتابعة' : 'مكتملة',
            nextFollowUpDate: '',
            archived: false,
            createdAt: now,
            updatedAt: now,
          });
        });

      // 5. Meetings -> meetings
      fullReport.meetings.forEach((mtg) => {
        newMeetings.push({
          id: uid('mtg'),
          title: mtg.agenda ? `اجتماع: ${mtg.agenda.slice(0, 60)}` : `اجتماع (${mtg.place})`,
          date: mtg.date || fullReport.reportDate,
          place: mtg.place,
          villageId: mtg.villageId || fullReport.villageId,
          organizer: mtg.organizer || fullReport.reporterName,
          agenda: mtg.agenda,
          discussionSummary: `الحاضرون (${mtg.attendeesCount}): ${mtg.attendees}`,
          decisions: mtg.decisions,
          recommendations: `${mtg.notes || ''} ${refTag}`.trim(),
          results: `عدد الحضور: ${mtg.attendeesCount}`,
          archived: false,
          createdAt: now,
          updatedAt: now,
        });
      });

      // 6. Courses -> courses
      fullReport.courses.forEach((crs) => {
        newCourses.push({
          id: uid('crs'),
          title: crs.title,
          field: crs.locationType,
          organizer: crs.trainerName || fullReport.reporterName,
          place: `${crs.locationType}: ${crs.locationName}`,
          date: fullReport.reportDate,
          participantsCount: Number(crs.traineesCount || 0),
          participantsList: crs.villageName || fullReport.villageName,
          results: `المدة: ${crs.duration || '-'} · المتدربون: ${crs.traineesCount}`,
          reportNotes: `${crs.notes || ''} ${refTag}`.trim(),
          archived: false,
          createdAt: now,
          updatedAt: now,
        });
      });

      // One-time backfills for school/mosque missing details + stamps
      const sBackfillMap = new Map((options.schoolBackfills || []).map((b) => [b.id, b]));
      const mBackfillMap = new Map((options.mosqueBackfills || []).map((b) => [b.id, b]));

      const nextSchools = prev.schools.map((s) => {
        const bf = sBackfillMap.get(s.id);
        const stamps = schoolStampMap.get(s.id);
        const baseNotes = stripTaggedSegments(s.notes);
        const notesChanged = options.isUpdate && baseNotes !== (s.notes || '');
        if (!bf && (!stamps || stamps.length === 0) && !notesChanged) return s;
        const joinedStamp = stamps ? stamps.join(' | ') : '';
        return {
          ...s,
          ...(bf?.principal ? { principal: bf.principal } : {}),
          ...(bf?.studentsCount && bf.studentsCount > 0 ? { studentsCount: bf.studentsCount } : {}),
          notes: joinedStamp ? (baseNotes ? `${baseNotes} | ${joinedStamp}` : joinedStamp) : baseNotes,
          updatedAt: now,
        };
      });

      const nextMosques = prev.mosques.map((m) => {
        const bf = mBackfillMap.get(m.id);
        const stamps = mosqueStampMap.get(m.id);
        const baseNotes = stripTaggedSegments(m.notes);
        const notesChanged = options.isUpdate && baseNotes !== (m.notes || '');
        if (!bf && (!stamps || stamps.length === 0) && !notesChanged) return m;
        const joinedStamp = stamps ? stamps.join(' | ') : '';
        return {
          ...m,
          ...(bf?.khatib ? { khatib: bf.khatib } : {}),
          ...(bf?.caretaker ? { caretaker: bf.caretaker } : {}),
          notes: joinedStamp ? (baseNotes ? `${baseNotes} | ${joinedStamp}` : joinedStamp) : baseNotes,
          updatedAt: now,
        };
      });

      let nextTasks = filterOutReportChildren([...prev.tasks], (t) => t.notes);
      let nextCouncils = filterOutReportChildren([...prev.councils], (c) => c.notes);
      let nextIssues = filterOutReportChildren([...prev.reportsAndIssues], (i) => i.notes);
      let nextSocial = filterOutReportChildren([...prev.socialAffairs], (s) => s.notes);
      let nextSafety = filterOutReportChildren([...prev.safetyIncidents], (s) => s.action);
      let nextStudies = filterOutReportChildren([...prev.studies], (s) => s.summary);
      let nextEduPrograms = filterOutReportChildren([...prev.educationPrograms], (e) => e.notes);
      let nextFacilities = prev.facilities.map((f) => {
        if (!options.isUpdate) return f;
        const cleaned = stripTaggedSegments(f.notes);
        return cleaned !== (f.notes || '') ? { ...f, notes: cleaned, updatedAt: now } : f;
      });
      let nextProjects = prev.projects.map((p) => {
        if (!options.isUpdate) return p;
        const cleaned = stripTaggedSegments(p.notes);
        return cleaned !== (p.notes || '') ? { ...p, notes: cleaned, updatedAt: now } : p;
      });
      let nextCustomSections = prev.customSections.map((cs) =>
        options.isUpdate
          ? { ...cs, records: (cs.records || []).filter((r) => !(r.notes || r.details || '').includes(refTag)) }
          : cs
      );
      const extraActivities: DailyActivity[] = [];

      fullReport.extraModules
        .filter((em) => em.didConduct && em.entries.length > 0)
        .forEach((em) => {
          em.entries.forEach((ent) => {
            const vId = ent.villageId || fullReport.villageId;
            const vName = ent.villageName || fullReport.villageName;
            if (em.moduleKey === 'tasks') {
              nextTasks = [
                {
                  id: uid('tsk'),
                  title: ent.targetName || 'مهمة من التقرير التفاعلي',
                  description: ent.how,
                  unitName: ent.where || 'الإدارة العامة',
                  villageId: vId,
                  village: vName,
                  assignedDate: fullReport.reportDate,
                  dueDate: fullReport.reportDate,
                  priority: 'متوسطة',
                  status: 'جديدة',
                  progress: 0,
                  result: ent.notes,
                  notes: `القائم: ${ent.leader} ${refTag}`,
                  archived: false,
                  createdAt: now,
                  updatedAt: now,
                },
                ...nextTasks,
              ];
            } else if (em.moduleKey === 'councils') {
              nextCouncils = [
                {
                  id: uid('ccl'),
                  sessionType: 'مجلس / جلسة عامة',
                  date: fullReport.reportDate,
                  location: ent.where,
                  villageId: vId,
                  village: vName,
                  organizer: ent.leader,
                  topic: ent.targetName || ent.how,
                  attendanceCount: Number(ent.count || 0),
                  results: ent.how,
                  recommendations: ent.notes,
                  resultingTasks: '',
                  notes: refTag,
                  archived: false,
                  createdAt: now,
                  updatedAt: now,
                },
                ...nextCouncils,
              ];
            } else if (em.moduleKey === 'reportsAndIssues') {
              nextIssues = [
                {
                  id: uid('iss'),
                  recordNo: `REP-${Math.floor(100 + Math.random() * 899)}`,
                  bismillah: BISMILLAH,
                  date: fullReport.reportDate,
                  hijri: fullReport.hijri,
                  dayName: fullReport.dayName,
                  subject: ent.targetName || 'بلاغ/طلب ميداني',
                  villageId: vId,
                  village: vName,
                  issueType: ent.where || 'خدمات',
                  priority: 'عالية',
                  description: ent.how,
                  actionTaken: ent.notes,
                  supervisor: ent.leader || fullReport.reporterName,
                  status: 'جديد',
                  closeDate: '',
                  notes: refTag,
                  archived: false,
                  createdAt: now,
                  updatedAt: now,
                },
                ...nextIssues,
              ];
            } else if (em.moduleKey === 'socialAffairs') {
              nextSocial = [
                {
                  id: uid('soc'),
                  programName: ent.targetName || 'مبادرة تكافل اجتماعي',
                  category: 'تكافل اجتماعي',
                  villageId: vId,
                  village: vName,
                  targetGroup: ent.where,
                  beneficiariesCount: Number(ent.count || 0),
                  date: fullReport.reportDate,
                  status: 'منفذ',
                  supportDetails: ent.how,
                  notes: `القائم: ${ent.leader} · ${ent.notes} ${refTag}`,
                  archived: false,
                  createdAt: now,
                  updatedAt: now,
                },
                ...nextSocial,
              ];
            } else if (em.moduleKey === 'safetyIncidents') {
              nextSafety = [
                {
                  id: uid('saf'),
                  date: fullReport.reportDate,
                  villageId: vId,
                  village: vName,
                  category: ent.where || 'متابعة سلامة',
                  severity: 'متوسطة',
                  description: `${ent.targetName}: ${ent.how}`,
                  action: `${ent.notes || 'متابعة ميدانية'} ${refTag}`.trim(),
                  status: 'قيد المتابعة',
                  archived: false,
                  createdAt: now,
                  updatedAt: now,
                },
                ...nextSafety,
              ];
            } else if (em.moduleKey === 'studies') {
              nextStudies = [
                {
                  id: uid('std'),
                  title: ent.targetName || 'دراسة احتياج ميداني',
                  villageId: vId,
                  village: vName,
                  sector: ent.where || 'خدمات',
                  priority: 'عالية',
                  estimatedCost: 'قيد التقدير',
                  status: 'مقترحة',
                  summary: `${ent.how} | القائم: ${ent.leader} | ${ent.notes} ${refTag}`.trim(),
                  archived: false,
                  createdAt: now,
                  updatedAt: now,
                },
                ...nextStudies,
              ];
            } else if (em.moduleKey === 'educationPrograms') {
              nextEduPrograms = [
                {
                  id: uid('edp'),
                  subType: 'برنامج تعليمي',
                  title: ent.targetName || 'نشاط تعليمي',
                  villageId: vId,
                  village: vName,
                  organizer: ent.leader,
                  beneficiariesCount: Number(ent.count || 0),
                  date: fullReport.reportDate,
                  status: 'نشط',
                  notes: `${ent.how} | ${ent.notes} ${refTag}`.trim(),
                  archived: false,
                  createdAt: now,
                  updatedAt: now,
                },
                ...nextEduPrograms,
              ];
            } else if (em.moduleKey === 'facilities') {
              const matchedFac = ent.targetId && nextFacilities.some((f) => f.id === ent.targetId);
              if (matchedFac) {
                const stamp = `[${fullReport.reportDate}]: ${ent.how} (القائم: ${ent.leader}) ${refTag}`;
                nextFacilities = nextFacilities.map((f) =>
                  f.id === ent.targetId ? { ...f, notes: f.notes ? `${f.notes} | ${stamp}` : stamp, updatedAt: now } : f
                );
              } else {
                extraActivities.push({
                  id: uid('act'),
                  date: fullReport.reportDate,
                  hijri: fullReport.hijri,
                  dayName: fullReport.dayName,
                  title: `متابعة مرفق: ${ent.targetName || ent.where}`,
                  type: 'متابعة مرفق',
                  villageId: vId,
                  village: vName,
                  targetType: 'مرفق',
                  targetId: ent.targetId,
                  targetName: ent.targetName,
                  works: ent.how,
                  results: ent.notes,
                  beneficiaries: Number(ent.count || 0),
                  obstacles: '',
                  notes: `القائم: ${ent.leader} ${refTag}`,
                  axis: em.moduleLabel,
                  status: 'منفذ',
                  archived: false,
                  createdAt: now,
                  updatedAt: now,
                });
              }
            } else if (em.moduleKey === 'projects') {
              const matchedProj = ent.targetId && nextProjects.some((p) => p.id === ent.targetId);
              if (matchedProj) {
                const stamp = `[${fullReport.reportDate}]: ${ent.how} (القائم: ${ent.leader}) ${refTag}`;
                nextProjects = nextProjects.map((p) =>
                  p.id === ent.targetId ? { ...p, notes: p.notes ? `${p.notes} | ${stamp}` : stamp, updatedAt: now } : p
                );
              } else {
                extraActivities.push({
                  id: uid('act'),
                  date: fullReport.reportDate,
                  hijri: fullReport.hijri,
                  dayName: fullReport.dayName,
                  title: `متابعة مشروع: ${ent.targetName || ent.where}`,
                  type: 'متابعة مشروع',
                  villageId: vId,
                  village: vName,
                  targetType: 'مشروع',
                  targetId: ent.targetId,
                  targetName: ent.targetName,
                  works: ent.how,
                  results: ent.notes,
                  beneficiaries: Number(ent.count || 0),
                  obstacles: '',
                  notes: `القائم: ${ent.leader} ${refTag}`,
                  axis: em.moduleLabel,
                  status: 'منفذ',
                  archived: false,
                  createdAt: now,
                  updatedAt: now,
                });
              }
            } else if (em.moduleKey.startsWith('cs_')) {
              const csId = em.moduleKey.slice(3);
              nextCustomSections = nextCustomSections.map((cs) =>
                cs.id === csId
                  ? {
                      ...cs,
                      records: [
                        {
                          id: uid('csr'),
                          title: ent.targetName || em.moduleLabel,
                          villageId: vId,
                          village: vName,
                          date: fullReport.reportDate,
                          details: `${ent.where ? `المكان: ${ent.where} · ` : ''}${ent.how} · القائم: ${ent.leader} (${ent.count})`,
                          status: 'نشط',
                          notes: `${ent.notes} ${refTag}`.trim(),
                          archived: false,
                          createdAt: now,
                          updatedAt: now,
                        },
                        ...(cs.records || []),
                      ],
                    }
                  : cs
              );
            } else {
              extraActivities.push({
                id: uid('act'),
                date: fullReport.reportDate,
                hijri: fullReport.hijri,
                dayName: fullReport.dayName,
                title: `${em.moduleLabel}: ${ent.targetName || ent.where}`,
                type: em.moduleLabel,
                villageId: vId,
                village: vName,
                targetType: 'عام',
                targetName: ent.targetName,
                works: ent.how,
                results: ent.notes,
                beneficiaries: Number(ent.count || 0),
                obstacles: '',
                notes: `القائم: ${ent.leader} ${refTag}`,
                axis: em.moduleLabel,
                status: 'منفذ',
                archived: false,
                createdAt: now,
                updatedAt: now,
              });
            }
          });
        });

      const baseDailyActivities = filterOutReportChildren(prev.dailyActivities, (a) => a.notes);
      const baseFieldVisits = filterOutReportChildren(prev.fieldVisits, (v) => v.notes);
      const baseMeetings = filterOutReportChildren(prev.meetings, (m) => m.recommendations);
      const baseCourses = filterOutReportChildren(prev.courses, (c) => c.reportNotes);
      const baseArchive = options.isUpdate
        ? prev.archive.filter((arc) => !(arc.keywords || '').includes(archiveRefTag) && !(arc.fileName || '').includes(`structured_report_${id}_`))
        : prev.archive;

      const archiveEntry: ArchiveDocument = {
        id: uid('arc'),
        title: `تقرير ${fullReport.reportType} تفاعلي (${fullReport.reportDate}) — ${fullReport.uzlah} / ${fullReport.villageName}`,
        category: 'التقارير',
        linkedTo: `${fullReport.uzlah} · ${fullReport.villageName}`,
        villageId: fullReport.villageId,
        date: fullReport.reportDate,
        description: fullReport.linkedSummary || `معد التقرير: ${fullReport.reporterName}`,
        keywords: `تقرير ذكي ${fullReport.reportType} ${fullReport.uzlah} ${fullReport.villageName} ${fullReport.reporterName} ${archiveRefTag}`,
        confidentiality: 'إداري داخلي',
        fileName: `structured_report_${id}_${fullReport.reportDate}.txt`,
        fileType: 'text/plain',
        fileSize: 0,
        fileData: '',
        archived: false,
        createdAt: now,
        updatedAt: now,
      };

      const nextStructuredReports = options.isUpdate
        ? (prev.structuredReports || []).map((r) => (r.id === id ? fullReport : r))
        : [fullReport, ...(prev.structuredReports || [])];

      return {
        ...prev,
        structuredReports: nextStructuredReports,
        reportMemory: { ...options.nextMemory, lastUzlahUsed: fullReport.uzlah },
        schools: nextSchools,
        mosques: nextMosques,
        facilities: nextFacilities,
        projects: nextProjects,
        tasks: nextTasks,
        councils: nextCouncils,
        reportsAndIssues: nextIssues,
        socialAffairs: nextSocial,
        safetyIncidents: nextSafety,
        studies: nextStudies,
        educationPrograms: nextEduPrograms,
        customSections: nextCustomSections,
        dailyActivities: [...extraActivities, ...newActivities, ...baseDailyActivities],
        fieldVisits: [...newVisits, ...baseFieldVisits],
        meetings: [...newMeetings, ...baseMeetings],
        courses: [...newCourses, ...baseCourses],
        archive: [archiveEntry, ...baseArchive],
      };
    },
    []
  );

  const saveStructuredReport = useCallback(
    (payload: {
      report: Omit<StructuredReport, 'id' | 'createdAt' | 'updatedAt' | 'archived'>;
      schoolBackfills?: Array<{ id: string; principal?: string; studentsCount?: number }>;
      mosqueBackfills?: Array<{ id: string; khatib?: string; caretaker?: string }>;
      nextMemory: ReportSmartMemory;
    }): StructuredReport => {
      const now = new Date().toISOString();
      const id = uid('srep');
      const fallbackUzlah = stateRef.current?.meta.uzlah || 'العزلة';
      const fullReport: StructuredReport = {
        ...payload.report,
        uzlah: (payload.report.uzlah || fallbackUzlah).trim(),
        id,
        archived: false,
        createdAt: now,
        updatedAt: now,
      };

      commitState(
        (prev) =>
          applyStructuredReportLinks(
            prev,
            fullReport,
            {
              isUpdate: false,
              schoolBackfills: payload.schoolBackfills,
              mosqueBackfills: payload.mosqueBackfills,
              nextMemory: payload.nextMemory,
            },
            now
          ),
        {
          action: 'إضافة',
          moduleKey: 'reports',
          moduleLabel: 'التقارير الذكية المتسلسلة',
          recordId: id,
          recordTitle: `تقرير ${fullReport.reportType} (${fullReport.reportDate}) — ${fullReport.uzlah}`,
          result: 'نجاح',
          details: fullReport.linkedSummary,
        }
      );

      showToast('تم حفظ التقرير وربط جميع إجاباته تلقائياً بالعزلة والقرى والمدارس والمساجد والأقسام والأرشيف');
      return fullReport;
    },
    [applyStructuredReportLinks, commitState, showToast]
  );

  const updateStructuredReport = useCallback(
    (
      reportId: string,
      payload: {
        report: Omit<StructuredReport, 'id' | 'createdAt' | 'updatedAt' | 'archived'>;
        schoolBackfills?: Array<{ id: string; principal?: string; studentsCount?: number }>;
        mosqueBackfills?: Array<{ id: string; khatib?: string; caretaker?: string }>;
        nextMemory: ReportSmartMemory;
      }
    ): StructuredReport => {
      const now = new Date().toISOString();
      const prevExisting = (stateRef.current?.structuredReports || []).find((r) => r.id === reportId);
      const fallbackUzlah = stateRef.current?.meta.uzlah || 'العزلة';
      const fullReport: StructuredReport = {
        ...payload.report,
        uzlah: (payload.report.uzlah || fallbackUzlah).trim(),
        id: reportId,
        archived: prevExisting?.archived ?? false,
        createdAt: prevExisting?.createdAt || now,
        updatedAt: now,
      };

      commitState(
        (prev) =>
          applyStructuredReportLinks(
            prev,
            fullReport,
            {
              isUpdate: true,
              schoolBackfills: payload.schoolBackfills,
              mosqueBackfills: payload.mosqueBackfills,
              nextMemory: payload.nextMemory,
            },
            now
          ),
        {
          action: 'تعديل',
          moduleKey: 'reports',
          moduleLabel: 'التقارير الذكية المتسلسلة',
          recordId: reportId,
          recordTitle: `تحديث تقرير ${fullReport.reportType} (${fullReport.reportDate}) — ${fullReport.uzlah}`,
          result: 'نجاح',
          details: fullReport.linkedSummary,
        }
      );

      showToast('تم تحديث التقرير وإعادة مواءمة السجلات المرتبطة به دون تكرار');
      return fullReport;
    },
    [applyStructuredReportLinks, commitState, showToast]
  );

  // Verify user password against PBKDF2 verifier or legacy PIN_HASH (IndexedDB primary + localStorage mirror)
  const verifyStoredPassword = useCallback(async (password: string): Promise<{ ok: boolean; error?: string; isLegacyHash?: boolean }> => {
    const trimmed = password.trim();
    if (!trimmed) return { ok: false, error: 'يرجى إدخال كلمة المرور.' };
    const saltB64 = await readPrimaryVaultRecord(STORAGE_KEYS.SALT);
    if (!saltB64) return { ok: false, error: 'لم يتم إعداد كلمة مرور للخزنة بعد.' };

    const verifier = await readPrimaryVaultRecord(STORAGE_KEYS.VERIFIER);
    if (verifier) {
      const check = await deriveAuthVerifier(trimmed, b64ToBytes(saltB64));
      return check === verifier ? { ok: true, isLegacyHash: false } : { ok: false, error: 'كلمة المرور غير صحيحة.' };
    }

    const pinHash = await readPrimaryVaultRecord(STORAGE_KEYS.PIN_HASH);
    if (pinHash) {
      const checkHash = await sha256Hex(`${trimmed}:${saltB64}`);
      return checkHash === pinHash ? { ok: true, isLegacyHash: true } : { ok: false, error: 'كلمة المرور غير صحيحة.' };
    }

    return { ok: false, error: 'تعذر التحقق من كلمة المرور.' };
  }, []);

  // Mandatory First-Run Password Setup (encrypts existing/migrated/initial state without losing a single record)
  const setupInitialPassword = useCallback(
    async (password: string): Promise<{ ok: boolean; error?: string }> => {
      const trimmed = password.trim();
      if (trimmed.length < 6) {
        return { ok: false, error: 'يرجى اختيار كلمة مرور قوية من 6 أحرف/أرقام على الأقل.' };
      }
      try {
        const salt = crypto.getRandomValues(new Uint8Array(16));
        const saltB64 = bytesToB64(salt);
        const verifier = await deriveAuthVerifier(trimmed, salt);
        await writePrimaryVaultRecord(STORAGE_KEYS.SALT, saltB64);
        await writePrimaryVaultRecord(STORAGE_KEYS.VERIFIER, verifier);
        await deletePrimaryVaultRecord(STORAGE_KEYS.PIN_HASH);

        const key = await deriveAesKey(trimmed, salt);
        const baseState = stateRef.current || createInitialState();
        keyRef.current = key;
        stateRef.current = baseState;
        setActiveKey(key);
        setStateInternal(baseState);
        setMode('ready');

        await persistState(baseState, key);
        if (isNativeIos()) {
          await migrateLegacyStateIntoSqlite(
            baseState,
            boot.migratedFromLegacy ? 'yaumireport-state-v2' : 'initial_ios_setup',
            key
          );
        }
        if (boot.migratedFromLegacy) {
          await saveLocalBackupItem(baseState, 'نسخة أمان تلقائية عند الترقية المشفرة من yaumireport-state-v2', key);
        } else {
          await saveLocalBackupItem(baseState, 'نسخة أمان أولية مشفرة عند تفعيل كلمة المرور', key);
        }
        await refreshHealth();
        showToast(
          isNativeIos()
            ? 'تم تأمين الخزنة في Apple Keychain وقاعدة SQLite الداخلية وحفظ كافة السجلات بنجاح'
            : 'تم تأمين الخزنة المحلية بالتشفير وحفظ جميع السجلات في IndexedDB بنجاح'
        );
        return { ok: true };
      } catch (err) {
        return { ok: false, error: err instanceof Error ? err.message : 'تعذر إعداد التشفير المحلي.' };
      }
    },
    [boot.migratedFromLegacy, persistState, refreshHealth, showToast]
  );

  const unlockVault = useCallback(
    async (pin: string): Promise<{ ok: boolean; error?: string }> => {
      const trimmed = pin.trim();
      if (trimmed.length < 4) {
        return { ok: false, error: 'يرجى إدخال كلمة مرور صالحة.' };
      }
      try {
        const check = await verifyStoredPassword(trimmed);
        if (!check.ok) {
          return { ok: false, error: check.error || 'كلمة المرور غير صحيحة.' };
        }

        const saltB64 = (await readPrimaryVaultRecord(STORAGE_KEYS.SALT))!;
        const saltBytes = b64ToBytes(saltB64);
        const key = await deriveAesKey(trimmed, saltBytes);

        // Transparently upgrade legacy SHA-256 PIN_HASH to PBKDF2 VERIFIER
        if (check.isLegacyHash) {
          const newVerifier = await deriveAuthVerifier(trimmed, saltBytes);
          await writePrimaryVaultRecord(STORAGE_KEYS.VERIFIER, newVerifier);
          await deletePrimaryVaultRecord(STORAGE_KEYS.PIN_HASH);
        }

        let decodedState: MortakizState | null = null;
        if (isNativeIos()) {
          decodedState = await loadStateFromSqlite(key);
        }
        if (!decodedState) {
          const rawVault = await readPrimaryVaultRecord(STORAGE_KEYS.VAULT);
          if (rawVault) {
            const plainStr = await decryptStringWithKey(rawVault, key);
            decodedState = migrateStateSafely(JSON.parse(plainStr));
            if (isNativeIos()) {
              await migrateLegacyStateIntoSqlite(decodedState, 'indexeddb_vault_upgrade', key);
            }
          } else {
            decodedState = stateRef.current || createInitialState();
          }
        }

        keyRef.current = key;
        stateRef.current = decodedState;
        setActiveKey(key);
        setStateInternal(decodedState);
        setMode('ready');
        lastActivityRef.current = Date.now();
        triggerIosHaptic('success');
        await persistState(decodedState, key);
        await refreshBiometricStatus();
        return { ok: true };
      } catch {
        triggerIosHaptic('error');
        return { ok: false, error: 'تعذر فك التشفير. تأكد من صحة كلمة المرور أو سلامة الخزنة.' };
      }
    },
    [persistState, refreshBiometricStatus, verifyStoredPassword]
  );

  const unlockWithBiometric = useCallback(async (): Promise<{ ok: boolean; error?: string }> => {
    try {
      const bioRes = await verifyBiometricAndUnwrapVaultKey();
      if (!bioRes.ok || !bioRes.key) {
        triggerIosHaptic('error');
        return { ok: false, error: bioRes.error || 'تعذر التحقق بالبصمة الحيوية' };
      }
      let decodedState: MortakizState | null = null;
      if (isNativeIos()) {
        decodedState = await loadStateFromSqlite(bioRes.key);
      }
      if (!decodedState) {
        const rawVault = await readPrimaryVaultRecord(STORAGE_KEYS.VAULT);
        if (rawVault) {
          const plainStr = await decryptStringWithKey(rawVault, bioRes.key);
          decodedState = migrateStateSafely(JSON.parse(plainStr));
        } else {
          decodedState = stateRef.current || createInitialState();
        }
      }
      keyRef.current = bioRes.key;
      stateRef.current = decodedState;
      setActiveKey(bioRes.key);
      setStateInternal(decodedState);
      setMode('ready');
      lastActivityRef.current = Date.now();
      triggerIosHaptic('success');
      await persistState(decodedState, bioRes.key);
      await refreshBiometricStatus();
      showToast('تم فتح الخزنة ببصمة الوجه / الإصبع بنجاح');
      return { ok: true };
    } catch {
      return {
        ok: false,
        error: 'تعذر فك تشفير الخزنة بالمفتاح الحيوي. يرجى الدخول بكلمة المرور وإعادة ربط البصمة.',
      };
    }
  }, [persistState, refreshBiometricStatus, showToast]);

  const enrollBiometric = useCallback(
    async (verifiedPassword: string): Promise<{ ok: boolean; error?: string }> => {
      const check = await verifyStoredPassword(verifiedPassword);
      if (!check.ok) {
        return { ok: false, error: check.error || 'كلمة المرور غير صحيحة' };
      }
      const ownerLabel = stateRef.current?.meta.ownerTitle || 'صاحب النظام';
      const res = await enrollBiometricUnlock(verifiedPassword, ownerLabel);
      if (!res.ok) {
        return res;
      }
      commitState((prev) => ({
        ...prev,
        meta: { ...prev.meta, biometricEnabled: true },
      }));
      await refreshBiometricStatus();
      showToast('تم ربط الدخول ببصمة الوجه / الإصبع بنجاح على هذا الجهاز');
      return { ok: true };
    },
    [commitState, refreshBiometricStatus, showToast, verifyStoredPassword]
  );

  const disableBiometric = useCallback(async () => {
    await clearBiometricEnrollment();
    commitState((prev) => ({
      ...prev,
      meta: { ...prev.meta, biometricEnabled: false },
    }));
    await refreshBiometricStatus();
    showToast('تم إلغاء ربط الدخول بالبصمة الحيوية');
  }, [commitState, refreshBiometricStatus, showToast]);

  const changeOwnerPin = useCallback(
    async (newPin: string): Promise<boolean> => {
      const currentState = stateRef.current;
      if (!currentState) return false;
      const trimmed = newPin.trim();
      if (trimmed.length < 6) return false;

      // Hydrate any encrypted blobs with old key first, then re-encrypt with new key
      const oldKey = keyRef.current;
      const hydrated = await hydrateArchiveBlobs(currentState, oldKey);

      const salt = crypto.getRandomValues(new Uint8Array(16));
      const saltB64 = bytesToB64(salt);
      const verifier = await deriveAuthVerifier(trimmed, salt);
      await writePrimaryVaultRecord(STORAGE_KEYS.SALT, saltB64);
      await writePrimaryVaultRecord(STORAGE_KEYS.VERIFIER, verifier);
      await deletePrimaryVaultRecord(STORAGE_KEYS.PIN_HASH);
      await clearBiometricEnrollment();

      const newKey = await deriveAesKey(trimmed, salt);
      // Re-encrypt IDB/OPFS blobs under newKey
      await Promise.all(
        hydrated.archive.map(async (doc) => {
          if (doc.fileData) {
            const blobId = doc.blobId || `blob_${doc.id}`;
            await saveAttachmentBlob(blobId, doc.fileData, newKey);
          }
        })
      );

      keyRef.current = newKey;
      setActiveKey(newKey);
      const nextWithBioReset: MortakizState = {
        ...hydrated,
        meta: { ...hydrated.meta, biometricEnabled: false },
      };
      stateRef.current = nextWithBioReset;
      setStateInternal(nextWithBioReset);
      await persistState(nextWithBioReset, newKey);
      await saveLocalBackupItem(nextWithBioReset, 'نسخة أمان بعد تحديث كلمة المرور وإعادة التشفير', newKey);
      await refreshHealth();
      showToast('تم تحديث كلمة المرور وإعادة تشفير الخزنة والمرفقات (أعد ربط البصمة إذا رغبت)');
      return true;
    },
    [persistState, refreshHealth, showToast]
  );

  // Kept for API completeness, gated securely in UI behind password confirmation
  const disableEncryptionLock = useCallback(async () => {
    const currentState = stateRef.current;
    if (!currentState) return;
    const hydrated = await hydrateArchiveBlobs(currentState, keyRef.current);
    await deletePrimaryVaultRecord(STORAGE_KEYS.PIN_HASH);
    await deletePrimaryVaultRecord(STORAGE_KEYS.VERIFIER);
    await deletePrimaryVaultRecord(STORAGE_KEYS.SALT);
    await deletePrimaryVaultRecord(STORAGE_KEYS.VAULT);
    await clearBiometricEnrollment();
    keyRef.current = null;
    setActiveKey(null);
    const nextDisabled: MortakizState = {
      ...hydrated,
      meta: { ...hydrated.meta, biometricEnabled: false },
    };
    stateRef.current = nextDisabled;
    setStateInternal(nextDisabled);
    await persistState(nextDisabled, null);
    await refreshBiometricStatus();
    setHealth((h) => ({ ...h, encryptedVaultActive: false }));
    showToast('تم تعطيل القفل المحلي مع بقاء البيانات محفوظة');
  }, [persistState, refreshBiometricStatus, showToast]);

  const recoverFromCorruption = useCallback(
    async (restoredState: MortakizState) => {
      const migrated = migrateStateSafely(restoredState);
      setHealth((h) => ({
        ...h,
        ok: true,
        autoSaveHalted: false,
        corruptionDetected: false,
        corruptedKeys: [],
        lastError: null,
      }));
      stateRef.current = migrated;
      setStateInternal(migrated);
      const [verifierVal, pinVal, saltVal] = await Promise.all([
        readPrimaryVaultRecord(STORAGE_KEYS.VERIFIER),
        readPrimaryVaultRecord(STORAGE_KEYS.PIN_HASH),
        readPrimaryVaultRecord(STORAGE_KEYS.SALT),
      ]);
      const hasPass = Boolean((verifierVal || pinVal) && saltVal);
      if (hasPass) {
        if (keyRef.current) {
          setMode('ready');
          await persistState(migrated, keyRef.current);
        } else {
          writeWithVerification(STORAGE_KEYS.MORTAKIZ_PLAIN, JSON.stringify(migrated));
          await writePrimaryVaultRecord(STORAGE_KEYS.MORTAKIZ_PLAIN, JSON.stringify(migrated));
          setMode('setup');
        }
      } else {
        setMode('setup');
      }
      showToast('تم إصلاح التخزين واستعادة البيانات بأمان');
    },
    [persistState, showToast]
  );

  const exportFullBackupPayload = useCallback(async () => {
    if (!stateRef.current) return null;
    return createFullBackupSnapshot(stateRef.current, keyRef.current);
  }, []);

  const createEncryptedLocalBackup = useCallback(
    async (reason: string) => {
      if (!stateRef.current) return { ok: false, error: 'النظام مقفل' };
      const res = await saveLocalBackupItem(stateRef.current, reason, keyRef.current);
      await refreshHealth();
      return res;
    },
    [refreshHealth]
  );

  return {
    state,
    mode,
    bootChecking,
    health,
    activeKey,
    toastMsg,
    saveStatus,
    pendingWritesCount,
    biometricStatus,
    showToast,
    commitState,
    addRecord,
    updateRecord,
    archiveRecord,
    deleteRecord,
    moveOrgItemToTrash,
    moveCustomFieldToTrash,
    moveCustomSectionRecordToTrash,
    restoreFromTrash,
    permanentlyDeleteFromTrash,
    emptyTrash,
    addDailyActivityWithAutoRoute,
    addSafetyIncident,
    updateReportMemory,
    saveStructuredReport,
    updateStructuredReport,
    setupInitialPassword,
    verifyStoredPassword,
    unlockVault,
    unlockWithBiometric,
    enrollBiometric,
    disableBiometric,
    lockVault,
    changeOwnerPin,
    disableEncryptionLock,
    recoverFromCorruption,
    exportFullBackupPayload,
    createEncryptedLocalBackup,
    markBackupExported,
    markZipBackupExported,
    dismissBackupReminder,
    requestPersistentStorageNow,
    checkDatabaseIntegrityNow,
    refreshHealth,
  };
}
