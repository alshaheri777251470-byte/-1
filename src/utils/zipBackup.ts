import JSZip from 'jszip';
import {
  b64ToBytes,
  bytesToB64,
  createBackupSnapshot,
  createEncryptedBackupBundle,
  decryptStringWithKey,
  deriveAesKey,
  encryptStringWithKey,
  getTotalRecordsCount,
  hydrateArchiveBlobs,
  sha256Hex,
  validateBackupFile,
} from '../storage/vaultStorage';
import { BackupSnapshot, MortakizState } from '../types/mortakiz';
import { CURRENT_APP_VERSION } from '../data/initialState';

export interface ZipAttachmentManifestEntry {
  id: string;
  docId: string;
  path: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  source: 'archive' | 'structuredStand' | 'structuredVisit';
}

export interface ZipBackupManifest {
  app: 'MortakizZipBackup';
  appVersion: string;
  schemaVersion: number;
  createdAt: string;
  encrypted: boolean;
  saltB64?: string;
  databaseFile: 'database.json' | 'database.enc.json';
  databaseChecksum: string;
  recordsCount: number;
  attachmentsCount: number;
  totalAttachmentsBytes: number;
  attachments: ZipAttachmentManifestEntry[];
}

function dataUrlToBinary(dataUrl: string): { mimeType: string; bytes: Uint8Array } | null {
  if (!dataUrl || !dataUrl.startsWith('data:')) return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx === -1) return null;
  const header = dataUrl.slice(5, commaIdx);
  const body = dataUrl.slice(commaIdx + 1);
  const isBase64 = header.includes(';base64');
  const mimeType = header.split(';')[0] || 'application/octet-stream';
  try {
    if (isBase64) {
      return { mimeType, bytes: b64ToBytes(body) };
    }
    const decoded = decodeURIComponent(body);
    return { mimeType, bytes: new TextEncoder().encode(decoded) };
  } catch {
    return null;
  }
}

