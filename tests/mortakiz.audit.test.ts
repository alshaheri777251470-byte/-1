import { beforeAll, describe, expect, it } from 'bun:test';

// Install minimal browser globals for headless Bun test runtime before importing storage modules
beforeAll(() => {
  if (typeof globalThis.localStorage === 'undefined') {
    const store = new Map<string, string>();
    (globalThis as unknown as { localStorage: Storage }).localStorage = {
      get length() {
        return store.size;
      },
      clear() {
        store.clear();
      },
      getItem(k: string) {
        return store.has(k) ? store.get(k)! : null;
      },
      key(index: number) {
        return Array.from(store.keys())[index] ?? null;
      },
      removeItem(k: string) {
        store.delete(k);
      },
      setItem(k: string, v: string) {
        store.set(k, String(v));
      },
    };
  }
});

import { CURRENT_SCHEMA_VERSION, createInitialState, DEFAULT_UNIT_CONFIGS } from '../src/data/initialState';
import { resolveFileCategory } from '../src/storage/iosFileStorage';
import { getSqliteSchemaSummary, SQLITE_DB_NAME, SQLITE_SCHEMA_STATEMENTS, SQLITE_SCHEMA_VERSION } from '../src/storage/sqliteSchema';
import {
  createBackupSnapshot,
  createEncryptedBackupBundle,
  decryptStringWithKey,
  deriveAesKey,
  deriveAuthVerifier,
  encryptStringWithKey,
  getTotalRecordsCount,
  mergeStatesNonDestructively,
  migrateStateSafely,
  sha256Hex,
  validateBackupFile,
} from '../src/storage/vaultStorage';
import { StructuredReport } from '../src/types/mortakiz';
import {
  daysBetween,
  formatNum,
  getTodayInfo,
  isValidIsoDate,
  normalizeArabicSearch,
  uid,
} from '../src/utils/dateAndId';
import {
  buildPrintableHtmlDocument,
  buildWhatsappSummary,
  escapeHtml,
  parseCoordinates,
  parseCsvText,
  sanitizeCsvCell,
  sanitizeExportFilename,
} from '../src/utils/exporters';
import {
  computeUzlahExecutiveBrief,
  evaluateStructuredReportQuality,
  extractAllCanonicalNames,
  findSimilarCanonicalMatch,
  normalizeUzlahName,
} from '../src/utils/smartReportMemory';
import { exportFullBackupZip, validateAndReadZipBackup } from '../src/utils/zipBackup';

describe('1. Unit & Arabic Helper Functions (dateAndId)', () => {
  it('generates 500 unique prefixed IDs cleanly', () => {
    const ids = new Set(Array.from({ length: 500 }, () => uid('act')));
    expect(ids.size).toBe(500);
    for (const id of ids) {
      expect(id.startsWith('act_')).toBe(true);
    }
  });

  it('returns valid ISO date, time, Arabic day name, and Hijri label from getTodayInfo()', () => {
    const info = getTodayInfo();
    expect(info.iso).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    expect(info.time).toMatch(/^\d{2}:\d{2}$/);
    expect(info.dayName.length).toBeGreaterThan(2);
    expect(info.hijri.length).toBeGreaterThan(2);
  });

  it('validates ISO calendar dates accurately including leap/non-existent dates', () => {
    expect(isValidIsoDate('2024-02-29')).toBe(true);
    expect(isValidIsoDate('2026-02-28')).toBe(true);
    expect(isValidIsoDate('2026-02-29')).toBe(false);
    expect(isValidIsoDate('2026-04-31')).toBe(false);
    expect(isValidIsoDate('2026-13-01')).toBe(false);
    expect(isValidIsoDate('not-a-date')).toBe(false);
    expect(isValidIsoDate('')).toBe(false);
  });

  it('computes exact calendar day deltas without DST/UTC off-by-one drift', () => {
    expect(daysBetween('2026-03-01', '2026-03-10')).toBe(9);
    expect(daysBetween('2026-03-10', '2026-03-01')).toBe(-9);
    expect(daysBetween('2026-05-15', '2026-05-15')).toBe(0);
    expect(daysBetween('', '2026-05-15')).toBe(0);
  });

  it('normalizes Arabic orthographic variants for search matching', () => {
    expect(normalizeArabicSearch('أحمد إبراهيم آمنة')).toBe('احمد ابراهيم امنه');
    expect(normalizeArabicSearch('  مدرسة الفجر التربوية  ')).toBe('مدرسه الفجر التربويه');
    expect(normalizeArabicSearch('أكرائي')).toBe('اكرائي');
    expect(normalizeArabicSearch('على')).toBe('علي');
  });

  it('formats numbers safely with fallback for null/undefined/NaN', () => {
    expect(formatNum(12500)).toBe('12,500');
    expect(formatNum(0)).toBe('0');
    expect(formatNum(undefined)).toBe('0');
    expect(formatNum('invalid')).toBe('0');
  });
});

