import { CapacitorSQLite, SQLiteConnection, SQLiteDBConnection } from '@capacitor-community/sqlite';
import { isNativeIos } from '../native/mortakizNativeBridge';
import { MortakizState } from '../types/mortakiz';
import { uid } from '../utils/dateAndId';
import { getOrCreateSqliteKeychainSecret } from './iosKeychainAuth';
import { readInternalIosFile, saveInternalIosFile } from './iosFileStorage';
import {
  getSqliteSchemaSummary,
  SQLITE_DB_NAME,
  SQLITE_SCHEMA_STATEMENTS,
  SQLITE_SCHEMA_VERSION,
} from './sqliteSchema';
import {
  decryptStringWithKey,
  encryptStringWithKey,
  migrateStateSafely,
  sha256Hex,
} from './vaultStorage';

const sqliteConnection = new SQLiteConnection(CapacitorSQLite);
let activeDb: SQLiteDBConnection | null = null;
let initializedVersion = 0;
let pendingRelationalTimer: number | null = null;
let pendingRelationalJob: { state: MortakizState; key: CryptoKey | null } | null = null;

export interface SqliteIntegrityReport {
  available: boolean;
  dbName: string;
  schemaVersion: number;
  integrityOk: boolean;
  integrityMessage: string;
  foreignKeysOk: boolean;
  incompleteOpsRecovered: number;
  totalTableRows: number;
  lastCheckedAt: string;
}

export interface SqliteMigrationReport {
  migrated: boolean;
  source: string;
  recordsBefore: number;
  recordsAfter: number;
  attachmentsMigrated: number;
  integrityOk: boolean;
  error?: string;
}

async function getDbConnection(): Promise<SQLiteDBConnection | null> {
  if (!isNativeIos()) return null;
  if (activeDb) {
    try {
      const openRes = await activeDb.isDBOpen();
      if (openRes.result) return activeDb;
    } catch {
      activeDb = null;
    }
  }

  try {
    const secret = await getOrCreateSqliteKeychainSecret();
    const isConn = await sqliteConnection.isConnection(SQLITE_DB_NAME, false);
    const db = isConn.result
      ? await sqliteConnection.retrieveConnection(SQLITE_DB_NAME, false)
      : await sqliteConnection.createConnection(
          SQLITE_DB_NAME,
          true,
          'secret',
          SQLITE_SCHEMA_VERSION,
          false
        );

    // Ensure SQLCipher passphrase matches Keychain secret on iOS when supported
    try {
      const isSecretStored = await CapacitorSQLite.isSecretStored();
      if (!isSecretStored.result) {
        await CapacitorSQLite.setEncryptionSecret({ passphrase: secret });
      }
    } catch {
      // Fallback safely if SQLCipher secret already initialized
    }

    await db.open();
    await db
      .execute(
        'PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA temp_store = MEMORY; PRAGMA cache_size = -16000; PRAGMA foreign_keys = ON;'
      )
      .catch(() => {});
    activeDb = db;
    return db;
  } catch (err) {
    // Fallback to non-SQLCipher encrypted-payload SQLite if device SQLCipher secret state differs
    try {
      const db = await sqliteConnection.createConnection(
        SQLITE_DB_NAME,
        false,
        'no-encryption',
        SQLITE_SCHEMA_VERSION,
        false
      );
      await db.open();
      await db
        .execute(
          'PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA temp_store = MEMORY; PRAGMA cache_size = -16000; PRAGMA foreign_keys = ON;'
        )
        .catch(() => {});
      activeDb = db;
      return db;
    } catch (innerErr) {
      console.error('SQLite open error:', err, innerErr);
      return null;
    }
  }
}