function sanitizeZipFileName(name: string, fallbackExt = ''): string {
  const cleaned = (name || 'attachment')
    .replace(/[\\/:*?"<>|]/g, '_')
    .replace(/\s+/g, '_');
  if (!cleaned.includes('.') && fallbackExt) {
    return `${cleaned}.${fallbackExt}`;
  }
  return cleaned;
}

function inferExtFromMime(mimeType: string): string {
  const map: Record<string, string> = {
    'image/jpeg': 'jpg',
    'image/png': 'png',
    'image/webp': 'webp',
    'application/pdf': 'pdf',
    'text/plain': 'txt',
    'application/json': 'json',
  };
  return map[mimeType.toLowerCase()] || 'bin';
}

export async function exportFullBackupZip(
  state: MortakizState,
  activeKey: CryptoKey | null,
  encryptionPassword?: string
): Promise<{ blob: Blob; manifest: ZipBackupManifest }> {
  const zip = new JSZip();
  const hydrated = await hydrateArchiveBlobs(state, activeKey);
  const trimPass = (encryptionPassword || '').trim();
  const isEncrypted = trimPass.length >= 6;
  const attSalt = isEncrypted ? crypto.getRandomValues(new Uint8Array(16)) : null;
  const attKey = isEncrypted && attSalt ? await deriveAesKey(trimPass, attSalt) : null;

  const attachmentsManifest: ZipAttachmentManifestEntry[] = [];
  let totalAttachmentsBytes = 0;

  // Separate binary/media payloads into attachments/ while preserving exact linkage in database.json
  const detachedArchive = await Promise.all(
    hydrated.archive.map(async (doc, idx) => {
      if (!doc.fileData) return doc;
      const bin = dataUrlToBinary(doc.fileData);
      const mimeType = bin?.mimeType || doc.fileType || 'text/plain';
      const ext = inferExtFromMime(mimeType);
      const safeName = sanitizeZipFileName(doc.fileName || `doc_${idx + 1}`, ext);
      const basePath = `attachments/archive_${doc.id}_${safeName}`;
      const zipPath = isEncrypted ? `${basePath}.enc` : basePath;

      if (isEncrypted && attKey) {
        const encPayload = await encryptStringWithKey(doc.fileData, attKey);
        const bytes = new TextEncoder().encode(encPayload);
        zip.file(zipPath, bytes);
        const hash = await sha256Hex(encPayload);
        totalAttachmentsBytes += bytes.byteLength;
        attachmentsManifest.push({
          id: doc.blobId || `blob_${doc.id}`,
          docId: doc.id,
          path: zipPath,
          fileName: safeName,
          mimeType,
          sizeBytes: bytes.byteLength,
          sha256: hash,
          source: 'archive',
        });
      } else if (bin) {
        zip.file(zipPath, bin.bytes);
        const hash = await sha256Hex(bytesToB64(bin.bytes));
        totalAttachmentsBytes += bin.bytes.byteLength;
        attachmentsManifest.push({
          id: doc.blobId || `blob_${doc.id}`,
          docId: doc.id,
          path: zipPath,
          fileName: safeName,
          mimeType,
          sizeBytes: bin.bytes.byteLength,
          sha256: hash,
          source: 'archive',
        });
      } else {
        const bytes = new TextEncoder().encode(doc.fileData);
        zip.file(zipPath, bytes);
        const hash = await sha256Hex(doc.fileData);
        totalAttachmentsBytes += bytes.byteLength;
        attachmentsManifest.push({
          id: doc.blobId || `blob_${doc.id}`,
          docId: doc.id,
          path: zipPath,
          fileName: safeName,
          mimeType,
          sizeBytes: bytes.byteLength,
          sha256: hash,
          source: 'archive',
        });
      }

      return {
        ...doc,
        fileSize: doc.fileSize || doc.fileData.length,
        fileData: '',
      };
    })
  );

  // Also include structured report embedded attachments cleanly in attachments/
  const detachedReports = await Promise.all(
    (hydrated.structuredReports || []).map(async (rep) => {
      const stands = await Promise.all(
        rep.stands.map(async (st, sIdx) => {
          if (!st.attachmentData) return st;
          const bin = dataUrlToBinary(st.attachmentData);
          const mimeType = bin?.mimeType || 'image/jpeg';
          const safeName = sanitizeZipFileName(st.attachmentName || `stand_${sIdx + 1}`, inferExtFromMime(mimeType));
          const basePath = `attachments/stand_${rep.id}_${st.id}_${safeName}`;
          const zipPath = isEncrypted ? `${basePath}.enc` : basePath;
          if (isEncrypted && attKey) {
            const encPayload = await encryptStringWithKey(st.attachmentData, attKey);
            const bytes = new TextEncoder().encode(encPayload);
            zip.file(zipPath, bytes);
            totalAttachmentsBytes += bytes.byteLength;
            attachmentsManifest.push({
              id: `${rep.id}::${st.id}`,
              docId: st.id,
              path: zipPath,
              fileName: safeName,
              mimeType,
              sizeBytes: bytes.byteLength,
              sha256: await sha256Hex(encPayload),
              source: 'structuredStand',
            });
          } else if (bin) {
            zip.file(zipPath, bin.bytes);
            totalAttachmentsBytes += bin.bytes.byteLength;
            attachmentsManifest.push({
              id: `${rep.id}::${st.id}`,
              docId: st.id,
              path: zipPath,
              fileName: safeName,
              mimeType,
              sizeBytes: bin.bytes.byteLength,
              sha256: await sha256Hex(bytesToB64(bin.bytes)),
              source: 'structuredStand',
            });
          }
          return { ...st, attachmentData: '' };
        })
      );

      const villageVisits = await Promise.all(
        rep.villageVisits.map(async (vv) => {
          if (!vv.attachmentData) return vv;
          const bin = dataUrlToBinary(vv.attachmentData);
          const mimeType = bin?.mimeType || 'image/jpeg';
          const safeName = sanitizeZipFileName(vv.attachmentName || `visit_${vv.villageId}`, inferExtFromMime(mimeType));
          const basePath = `attachments/visit_${rep.id}_${vv.villageId}_${safeName}`;
          const zipPath = isEncrypted ? `${basePath}.enc` : basePath;
          if (isEncrypted && attKey) {
            const encPayload = await encryptStringWithKey(vv.attachmentData, attKey);
            const bytes = new TextEncoder().encode(encPayload);
            zip.file(zipPath, bytes);
            totalAttachmentsBytes += bytes.byteLength;
            attachmentsManifest.push({
              id: `${rep.id}::${vv.villageId}`,
              docId: vv.villageId,
              path: zipPath,
              fileName: safeName,
              mimeType,
              sizeBytes: bytes.byteLength,
              sha256: await sha256Hex(encPayload),
              source: 'structuredVisit',
            });
          } else if (bin) {
            zip.file(zipPath, bin.bytes);
            totalAttachmentsBytes += bin.bytes.byteLength;
            attachmentsManifest.push({
              id: `${rep.id}::${vv.villageId}`,
              docId: vv.villageId,
              path: zipPath,
              fileName: safeName,
              mimeType,
              sizeBytes: bin.bytes.byteLength,
              sha256: await sha256Hex(bytesToB64(bin.bytes)),
              source: 'structuredVisit',
            });
          }
          return { ...vv, attachmentData: '' };
        })
      );

      return { ...rep, stands, villageVisits };
    })
  );

  const exportState: MortakizState = {
    ...hydrated,
    archive: detachedArchive,
    structuredReports: detachedReports,
  };

  const snapshot = await createBackupSnapshot(exportState);
  const databaseFile: ZipBackupManifest['databaseFile'] = isEncrypted ? 'database.enc.json' : 'database.json';

  if (isEncrypted) {
    const encryptedBundle = await createEncryptedBackupBundle(snapshot, trimPass);
    zip.file(databaseFile, JSON.stringify(encryptedBundle, null, 2));
  } else {
    zip.file(databaseFile, JSON.stringify(snapshot, null, 2));
  }

  const manifest: ZipBackupManifest = {
    app: 'MortakizZipBackup',
    appVersion: CURRENT_APP_VERSION,
    schemaVersion: snapshot.schemaVersion,
    createdAt: snapshot.createdAt,
    encrypted: isEncrypted,
    ...(attSalt ? { saltB64: bytesToB64(attSalt) } : {}),
    databaseFile,
    databaseChecksum: snapshot.checksum,
    recordsCount: getTotalRecordsCount(exportState),
    attachmentsCount: attachmentsManifest.length,
    totalAttachmentsBytes,
    attachments: attachmentsManifest,
  };

  zip.file('manifest.json', JSON.stringify(manifest, null, 2));

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return { blob, manifest };
}

export async function exportAttachmentsOnlyZip(
  state: MortakizState,
  activeKey: CryptoKey | null
): Promise<{ blob: Blob; filesCount: number; totalBytes: number }> {
  const zip = new JSZip();
  const hydrated = await hydrateArchiveBlobs(state, activeKey);
  const indexList: Array<{
    title: string;
    category: string;
    date: string;
    fileName: string;
    path: string;
    sizeBytes: number;
  }> = [];
  let totalBytes = 0;

  hydrated.archive.forEach((doc, idx) => {
    if (!doc.fileData) return;
    const bin = dataUrlToBinary(doc.fileData);
    const ext = inferExtFromMime(bin?.mimeType || doc.fileType || 'application/octet-stream');
    const safeName = sanitizeZipFileName(doc.fileName || `attachment_${idx + 1}`, ext);
    const path = `attachments/${doc.id}_${safeName}`;
    if (bin) {
      zip.file(path, bin.bytes);
      totalBytes += bin.bytes.byteLength;
      indexList.push({
        title: doc.title,
        category: doc.category,
        date: doc.date,
        fileName: safeName,
        path,
        sizeBytes: bin.bytes.byteLength,
      });
    } else {
      const bytes = new TextEncoder().encode(doc.fileData);
      zip.file(path, bytes);
      totalBytes += bytes.byteLength;
      indexList.push({
        title: doc.title,
        category: doc.category,
        date: doc.date,
        fileName: safeName,
        path,
        sizeBytes: bytes.byteLength,
      });
    }
  });

  (hydrated.structuredReports || []).forEach((rep) => {
    rep.stands.forEach((st, sIdx) => {
      if (!st.attachmentData) return;
      const bin = dataUrlToBinary(st.attachmentData);
      if (!bin) return;
      const safeName = sanitizeZipFileName(st.attachmentName || `stand_${sIdx + 1}`, inferExtFromMime(bin.mimeType));
      const path = `attachments/report_${rep.reportDate}_stand_${sIdx + 1}_${safeName}`;
      zip.file(path, bin.bytes);
      totalBytes += bin.bytes.byteLength;
      indexList.push({
        title: `مرفق وقفة (${st.title})`,
        category: 'التقارير الميدانية',
        date: rep.reportDate,
        fileName: safeName,
        path,
        sizeBytes: bin.bytes.byteLength,
      });
    });
    rep.villageVisits.forEach((vv) => {
      if (!vv.attachmentData) return;
      const bin = dataUrlToBinary(vv.attachmentData);
      if (!bin) return;
      const safeName = sanitizeZipFileName(vv.attachmentName || `visit_${vv.villageName}`, inferExtFromMime(bin.mimeType));
      const path = `attachments/report_${rep.reportDate}_visit_${vv.villageId}_${safeName}`;
      zip.file(path, bin.bytes);
      totalBytes += bin.bytes.byteLength;
      indexList.push({
        title: `مرفق زيارة (${vv.villageName})`,
        category: 'الزيارات الميدانية',
        date: vv.visitDate || rep.reportDate,
        fileName: safeName,
        path,
        sizeBytes: bin.bytes.byteLength,
      });
    });
  });

  zip.file(
    'attachments_manifest.json',
    JSON.stringify(
      {
        app: 'MortakizAttachmentsExport',
        createdAt: new Date().toISOString(),
        filesCount: indexList.length,
        totalBytes,
        files: indexList,
      },
      null,
      2
    )
  );

  const blob = await zip.generateAsync({
    type: 'blob',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return { blob, filesCount: indexList.length, totalBytes };
}

export async function validateAndReadZipBackup(
  input: File | ArrayBuffer | Uint8Array,
  decryptPassword?: string
): Promise<{
  valid: boolean;
  error?: string;
  needsPassword?: boolean;
  snapshot?: BackupSnapshot;
  manifest?: ZipBackupManifest;
  wasEncrypted?: boolean;
  attachmentsRecovered?: number;
}> {
  let zip: JSZip;
  try {
    zip = await JSZip.loadAsync(input);
  } catch {
    return { valid: false, error: 'تعذر قراءة ملف ZIP — تأكد من أنه ملف أرشيف ZIP سليم.' };
  }

  const manifestFile = zip.file('manifest.json');
  if (!manifestFile) {
    return { valid: false, error: 'ملف ZIP لا يحتوي على manifest.json المعتمد لنظام مرتكز.' };
  }

  let manifest: ZipBackupManifest;
  try {
    manifest = JSON.parse(await manifestFile.async('string')) as ZipBackupManifest;
  } catch {
    return { valid: false, error: 'ملف manifest.json داخل الأرشيف تالف أو غير صالح.' };
  }

  if (manifest.app !== 'MortakizZipBackup' || !manifest.databaseFile) {
    return { valid: false, error: 'أرشيف ZIP ليس نسخة احتياطية معتمدة لنظام مرتكز.' };
  }

  const dbEntry = zip.file(manifest.databaseFile) || zip.file('database.enc.json') || zip.file('database.json');
  if (!dbEntry) {
    return { valid: false, error: `ملف قاعدة البيانات (${manifest.databaseFile}) غير موجود داخل الأرشيف.` };
  }

  const dbText = await dbEntry.async('string');
  const dbCheck = await validateBackupFile(dbText, decryptPassword);
  if (dbCheck.needsPassword) {
    return {
      valid: false,
      needsPassword: true,
      manifest,
      error: dbCheck.error,
    };
  }
  if (!dbCheck.valid || !dbCheck.snapshot) {
    return {
      valid: false,
      manifest,
      error: dbCheck.error || 'تعذر التحقق من قاعدة البيانات داخل أرشيف ZIP.',
    };
  }

  const attKey =
    manifest.encrypted && manifest.saltB64 && decryptPassword
      ? await deriveAesKey(decryptPassword.trim(), b64ToBytes(manifest.saltB64))
      : null;

  const restoredFilesMap = new Map<string, string>();
  const standFilesMap = new Map<string, string>();
  const visitFilesMap = new Map<string, string>();
  let attachmentsRecovered = 0;

  for (const att of manifest.attachments || []) {
    const fileEntry = zip.file(att.path);
    if (!fileEntry) continue;

    if (manifest.encrypted) {
      if (!attKey) {
        return {
          valid: false,
          needsPassword: true,
          manifest,
          error: 'يرجى إدخال كلمة المرور لفك تشفير المرفقات داخل أرشيف ZIP.',
        };
      }
      const encText = await fileEntry.async('string');
      if (att.sha256) {
        const actualHash = await sha256Hex(encText);
        if (actualHash !== att.sha256) {
          return {
            valid: false,
            error: `فشل التحقق من سلامة المرفق (${att.fileName}): بصمة SHA-256 غير متطابقة.`,
          };
        }
      }
      try {
        const plainDataUrl = await decryptStringWithKey(encText, attKey);
        if (att.source === 'structuredStand') standFilesMap.set(att.id, plainDataUrl);
        else if (att.source === 'structuredVisit') visitFilesMap.set(att.id, plainDataUrl);
        else restoredFilesMap.set(att.docId, plainDataUrl);
        attachmentsRecovered++;
      } catch {
        return {
          valid: false,
          needsPassword: true,
          error: `تعذر فك تشفير المرفق (${att.fileName}) بكلمة المرور المدخلة.`,
        };
      }
    } else {
      const bytes = await fileEntry.async('uint8array');
      const b64 = bytesToB64(bytes);
      if (att.sha256) {
        const hashBinary = await sha256Hex(b64);
        const hashText = await sha256Hex(new TextDecoder().decode(bytes));
        if (hashBinary !== att.sha256 && hashText !== att.sha256) {
          return {
            valid: false,
            error: `فشل التحقق من سلامة المرفق (${att.fileName}): بصمة SHA-256 غير متطابقة.`,
          };
        }
      }
      const dataUrl = `data:${att.mimeType || 'application/octet-stream'};base64,${b64}`;
      if (att.source === 'structuredStand') standFilesMap.set(att.id, dataUrl);
      else if (att.source === 'structuredVisit') visitFilesMap.set(att.id, dataUrl);
      else restoredFilesMap.set(att.docId, dataUrl);
      attachmentsRecovered++;
    }
  }

  const nextState: MortakizState = {
    ...dbCheck.snapshot.state,
    archive: dbCheck.snapshot.state.archive.map((doc) => {
      const recovered = restoredFilesMap.get(doc.id);
      return recovered ? { ...doc, fileData: recovered } : doc;
    }),
    structuredReports: (dbCheck.snapshot.state.structuredReports || []).map((rep) => ({
      ...rep,
      stands: rep.stands.map((st) => {
        const recovered = standFilesMap.get(`${rep.id}::${st.id}`);
        return recovered ? { ...st, attachmentData: recovered } : st;
      }),
      villageVisits: rep.villageVisits.map((vv) => {
        const recovered = visitFilesMap.get(`${rep.id}::${vv.villageId}`);
        return recovered ? { ...vv, attachmentData: recovered } : vv;
      }),
    })),
  };

  return {
    valid: true,
    snapshot: {
      ...dbCheck.snapshot,
      state: nextState,
    },
    manifest,
    wasEncrypted: manifest.encrypted || dbCheck.wasEncrypted,
    attachmentsRecovered,
  };
}