describe('2. Export Security, CSV Injection Neutralization & Parsers', () => {
  it('neutralizes spreadsheet formula injection payloads while keeping signed coordinates and phone numbers intact', () => {
    expect(sanitizeCsvCell("=CMD|'/C calc'!A0")).toBe("'=CMD|'/C calc'!A0");
    expect(sanitizeCsvCell('@SUM(A1:A5)')).toBe("'@SUM(A1:A5)");
    expect(sanitizeCsvCell('\t=1+1')).toBe("'\t=1+1");
    expect(sanitizeCsvCell('\r+2+3')).toBe("'\r+2+3");
    expect(sanitizeCsvCell('+cmd|calc')).toBe("'+cmd|calc");
    expect(sanitizeCsvCell('-2+3')).toBe("'-2+3");
    expect(sanitizeCsvCell(' =1+1')).toBe("' =1+1");
    // Legitimate signed numeric values must not be altered
    expect(sanitizeCsvCell('-14.5')).toBe('-14.5');
    expect(sanitizeCsvCell('+967771234567')).toBe('+967771234567');
    expect(sanitizeCsvCell('قرية أكرائي')).toBe('قرية أكرائي');
  });

  it('sanitizes export filenames against path traversal and illegal characters', () => {
    const trav = sanitizeExportFilename('../../etc/passwd');
    expect(trav).not.toContain('..');
    expect(trav).not.toContain('/');
    expect(sanitizeExportFilename('تقرير: يومي* <2026>?.csv')).toBe('تقرير_ يومي_ _2026_.csv');
    expect(sanitizeExportFilename('')).toBe('export.bin');
  });

  it('escapes XSS vectors inside printable HTML & Word documents', () => {
    const xssTitle = 'تقرير <script>alert("xss")</script>';
    const xssBody = escapeHtml('<img src=x onerror=alert(1)>');
    const html = buildPrintableHtmlDocument(xssTitle, 'فرعي "مؤمن"', `<p>${xssBody}</p>`);
    expect(html).not.toContain('<script>alert');
    expect(html).not.toContain('onerror=alert(1)>');
    expect(html).toContain('&lt;script&gt;');
    expect(html).toContain('dir="rtl"');
  });

  it('parses UTF-8 BOM CSV with Arabic headers, quoted commas, and escaped double quotes', () => {
    const csv = '\uFEFFالاسم,القرية,الملاحظات\r\n"مدرسة الفجر","أكرائي","وصف ""مهم"", مع فاصلة"\n"مدرسة النور","الشق","مكتمل"';
    const parsed = parseCsvText(csv);
    expect(parsed.headers).toEqual(['الاسم', 'القرية', 'الملاحظات']);
    expect(parsed.rows.length).toBe(2);
    expect(parsed.rows[0]).toEqual(['مدرسة الفجر', 'أكرائي', 'وصف "مهم", مع فاصلة']);
    expect(parsed.rows[1]).toEqual(['مدرسة النور', 'الشق', 'مكتمل']);
  });

  it('validates lat/lng coordinates cleanly', () => {
    expect(parseCoordinates('14.072, 44.465')).toEqual({ lat: 14.072, lng: 44.465 });
    expect(parseCoordinates('-33.8688, 151.2093')).toEqual({ lat: -33.8688, lng: 151.2093 });
    expect(parseCoordinates('91, 44.4')).toBeNull();
    expect(parseCoordinates('14, 181')).toBeNull();
    expect(parseCoordinates('abc, def')).toBeNull();
    expect(parseCoordinates('')).toBeNull();
  });

  it('builds a complete RTL WhatsApp summary from current state', () => {
    const state = createInitialState();
    const summary = buildWhatsappSummary(state);
    expect(summary).toContain('بسم الله الرحمن الرحيم');
    expect(summary).toContain(state.meta.uzlah);
    expect(summary).toContain(state.central.managerName);
  });
});