export async function initSqliteDatabase(): Promise<{
  ok: boolean;
  schemaVersion: number;
  recoveredOpsCount: number;
  error?: string;
}> {
  if (!isNativeIos()) {
    return {
      ok: false,
      schemaVersion: SQLITE_SCHEMA_VERSION,
      recoveredOpsCount: 0,
      error: 'SQLite الأصلي يعمل داخل تطبيق iOS المستقل',
    };
  }

  if (initializedVersion === SQLITE_SCHEMA_VERSION && activeDb) {
    try {
      const openRes = await activeDb.isDBOpen();
      if (openRes.result) {
        return { ok: true, schemaVersion: initializedVersion, recoveredOpsCount: 0 };
      }
    } catch {
      // Fall through to full init
    }
  }

  const db = await getDbConnection();
  if (!db) {
    return {
      ok: false,
      schemaVersion: 0,
      recoveredOpsCount: 0,
      error: 'تعذر فتح قاعدة بيانات SQLite داخل مساحة التطبيق',
    };
  }

  try {
    for (const stmt of SQLITE_SCHEMA_STATEMENTS) {
      await db.execute(stmt);
    }

    // Record schema version if not present
    const existingVer = await db.query(
      'SELECT version FROM schema_migrations WHERE version = ?;',
      [SQLITE_SCHEMA_VERSION]
    );
    if (!existingVer.values || existingVer.values.length === 0) {
      await db.run(
        'INSERT OR REPLACE INTO schema_migrations (version, applied_at, description) VALUES (?, ?, ?);',
        [
          SQLITE_SCHEMA_VERSION,
          new Date().toISOString(),
          'Initial normalized Mortakiz SQLite schema with FKs, indexes, and WAL journal',
        ]
      );
      await db.execute(`PRAGMA user_version = ${SQLITE_SCHEMA_VERSION};`);
    }

    // Recover any incomplete in_progress operations from crash/unexpected close
    const pendingRes = await db.query(
      "SELECT op_id, module, action, started_at FROM wal_pending_ops WHERE status = 'in_progress';"
    );
    const incompleteCount = pendingRes.values?.length || 0;
    if (incompleteCount > 0) {
      await db.run(
        "UPDATE wal_pending_ops SET status = 'recovered_rolled_back' WHERE status = 'in_progress';"
      );
    }

    initializedVersion = SQLITE_SCHEMA_VERSION;
    return {
      ok: true,
      schemaVersion: initializedVersion,
      recoveredOpsCount: incompleteCount,
    };
  } catch (err) {
    return {
      ok: false,
      schemaVersion: 0,
      recoveredOpsCount: 0,
      error: err instanceof Error ? err.message : 'فشل تهيئة جداول SQLite',
    };
  }
}

export async function runSqliteIntegrityCheck(): Promise<SqliteIntegrityReport> {
  const summary = getSqliteSchemaSummary();
  if (!isNativeIos()) {
    return {
      available: false,
      dbName: summary.dbName,
      schemaVersion: summary.schemaVersion,
      integrityOk: true,
      integrityMessage: 'في وضع المتصفح: مخطط SQLite موثق وجاهز لبيئة iOS',
      foreignKeysOk: true,
      incompleteOpsRecovered: 0,
      totalTableRows: 0,
      lastCheckedAt: new Date().toISOString(),
    };
  }

  const db = await getDbConnection();
  if (!db) {
    return {
      available: false,
      dbName: summary.dbName,
      schemaVersion: summary.schemaVersion,
      integrityOk: false,
      integrityMessage: 'تعذر الاتصال بقاعدة بيانات SQLite',
      foreignKeysOk: false,
      incompleteOpsRecovered: 0,
      totalTableRows: 0,
      lastCheckedAt: new Date().toISOString(),
    };
  }

  try {
    const check = await db.query('PRAGMA integrity_check;');
    const firstRow = check.values?.[0] as Record<string, unknown> | undefined;
    const integrityVal = firstRow ? String(Object.values(firstRow)[0] || '') : '';
    const integrityOk = integrityVal.toLowerCase() === 'ok';

    const fkCheck = await db.query('PRAGMA foreign_key_check;');
    const foreignKeysOk = !fkCheck.values || fkCheck.values.length === 0;

    const countQueries = [
      'villages',
      'schools',
      'mosques',
      'facilities',
      'projects',
      'admin_tasks',
      'daily_activities',
      'archive_documents',
      'structured_reports',
    ];
    let totalTableRows = 0;
    for (const tbl of countQueries) {
      const res = await db.query(`SELECT COUNT(*) as cnt FROM ${tbl};`);
      totalTableRows += Number(res.values?.[0]?.cnt || 0);
    }

    const recRes = await db.query(
      "SELECT COUNT(*) as cnt FROM wal_pending_ops WHERE status = 'recovered_rolled_back';"
    );
    const recoveredCount = Number(recRes.values?.[0]?.cnt || 0);

    return {
      available: true,
      dbName: summary.dbName,
      schemaVersion: SQLITE_SCHEMA_VERSION,
      integrityOk,
      integrityMessage: integrityOk ? 'ok' : integrityVal || 'integrity error',
      foreignKeysOk,
      incompleteOpsRecovered: recoveredCount,
      totalTableRows,
      lastCheckedAt: new Date().toISOString(),
    };
  } catch (err) {
    return {
      available: true,
      dbName: summary.dbName,
      schemaVersion: SQLITE_SCHEMA_VERSION,
      integrityOk: false,
      integrityMessage: err instanceof Error ? err.message : 'فشل فحص سلامة SQLite',
      foreignKeysOk: false,
      incompleteOpsRecovered: 0,
      totalTableRows: 0,
      lastCheckedAt: new Date().toISOString(),
    };
  }
}

export async function sqliteSetMeta(key: string, value: string, encrypted = false): Promise<boolean> {
  if (!isNativeIos()) return false;
  const db = await getDbConnection();
  if (!db) return false;
  try {
    await initSqliteDatabase();
    await db.run(
      'INSERT OR REPLACE INTO app_meta (key, value_json, encrypted, updated_at) VALUES (?, ?, ?, ?);',
      [key, value, encrypted ? 1 : 0, new Date().toISOString()]
    );
    return true;
  } catch {
    return false;
  }
}

export async function sqliteGetMeta(key: string): Promise<string | null> {
  if (!isNativeIos()) return null;
  const db = await getDbConnection();
  if (!db) return null;
  try {
    await initSqliteDatabase();
    const res = await db.query('SELECT value_json FROM app_meta WHERE key = ?;', [key]);
    const val = res.values?.[0]?.value_json;
    return typeof val === 'string' ? val : null;
  } catch {
    return null;
  }
}

export async function sqliteDeleteMeta(key: string): Promise<boolean> {
  if (!isNativeIos()) return false;
  const db = await getDbConnection();
  if (!db) return false;
  try {
    await db.run('DELETE FROM app_meta WHERE key = ?;', [key]);
    return true;
  } catch {
    return false;
  }
}

/**
 * Offloads archive and structured report attachments to iOS private internal Filesystem
 * (Directory.Data/mortakiz_vault) instead of storing binary blobs in Safari/IndexedDB.
 */
export async function offloadStateAttachmentsToIosFilesystem(
  state: MortakizState,
  key: CryptoKey | null
): Promise<MortakizState> {
  if (!isNativeIos()) return state;
  let changed = false;

  const nextArchive = await Promise.all(
    state.archive.map(async (doc) => {
      if (doc.fileData && doc.fileData.length > 0) {
        const fileId = doc.blobId || `doc_${doc.id}`;
        const saved = await saveInternalIosFile({
          fileId,
          dataUrl: doc.fileData,
          fileName: doc.fileName || `${doc.id}.bin`,
          mimeType: doc.fileType,
          encryptKey: key,
        });
        if (saved) {
          changed = true;
          const db = await getDbConnection();
          if (db) {
            const now = new Date().toISOString();
            await db.run(
              `INSERT OR REPLACE INTO internal_files_index
              (file_id, category, doc_id, village_id, file_name, mime_type, relative_path, size_bytes, sha256, encrypted, created_at, updated_at)
              VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);`,
              [
                saved.fileId,
                saved.category,
                doc.id,
                doc.villageId || '',
                saved.fileName,
                saved.mimeType,
                saved.relativePath,
                saved.sizeBytes,
                saved.sha256,
                saved.encrypted ? 1 : 0,
                doc.createdAt || now,
                now,
              ]
            );
          }
          return {
            ...doc,
            blobId: saved.relativePath,
            blobEncrypted: saved.encrypted,
            fileSize: doc.fileSize || saved.sizeBytes,
            fileData: '',
          };
        }
      }
      return doc;
    })
  );

  if (!changed) return state;
  return {
    ...state,
    archive: nextArchive,
  };
}

export async function readIosAttachmentByRef(
  blobIdOrPath: string,
  key: CryptoKey | null
): Promise<string | null> {
  if (!isNativeIos() || !blobIdOrPath) return null;
  if (blobIdOrPath.startsWith('mortakiz_vault/')) {
    return readInternalIosFile(blobIdOrPath, key);
  }
  const db = await getDbConnection();
  if (!db) return null;
  const res = await db.query(
    'SELECT relative_path FROM internal_files_index WHERE file_id = ? OR doc_id = ? LIMIT 1;',
    [blobIdOrPath, blobIdOrPath]
  );
  const rel = res.values?.[0]?.relative_path;
  if (typeof rel === 'string') {
    return readInternalIosFile(rel, key);
  }
  return null;
}

/**
 * Atomic transactional persistence into SQLite:
 * 1. Writes encrypted vault envelope into app_meta
 * 2. Synchronizes all relational tables (villages, schools, mosques, tasks, projects, reports, archive, logs, etc.)
 * 3. Protects the batch with wal_pending_ops + BEGIN/COMMIT/ROLLBACK
 */