describe('3. Data Model Integrity & Legacy Migration Safety', () => {
  it('initializes all 14 villages, 26 unitConfigs, and valid linked entities', () => {
    const state = createInitialState();
    expect(state.meta.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(state.villages.length).toBe(14);
    expect(state.unitConfigs.length).toBe(DEFAULT_UNIT_CONFIGS.length);
    for (const v of state.villages) {
      expect(v.males + v.females).toBe(v.pop);
      expect(parseCoordinates(v.coords)).not.toBeNull();
    }
    expect(getTotalRecordsCount(state)).toBeGreaterThan(30);
  });

  it('recovers cleanly from null/corrupt non-object state inputs without throwing', () => {
    const fromNull = migrateStateSafely(null);
    const fromString = migrateStateSafely('corrupted');
    expect(fromNull.villages.length).toBe(14);
    expect(fromString.meta.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('migrates legacy yaumireport-state-v2 payloads while preserving reports and resolving villageId linkages', () => {
    const legacyPayload = {
      meta: {
        uzlah: 'عزلة الشرنمة العليا',
        autoLockMinutes: 10,
      },
      schools: [
        {
          id: 'sch_legacy_1',
          name: 'مدرسة تجريبية',
          village: 'أكرائي',
          type: 'مختلطة',
          stage: 'ابتدائية',
          principal: 'أ. صالح',
          teachersCount: 5,
          studentsCount: 120,
          classesCount: 4,
          coords: '',
          buildingStatus: 'جيد',
          needs: '',
          notes: '',
          archived: false,
        },
      ],
      reports: [
        {
          id: 'rep_old_1',
          date: '2025-11-12',
          title: 'نشاط مرحل من v2',
          village: 'الشق',
          description: 'زيارة ميدانية قديمة',
          beneficiaries: 45,
        },
      ],
    };

    const migrated = migrateStateSafely(legacyPayload);
    expect(migrated.meta.schemaVersion).toBe(CURRENT_SCHEMA_VERSION);
    expect(migrated.meta.autoLockMinutes).toBe(10);
    // Legacy school missing villageId gets auto-linked to v1 (أكرائي)
    const migratedSchool = migrated.schools.find((s) => s.id === 'sch_legacy_1');
    expect(migratedSchool?.villageId).toBe('v1');
    // Legacy v2 report preserved in dailyActivities and linked to v5 (الشق)
    const migratedReport = migrated.dailyActivities.find((a) => a.id === 'rep_old_1');
    expect(migratedReport).toBeDefined();
    expect(migratedReport?.villageId).toBe('v5');
    expect(migratedReport?.works).toBe('زيارة ميدانية قديمة');
    // All 26 unitConfigs preserved
    expect(migrated.unitConfigs.length).toBe(DEFAULT_UNIT_CONFIGS.length);
  });

  it('merges incoming state non-destructively by ID using updatedAt recency', () => {
    const base = createInitialState();
    const newerVillage = {
      ...base.villages[0],
      pop: 999,
      updatedAt: '2099-01-01T00:00:00.000Z',
    };
    const extraProject = {
      id: 'proj_merged_new',
      name: 'مشروع خزان مياه جديد',
      villageId: 'v2',
      village: 'الجراب',
      type: 'مياه',
      startDate: '2026-06-01',
      endDate: '2026-12-01',
      cost: '10000',
      supervisor: 'م. أحمد',
      executor: 'المجتمع',
      progress: 50,
      status: 'قيد التنفيذ',
      notes: '',
      archived: false,
      createdAt: '2026-06-01T00:00:00.000Z',
      updatedAt: '2026-06-01T00:00:00.000Z',
    };

    const incoming = {
      ...base,
      villages: [newerVillage],
      projects: [...base.projects, extraProject],
    };

    const res = mergeStatesNonDestructively(base, incoming);
    expect(res.merged.villages.length).toBe(14);
    expect(res.merged.villages.find((v) => v.id === 'v1')?.pop).toBe(999);
    expect(res.merged.projects.some((p) => p.id === 'proj_merged_new')).toBe(true);
  });
});

describe('4. Cryptographic Security, Backup Integrity & ZIP Round-Trips', () => {
  it('computes deterministic SHA-256 hex digests', async () => {
    const h1 = await sha256Hex('نظام مرتكز');
    const h2 = await sha256Hex('نظام مرتكز');
    const h3 = await sha256Hex('نظام مرتكز ');
    expect(h1).toHaveLength(64);
    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
  });

  it('encrypts and decrypts payloads with AES-GCM 256 and rejects wrong keys', async () => {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const key = await deriveAesKey('StrongVaultPass#2026', salt);
    const wrongKey = await deriveAesKey('WrongPass#2026', salt);

    const payload = JSON.stringify({ uzlah: 'عزلة الشرنمة العليا', secret: 12345 });
    const encrypted = await encryptStringWithKey(payload, key);
    const decrypted = await decryptStringWithKey(encrypted, key);
    expect(decrypted).toBe(payload);

    await expect(decryptStringWithKey(encrypted, wrongKey)).rejects.toThrow();
  });

  it('derives PBKDF2 authentication verifiers consistently and differs from wrong PIN', async () => {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const v1 = await deriveAuthVerifier('482910', salt);
    const v2 = await deriveAuthVerifier('482910', salt);
    const vWrong = await deriveAuthVerifier('482911', salt);
    expect(v1).toHaveLength(64);
    expect(v1).toBe(v2);
    expect(v1).not.toBe(vWrong);
  });

  it('validates plain backup snapshots and rejects tampered checksums and newer schemas', async () => {
    const state = createInitialState();
    const snap = await createBackupSnapshot(state);
    const validRes = await validateBackupFile(JSON.stringify(snap));
    expect(validRes.valid).toBe(true);
    expect(validRes.snapshot?.checksum).toBe(snap.checksum);

    // Tamper state without updating checksum
    const tampered = {
      ...snap,
      state: { ...snap.state, meta: { ...snap.state.meta, uzlah: 'عزلة معدلة' } },
    };
    const tamperedRes = await validateBackupFile(JSON.stringify(tampered));
    expect(tamperedRes.valid).toBe(false);
    expect(tamperedRes.error).toContain('Checksum');

    // Reject future schema version
    const futureSchema = { ...snap, schemaVersion: CURRENT_SCHEMA_VERSION + 5 };
    const futureRes = await validateBackupFile(JSON.stringify(futureSchema));
    expect(futureRes.valid).toBe(false);
  });

  it('round-trips password-encrypted backup bundles and enforces password checks', async () => {
    const state = createInitialState();
    const snap = await createBackupSnapshot(state);
    const bundle = await createEncryptedBackupBundle(snap, 'MortakizBackupSecret!9');

    const noPass = await validateBackupFile(JSON.stringify(bundle));
    expect(noPass.valid).toBe(false);
    expect(noPass.needsPassword).toBe(true);

    const wrongPass = await validateBackupFile(JSON.stringify(bundle), 'WrongSecret');
    expect(wrongPass.valid).toBe(false);
    expect(wrongPass.needsPassword).toBe(true);

    const goodPass = await validateBackupFile(JSON.stringify(bundle), 'MortakizBackupSecret!9');
    expect(goodPass.valid).toBe(true);
    expect(goodPass.wasEncrypted).toBe(true);
    expect(goodPass.snapshot?.state.villages.length).toBe(14);
  });

  it('round-trips full unencrypted ZIP backups preserving archive attachments & structured media', async () => {
    const state = createInitialState();
    const tinyPngDataUrl = 'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==';
    state.archive.push({
      id: 'doc_zip_1',
      title: 'صورة مرفق ميداني',
      category: 'مرفقات',
      linkedTo: 'أكرائي',
      villageId: 'v1',
      date: '2026-05-01',
      fileName: 'photo.png',
      fileType: 'image/png',
      fileSize: tinyPngDataUrl.length,
      fileData: tinyPngDataUrl,
      archived: false,
    });

    const { blob, manifest } = await exportFullBackupZip(state, null);
    expect(manifest.encrypted).toBe(false);
    expect(manifest.attachmentsCount).toBe(1);

    const readRes = await validateAndReadZipBackup(await blob.arrayBuffer());
    expect(readRes.valid).toBe(true);
    expect(readRes.attachmentsRecovered).toBe(1);
    const recoveredDoc = readRes.snapshot?.state.archive.find((d) => d.id === 'doc_zip_1');
    expect(recoveredDoc?.fileData).toBe(tinyPngDataUrl);
  });

  it('round-trips password-encrypted ZIP backups and rejects invalid passwords', async () => {
    const state = createInitialState();
    const samplePdfDataUrl = 'data:application/pdf;base64,JVBERi0xLjQKJeLjz9M=';
    state.archive.push({
      id: 'doc_zip_enc_1',
      title: 'محضر سري مشفر',
      category: 'محاضر',
      linkedTo: 'الشق',
      villageId: 'v5',
      date: '2026-05-02',
      fileName: 'secret.pdf',
      fileType: 'application/pdf',
      fileSize: samplePdfDataUrl.length,
      fileData: samplePdfDataUrl,
      archived: false,
    });

    const { blob, manifest } = await exportFullBackupZip(state, null, 'ZipVaultKey#2026');
    expect(manifest.encrypted).toBe(true);
    expect(manifest.databaseFile).toBe('database.enc.json');

    const buf = await blob.arrayBuffer();
    const wrongRes = await validateAndReadZipBackup(buf, 'WrongKey');
    expect(wrongRes.valid).toBe(false);
    expect(wrongRes.needsPassword).toBe(true);

    const okRes = await validateAndReadZipBackup(buf, 'ZipVaultKey#2026');
    expect(okRes.valid).toBe(true);
    expect(okRes.wasEncrypted).toBe(true);
    expect(okRes.attachmentsRecovered).toBe(1);
    const recoveredDoc = okRes.snapshot?.state.archive.find((d) => d.id === 'doc_zip_enc_1');
    expect(recoveredDoc?.fileData).toBe(samplePdfDataUrl);
  });
});

describe('5. Structured Report Engine, Executive Brief & Canonical Name Matching', () => {
  it('flags missing fields in incomplete reports and passes complete reports as ممتاز', () => {
    const state = createInitialState();
    const incomplete: Omit<StructuredReport, 'id' | 'createdAt' | 'updatedAt' | 'archived'> = {
      reportDate: 'invalid',
      reportType: 'يومي',
      uzlah: 'عزلة الشرنمة العليا',
      villageId: 'v1',
      villageName: 'أكرائي',
      reporterName: '',
      standsEnabled: true,
      stands: [],
      schoolReports: [],
      mosqueReports: [],
      villageVisits: [],
      meetingsEnabled: false,
      meetings: [],
      coursesEnabled: false,
      courses: [],
      extraModules: [],
      summaryNotes: '',
    };

    const badQuality = evaluateStructuredReportQuality(incomplete, state);
    expect(badQuality.canFinalize).toBe(false);
    expect(badQuality.blockingErrors.length).toBeGreaterThanOrEqual(3);

    const complete: Omit<StructuredReport, 'id' | 'createdAt' | 'updatedAt' | 'archived'> = {
      reportDate: '2026-05-10',
      reportType: 'يومي',
      uzlah: normalizeUzlahName(undefined, state.meta.uzlah),
      villageId: 'v1',
      villageName: 'أكرائي',
      reporterName: 'مسؤول المتابعة الميدانية',
      standsEnabled: true,
      stands: [
        {
          id: 'st_1',
          title: 'وقفة توعوية',
          locationName: 'ساحة أكرائي',
          villageId: 'v1',
          villageName: 'أكرائي',
          summary: 'توعية مجتمعية ناجحة',
          attendeesCount: 85,
          leaderName: 'عاقل قرية أكرائي',
        },
      ],
      schoolReports: [],
      mosqueReports: [],
      villageVisits: [],
      meetingsEnabled: false,
      meetings: [],
      coursesEnabled: false,
      courses: [],
      extraModules: [],
      summaryNotes: 'تم تنفيذ البرنامج اليومي بانضباط كامل وتعاون أهالي القرية.',
    };

    const goodQuality = evaluateStructuredReportQuality(complete, state);
    expect(goodQuality.canFinalize).toBe(true);
    expect(goodQuality.level).toBe('ممتاز');
    expect(goodQuality.scorePct).toBe(100);

    const brief = computeUzlahExecutiveBrief(state, state.meta.uzlah, complete);
    expect(brief.totalVillages).toBe(14);
    expect(brief.coveredVillagesCount).toBe(1);
    expect(brief.totalBeneficiariesInReport).toBe(85);
  });

  it('extracts canonical names and detects partial Arabic duplicate variants', () => {
    const state = createInitialState();
    const names = extractAllCanonicalNames(state);
    expect(names.length).toBeGreaterThan(3);

    const match = findSimilarCanonicalMatch('عبد الله محمد', names);
    expect(match.duplicateCandidate).toContain('عبد الله محمد الشرنمي');
  });
});

describe('6. iOS SQLite Schema & Sandbox File Routing Parity', () => {
  it('defines complete normalized SQLite schema with foreign keys, indexes, and WAL recovery', () => {
    const summary = getSqliteSchemaSummary();
    expect(SQLITE_DB_NAME).toBe('mortakiz_vault');
    expect(SQLITE_SCHEMA_VERSION).toBe(1);
    expect(SQLITE_SCHEMA_STATEMENTS[0]).toBe('PRAGMA foreign_keys = ON;');
    expect(summary.tablesCount).toBe(38);
    expect(summary.indexesCount).toBe(21);
    expect(summary.foreignKeysCount).toBe(28);

    const joined = SQLITE_SCHEMA_STATEMENTS.join('\n');
    expect(joined).toContain('schema_migrations');
    expect(joined).toContain('wal_pending_ops');
    expect(joined).toContain('internal_files_index');
    expect(joined).toContain('local_backups');
  });

  it('routes file MIME types and extensions to private iOS sandbox directories accurately', () => {
    expect(resolveFileCategory('image/jpeg', 'photo.jpg')).toBe('images');
    expect(resolveFileCategory('application/pdf', 'doc.pdf')).toBe('pdfs');
    expect(resolveFileCategory('text/csv', 'report.csv')).toBe('documents');
    expect(resolveFileCategory('application/octet-stream', 'archive.bin')).toBe('attachments');
  });
});

describe('7. Scale & Performance Benchmarks (2,500+ Synthetic Records)', () => {
  it('migrates, indexes/searches, snapshots, and merges 2,500+ records under latency targets', async () => {
    const state = createInitialState();
    for (let i = 0; i < 1200; i++) {
      state.dailyActivities.push({
        id: `perf_act_${i}`,
        date: '2026-05-01',
        hijri: '1447',
        dayName: 'الجمعة',
        title: `نشاط ميداني رقم ${i} في قرية أكرائي`,
        type: 'متابعة',
        villageId: 'v1',
        village: 'أكرائي',
        targetType: 'قرية',
        targetName: 'أكرائي',
        works: 'تنفيذ ومتابعة ميدانية مستمرة',
        results: 'مكتمل',
        beneficiaries: 25,
        obstacles: '',
        notes: '',
        axis: 'التنمية',
        status: 'مكتمل',
        archived: false,
      });
    }
    for (let i = 0; i < 700; i++) {
      state.residents.push({
        id: `perf_res_${i}`,
        villageId: 'v5',
        name: `أسرة ${i} الشق`,
        village: 'الشق',
        familyCount: 6,
        age: 35,
        job: 'زراعة',
        phone: '',
        qualification: '',
        role: 'سجل أسرة',
        skills: '',
        notes: '',
        archived: false,
      });
    }
    for (let i = 0; i < 600; i++) {
      state.archive.push({
        id: `perf_doc_${i}`,
        title: `وثيقة أرشيف ${i}`,
        category: 'قرارات',
        linkedTo: 'ليئان',
        villageId: 'v10',
        date: '2026-05-01',
        fileName: `doc_${i}.txt`,
        fileType: 'text/plain',
        fileSize: 120,
        fileData: '',
        archived: false,
      });
    }

    expect(getTotalRecordsCount(state)).toBeGreaterThan(2500);

    const t0 = performance.now();
    const migrated = migrateStateSafely(state);
    const migrateMs = performance.now() - t0;

    const t1 = performance.now();
    const query = normalizeArabicSearch('أكرائي');
    const hits = migrated.dailyActivities.filter((a) => normalizeArabicSearch(a.title).includes(query));
    const searchMs = performance.now() - t1;

    const t2 = performance.now();
    const snapshot = await createBackupSnapshot(migrated);
    const snapshotMs = performance.now() - t2;

    const t3 = performance.now();
    const merged = mergeStatesNonDestructively(migrated, migrated);
    const mergeMs = performance.now() - t3;

    expect(hits.length).toBeGreaterThanOrEqual(1200);
    expect(snapshot.checksum).toHaveLength(64);
    expect(getTotalRecordsCount(merged.merged)).toBe(getTotalRecordsCount(migrated));

    expect(migrateMs).toBeLessThan(500);
    expect(searchMs).toBeLessThan(250);
    expect(snapshotMs).toBeLessThan(500);
    expect(mergeMs).toBeLessThan(500);
  });
});