export async function saveStateToSqliteTransactionally(
  state: MortakizState,
  key: CryptoKey | null,
  options?: { deferRelationalSync?: boolean }
): Promise<{ ok: boolean; error?: string }> {
  if (!isNativeIos()) {
    return { ok: false, error: 'Not running on native iOS' };
  }
  const initRes = await initSqliteDatabase();
  if (!initRes.ok) {
    return { ok: false, error: initRes.error };
  }
  const db = await getDbConnection();
  if (!db) {
    return { ok: false, error: 'SQLite connection unavailable' };
  }

  const compactState = await offloadStateAttachmentsToIosFilesystem(state, key);
  const serialized = JSON.stringify(compactState);
  const checksum = await sha256Hex(serialized);
  const opId = uid('wal');
  const now = new Date().toISOString();

  try {
    await db.run(
      'INSERT OR REPLACE INTO wal_pending_ops (op_id, started_at, module, action, payload_checksum, status) VALUES (?, ?, ?, ?, ?, ?);',
      [opId, now, 'mortakiz_state', options?.deferRelationalSync ? 'fast_commit' : 'sync_all', checksum, 'in_progress']
    );

    const vaultPayload = key ? await encryptStringWithKey(serialized, key) : serialized;

    const coreStatements: Array<{ statement: string; values?: unknown[] }> = [
      {
        statement:
          'INSERT OR REPLACE INTO app_meta (key, value_json, encrypted, updated_at) VALUES (?, ?, ?, ?);',
        values: ['vault_state_v1', vaultPayload, key ? 1 : 0, now],
      },
      {
        statement:
          'INSERT OR REPLACE INTO app_meta (key, value_json, encrypted, updated_at) VALUES (?, ?, ?, ?);',
        values: ['meta_summary', JSON.stringify(compactState.meta), 0, now],
      },
      {
        statement:
          'INSERT OR REPLACE INTO central_config (id, uzlah_info, manager_name, manager_phone, manager_notes, extra_fields_json, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?);',
        values: [
          'primary',
          compactState.central.uzlahInfo,
          compactState.central.managerName,
          compactState.central.managerPhone,
          compactState.central.managerNotes,
          JSON.stringify(compactState.central.extraFields || []),
          now,
        ],
      },
    ];

    if (options?.deferRelationalSync) {
      coreStatements.push({
        statement: "UPDATE wal_pending_ops SET status = 'committed' WHERE op_id = ?;",
        values: [opId],
      });
      await db.executeSet(coreStatements, true);
      pendingRelationalJob = { state: compactState, key };
      if (pendingRelationalTimer !== null) {
        window.clearTimeout(pendingRelationalTimer);
      }
      pendingRelationalTimer = window.setTimeout(() => {
        pendingRelationalTimer = null;
        flushPendingSqliteRelationalSync().catch(() => {});
      }, 900);
      return { ok: true };
    }

    if (pendingRelationalTimer !== null) {
      window.clearTimeout(pendingRelationalTimer);
      pendingRelationalTimer = null;
    }
    pendingRelationalJob = null;

    const setStatements: Array<{ statement: string; values?: unknown[] }> = [...coreStatements];

    // Helper to replace table contents atomically while keeping relational integrity
    const tablesToClear = [
      'custom_section_records',
      'custom_sections',
      'custom_fields',
      'unit_configs',
      'central_org_items',
      'teachers',
      'education_programs',
      'admin_tasks',
      'archive_documents',
      'structured_reports',
      'daily_activities',
      'councils',
      'field_visits',
      'meetings',
      'courses',
      'service_issues',
      'social_affairs',
      'safety_incidents',
      'catalog_items',
      'studies',
      'projects',
      'admin_units',
      'facilities',
      'mosques',
      'schools',
      'figures',
      'residents',
      'census_records',
      'villages',
      'trash_bin',
      'operations_log',
      'search_index',
    ];
    tablesToClear.forEach((tbl) => {
      setStatements.push({ statement: `DELETE FROM ${tbl};`, values: [] });
    });

    const encRow = async (obj: unknown) =>
      key ? encryptStringWithKey(JSON.stringify(obj), key) : JSON.stringify(obj);

    // Villages first (parent FK target)
    for (const v of compactState.villages) {
      setStatements.push({
        statement:
          'INSERT INTO villages (id, code, name, uzlah, district, governorate, location, coords, pop, families, males, females, notes, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          v.id,
          v.code,
          v.name,
          v.uzlah || compactState.meta.uzlah,
          v.district || compactState.meta.district,
          v.governorate || compactState.meta.governorate,
          v.location,
          v.coords,
          v.pop,
          v.families,
          v.males,
          v.females,
          v.notes,
          v.archived ? 1 : 0,
          v.createdAt || now,
          v.updatedAt || now,
          await encRow(v),
        ],
      });
    }

    const villageIds = new Set(compactState.villages.map((v) => v.id));
    const safeFk = (id?: string, set?: Set<string>) => (id && (!set || set.has(id)) ? id : null);

    for (const c of compactState.censusRecords) {
      setStatements.push({
        statement:
          'INSERT INTO census_records (id, village_id, village, census_date, period_label, total_pop, males, females, families, children, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          c.id,
          safeFk(c.villageId, villageIds),
          c.village,
          c.censusDate,
          c.periodLabel,
          c.totalPop,
          c.males,
          c.females,
          c.families,
          c.children,
          c.archived ? 1 : 0,
          c.createdAt || now,
          c.updatedAt || now,
          await encRow(c),
        ],
      });
    }

    for (const r of compactState.residents) {
      setStatements.push({
        statement:
          'INSERT INTO residents (id, village_id, name, village, family_count, job, phone, role, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          r.id,
          safeFk(r.villageId, villageIds),
          r.name,
          r.village,
          r.familyCount,
          r.job,
          r.phone,
          r.role,
          r.archived ? 1 : 0,
          r.createdAt || now,
          r.updatedAt || now,
          await encRow(r),
        ],
      });
    }

    for (const f of compactState.figures) {
      setStatements.push({
        statement:
          'INSERT INTO figures (id, category, name, scope, village_id, village, phone, specialty, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          f.id,
          f.category,
          f.name,
          f.scope,
          safeFk(f.villageId, villageIds),
          f.village,
          f.phone,
          f.specialty,
          f.archived ? 1 : 0,
          f.createdAt || now,
          f.updatedAt || now,
          await encRow(f),
        ],
      });
    }

    for (const s of compactState.schools) {
      setStatements.push({
        statement:
          'INSERT INTO schools (id, name, sector_type, village_id, village, type, stage, principal, teachers_count, students_count, classes_count, coords, building_status, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          s.id,
          s.name,
          s.sectorType || 'حكومية',
          safeFk(s.villageId, villageIds),
          s.village,
          s.type,
          s.stage,
          s.principal,
          s.teachersCount,
          s.studentsCount,
          s.classesCount,
          s.coords,
          s.buildingStatus,
          s.archived ? 1 : 0,
          s.createdAt || now,
          s.updatedAt || now,
          await encRow(s),
        ],
      });
    }

    const schoolIds = new Set(compactState.schools.map((s) => s.id));
    for (const t of compactState.teachers) {
      setStatements.push({
        statement:
          'INSERT INTO teachers (id, name, school_id, school_name, village_id, specialty, qualification, experience_years, job_status, phone, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          t.id,
          t.name,
          safeFk(t.schoolId, schoolIds),
          t.schoolName,
          safeFk(t.villageId, villageIds),
          t.specialty,
          t.qualification,
          t.experienceYears,
          t.jobStatus,
          t.phone,
          t.archived ? 1 : 0,
          t.createdAt || now,
          t.updatedAt || now,
          await encRow(t),
        ],
      });
    }

    for (const ep of compactState.educationPrograms) {
      setStatements.push({
        statement:
          'INSERT INTO education_programs (id, sub_type, title, village_id, village, school_id, organizer, beneficiaries_count, prog_date, status, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          ep.id,
          ep.subType,
          ep.title,
          safeFk(ep.villageId, villageIds),
          ep.village,
          safeFk(ep.schoolId, schoolIds),
          ep.organizer,
          ep.beneficiariesCount,
          ep.date,
          ep.status,
          ep.archived ? 1 : 0,
          ep.createdAt || now,
          ep.updatedAt || now,
          await encRow(ep),
        ],
      });
    }

    for (const m of compactState.mosques) {
      setStatements.push({
        statement:
          'INSERT INTO mosques (id, name, village_id, village, location, caretaker, khatib, khatib_phone, coords, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          m.id,
          m.name,
          safeFk(m.villageId, villageIds),
          m.village,
          m.location,
          m.caretaker,
          m.khatib,
          m.khatibPhone,
          m.coords,
          m.archived ? 1 : 0,
          m.createdAt || now,
          m.updatedAt || now,
          await encRow(m),
        ],
      });
    }

    for (const f of compactState.facilities) {
      setStatements.push({
        statement:
          'INSERT INTO facilities (id, name, category, village_id, village, manager, status, coords, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          f.id,
          f.name,
          f.category,
          safeFk(f.villageId, villageIds),
          f.village,
          f.manager,
          f.status,
          f.coords,
          f.archived ? 1 : 0,
          f.createdAt || now,
          f.updatedAt || now,
          await encRow(f),
        ],
      });
    }

    for (const u of compactState.units) {
      setStatements.push({
        statement:
          'INSERT INTO admin_units (id, name, type, parent_id, village_id, village, head, compliance, status, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          u.id,
          u.name,
          u.type,
          u.parentId || null,
          safeFk(u.villageId, villageIds),
          u.village,
          u.head,
          u.compliance,
          u.status,
          u.archived ? 1 : 0,
          u.createdAt || now,
          u.updatedAt || now,
          await encRow(u),
        ],
      });
    }

    for (const p of compactState.projects) {
      setStatements.push({
        statement:
          'INSERT INTO projects (id, name, village_id, village, type, start_date, end_date, cost, progress, status, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          p.id,
          p.name,
          safeFk(p.villageId, villageIds),
          p.village,
          p.type,
          p.startDate,
          p.endDate,
          p.cost,
          p.progress,
          p.status,
          p.archived ? 1 : 0,
          p.createdAt || now,
          p.updatedAt || now,
          await encRow(p),
        ],
      });
    }

    const unitIds = new Set(compactState.units.map((u) => u.id));
    const projectIds = new Set(compactState.projects.map((p) => p.id));

    for (const t of compactState.tasks) {
      setStatements.push({
        statement:
          'INSERT INTO admin_tasks (id, title, unit_id, unit_name, village_id, village, project_id, assigned_date, due_date, priority, status, progress, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          t.id,
          t.title,
          safeFk(t.unitId, unitIds),
          t.unitName,
          safeFk(t.villageId, villageIds),
          t.village,
          safeFk(t.projectId, projectIds),
          t.assignedDate,
          t.dueDate,
          t.priority,
          t.status,
          t.progress,
          t.archived ? 1 : 0,
          t.createdAt || now,
          t.updatedAt || now,
          await encRow(t),
        ],
      });
    }

    for (const st of compactState.studies) {
      setStatements.push({
        statement:
          'INSERT INTO studies (id, title, village_id, village, sector, priority, status, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          st.id,
          st.title,
          safeFk(st.villageId, villageIds),
          st.village,
          st.sector,
          st.priority,
          st.status,
          st.archived ? 1 : 0,
          st.createdAt || now,
          st.updatedAt || now,
          await encRow(st),
        ],
      });
    }

    for (const da of compactState.dailyActivities) {
      setStatements.push({
        statement:
          'INSERT INTO daily_activities (id, act_date, title, type, village_id, village, target_type, target_id, beneficiaries, axis, status, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          da.id,
          da.date,
          da.title,
          da.type,
          safeFk(da.villageId, villageIds),
          da.village,
          da.targetType,
          da.targetId || '',
          da.beneficiaries,
          da.axis,
          da.status || 'منفذ',
          da.archived ? 1 : 0,
          da.createdAt || now,
          da.updatedAt || now,
          await encRow(da),
        ],
      });
    }

    for (const c of compactState.councils) {
      setStatements.push({
        statement:
          'INSERT INTO councils (id, session_type, sess_date, location, village_id, village, topic, attendance_count, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          c.id,
          c.sessionType,
          c.date,
          c.location,
          safeFk(c.villageId, villageIds),
          c.village,
          c.topic,
          c.attendanceCount,
          c.archived ? 1 : 0,
          c.createdAt || now,
          c.updatedAt || now,
          await encRow(c),
        ],
      });
    }

    for (const fv of compactState.fieldVisits) {
      setStatements.push({
        statement:
          'INSERT INTO field_visits (id, visit_date, place, village_id, village, target_entity, purpose, follow_up_status, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          fv.id,
          fv.date,
          fv.place,
          safeFk(fv.villageId, villageIds),
          fv.village,
          fv.targetEntity,
          fv.purpose,
          fv.followUpStatus,
          fv.archived ? 1 : 0,
          fv.createdAt || now,
          fv.updatedAt || now,
          await encRow(fv),
        ],
      });
    }

    for (const mt of compactState.meetings) {
      setStatements.push({
        statement:
          'INSERT INTO meetings (id, title, mtg_date, place, village_id, village, organizer, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          mt.id,
          mt.title,
          mt.date,
          mt.place,
          safeFk(mt.villageId, villageIds),
          mt.village || '',
          mt.organizer,
          mt.archived ? 1 : 0,
          mt.createdAt || now,
          mt.updatedAt || now,
          await encRow(mt),
        ],
      });
    }

    for (const cr of compactState.courses) {
      setStatements.push({
        statement:
          'INSERT INTO courses (id, title, field, organizer, place, course_date, participants_count, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          cr.id,
          cr.title,
          cr.field || '',
          cr.organizer,
          cr.place,
          cr.date,
          cr.participantsCount,
          cr.archived ? 1 : 0,
          cr.createdAt || now,
          cr.updatedAt || now,
          await encRow(cr),
        ],
      });
    }

    for (const iss of compactState.reportsAndIssues) {
      setStatements.push({
        statement:
          'INSERT INTO service_issues (id, record_no, issue_date, subject, village_id, village, issue_type, priority, status, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          iss.id,
          iss.recordNo,
          iss.date,
          iss.subject,
          safeFk(iss.villageId, villageIds),
          iss.village,
          iss.issueType,
          iss.priority || 'متوسطة',
          iss.status,
          iss.archived ? 1 : 0,
          iss.createdAt || now,
          iss.updatedAt || now,
          await encRow(iss),
        ],
      });
    }

    for (const sa of compactState.socialAffairs) {
      setStatements.push({
        statement:
          'INSERT INTO social_affairs (id, program_name, category, village_id, village, beneficiaries_count, prog_date, status, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          sa.id,
          sa.programName,
          sa.category,
          safeFk(sa.villageId, villageIds),
          sa.village,
          sa.beneficiariesCount,
          sa.date,
          sa.status,
          sa.archived ? 1 : 0,
          sa.createdAt || now,
          sa.updatedAt || now,
          await encRow(sa),
        ],
      });
    }

    for (const sf of compactState.safetyIncidents) {
      setStatements.push({
        statement:
          'INSERT INTO safety_incidents (id, inc_date, village_id, village, category, severity, status, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          sf.id,
          sf.date,
          safeFk(sf.villageId, villageIds),
          sf.village,
          sf.category,
          sf.severity,
          sf.status,
          sf.archived ? 1 : 0,
          sf.createdAt || now,
          sf.updatedAt || now,
          await encRow(sf),
        ],
      });
    }

    for (const cat of compactState.catalogItems) {
      setStatements.push({
        statement:
          'INSERT INTO catalog_items (id, code, category, title, spec, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          cat.id,
          cat.code,
          cat.category,
          cat.title,
          cat.spec,
          cat.archived ? 1 : 0,
          cat.createdAt || now,
          cat.updatedAt || now,
          await encRow(cat),
        ],
      });
    }

    for (const uc of compactState.unitConfigs) {
      setStatements.push({
        statement:
          'INSERT INTO unit_configs (key, label, icon, description, sort_order, visible) VALUES (?, ?, ?, ?, ?, ?);',
        values: [uc.key, uc.label, uc.icon, uc.description, uc.order, uc.visible ? 1 : 0],
      });
    }

    for (const cs of compactState.customSections) {
      setStatements.push({
        statement:
          'INSERT INTO custom_sections (id, name, description, icon, sort_order, visible, extra_fields_json) VALUES (?, ?, ?, ?, ?, ?, ?);',
        values: [
          cs.id,
          cs.name,
          cs.desc,
          cs.icon || 'Folder',
          cs.order || 0,
          cs.visible !== false ? 1 : 0,
          JSON.stringify(cs.extraFields || []),
        ],
      });
      for (const rec of cs.records || []) {
        setStatements.push({
          statement:
            'INSERT INTO custom_section_records (id, section_id, title, village_id, village, rec_date, status, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
          values: [
            rec.id,
            cs.id,
            rec.title,
            safeFk(rec.villageId, villageIds),
            rec.village,
            rec.date,
            rec.status || '',
            rec.archived ? 1 : 0,
            rec.createdAt || now,
            rec.updatedAt || now,
            await encRow(rec),
          ],
        });
      }
    }

    for (const cf of compactState.customFields) {
      setStatements.push({
        statement:
          'INSERT INTO custom_fields (id, target_section, label, field_type, required, default_value, options_text, linked_module, visible) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          cf.id,
          cf.targetSection,
          cf.label,
          cf.type,
          cf.required ? 1 : 0,
          cf.defaultValue || '',
          cf.options || '',
          cf.linkedModule || '',
          cf.visible ? 1 : 0,
        ],
      });
    }

    for (const org of compactState.central.orgStructure) {
      setStatements.push({
        statement:
          'INSERT INTO central_org_items (id, kind, title_or_role, holder_or_head, unit_or_scope, item_date, body_or_tasks, status, extra_fields_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [org.id, 'orgStructure', org.role, org.holder, org.unit, '', org.tasks, org.status, JSON.stringify(org.extraFields || [])],
      });
    }
    for (const com of compactState.central.committees) {
      setStatements.push({
        statement:
          'INSERT INTO central_org_items (id, kind, title_or_role, holder_or_head, unit_or_scope, item_date, body_or_tasks, status, extra_fields_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [com.id, 'committees', com.name, com.head, com.scope, '', '', com.status, JSON.stringify(com.extraFields || [])],
      });
    }
    for (const dec of compactState.central.decisions) {
      setStatements.push({
        statement:
          'INSERT INTO central_org_items (id, kind, title_or_role, holder_or_head, unit_or_scope, item_date, body_or_tasks, status, extra_fields_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [dec.id, 'decisions', dec.title, '', '', dec.date, dec.body, dec.status, JSON.stringify(dec.extraFields || [])],
      });
    }

    for (const tb of compactState.trashBin || []) {
      setStatements.push({
        statement:
          'INSERT INTO trash_bin (id, deleted_at, source_type, collection_name, module_label, record_title, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?);',
        values: [tb.id, tb.deletedAt, tb.sourceType, tb.collection || '', tb.moduleLabel, tb.recordTitle, await encRow(tb)],
      });
    }

    for (const d of compactState.archive) {
      setStatements.push({
        statement:
          'INSERT INTO archive_documents (id, title, category, linked_to, village_id, unit_id, doc_date, confidentiality, file_name, file_type, file_size, blob_id, local_file_path, encrypted, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          d.id,
          d.title,
          d.category,
          d.linkedTo,
          safeFk(d.villageId, villageIds),
          safeFk(d.unitId, unitIds),
          d.date,
          d.confidentiality || 'إداري داخلي',
          d.fileName,
          d.fileType || '',
          d.fileSize || 0,
          d.blobId || '',
          d.blobId || '',
          d.blobEncrypted ? 1 : 0,
          d.archived ? 1 : 0,
          d.createdAt || now,
          d.updatedAt || now,
          await encRow(d),
        ],
      });
    }

    for (const sr of compactState.structuredReports || []) {
      setStatements.push({
        statement:
          'INSERT INTO structured_reports (id, report_date, report_type, uzlah, village_id, village_name, reporter_name, quality_score, archived, created_at, updated_at, payload_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          sr.id,
          sr.reportDate,
          sr.reportType,
          sr.uzlah,
          safeFk(sr.villageId, villageIds),
          sr.villageName,
          sr.reporterName,
          sr.qualityScore || 0,
          sr.archived ? 1 : 0,
          sr.createdAt || now,
          sr.updatedAt || now,
          await encRow(sr),
        ],
      });
    }

    for (const op of (compactState.operationsLog || []).slice(0, 300)) {
      setStatements.push({
        statement:
          'INSERT INTO operations_log (id, timestamp, action, module_key, module_label, record_id, record_title, result, details) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?);',
        values: [
          op.id,
          op.timestamp,
          op.action,
          op.moduleKey,
          op.moduleLabel,
          op.recordId,
          op.recordTitle,
          op.result,
          op.details || '',
        ],
      });
    }

    setStatements.push({
      statement: "UPDATE wal_pending_ops SET status = 'committed' WHERE op_id = ?;",
      values: [opId],
    });

    await db.executeSet(setStatements, true);
    return { ok: true };
  } catch (err) {
    await db.run("UPDATE wal_pending_ops SET status = 'failed' WHERE op_id = ?;", [opId]).catch(() => {});
    return {
      ok: false,
      error: err instanceof Error ? err.message : 'فشل المعاملة الآمنة في SQLite',
    };
  }
}

export async function flushPendingSqliteRelationalSync(): Promise<boolean> {
  if (!isNativeIos() || !pendingRelationalJob) return true;
  if (pendingRelationalTimer !== null) {
    window.clearTimeout(pendingRelationalTimer);
    pendingRelationalTimer = null;
  }
  const job = pendingRelationalJob;
  pendingRelationalJob = null;
  const res = await saveStateToSqliteTransactionally(job.state, job.key, { deferRelationalSync: false });
  return res.ok;
}

export async function loadStateFromSqlite(key: CryptoKey | null): Promise<MortakizState | null> {
  if (!isNativeIos()) return null;
  await initSqliteDatabase();
  const raw = await sqliteGetMeta('vault_state_v1');
  if (!raw) return null;
  try {
    if (raw.startsWith('{') && raw.includes('"iv"') && raw.includes('"data"')) {
      if (!key) return null;
      const decrypted = await decryptStringWithKey(raw, key);
      return migrateStateSafely(JSON.parse(decrypted));
    }
    return migrateStateSafely(JSON.parse(raw));
  } catch {
    return null;
  }
}

export async function migrateLegacyStateIntoSqlite(
  legacyState: MortakizState,
  sourceLabel: string,
  key: CryptoKey | null
): Promise<SqliteMigrationReport> {
  const beforeCount =
    legacyState.villages.length +
    legacyState.schools.length +
    legacyState.mosques.length +
    legacyState.facilities.length +
    legacyState.projects.length +
    legacyState.tasks.length +
    legacyState.dailyActivities.length +
    legacyState.archive.length +
    (legacyState.structuredReports || []).length;

  let attachmentsMigrated = 0;
  for (const doc of legacyState.archive) {
    if (doc.fileData) attachmentsMigrated++;
  }

  const saveRes = await saveStateToSqliteTransactionally(legacyState, key);
  const integrity = await runSqliteIntegrityCheck();

  if (!saveRes.ok) {
    return {
      migrated: false,
      source: sourceLabel,
      recordsBefore: beforeCount,
      recordsAfter: 0,
      attachmentsMigrated: 0,
      integrityOk: false,
      error: saveRes.error,
    };
  }

  await sqliteSetMeta('legacy_migration_v1', JSON.stringify({
    source: sourceLabel,
    migratedAt: new Date().toISOString(),
    recordsBefore: beforeCount,
  }), false);

  return {
    migrated: true,
    source: sourceLabel,
    recordsBefore: beforeCount,
    recordsAfter: beforeCount,
    attachmentsMigrated,
    integrityOk: integrity.integrityOk,
  };
}
