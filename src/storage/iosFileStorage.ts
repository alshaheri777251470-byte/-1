import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { isNativeIos, MortakizNativeVault } from '../native/mortakizNativeBridge';
import { decryptStringWithKey, encryptStringWithKey, sha256Hex } from './vaultStorage';

export type InternalFileCategory =
  | 'images'
  | 'documents'
  | 'pdfs'
  | 'attachments'
  | 'reports'
  | 'backups';

const ROOT_DIR = 'mortakiz_vault';
const CATEGORY_DIRS: InternalFileCategory[] = [
  'images',
  'documents',
  'pdfs',
  'attachments',
  'reports',
  'backups',
];

function sanitizeName(name: string): string {
  return (name || 'file').replace(/[^a-zA-Z0-9._\-\u0600-\u06FF]/g, '_').slice(0, 120);
}

export function resolveFileCategory(mimeType?: string, fileName?: string, explicit?: InternalFileCategory): InternalFileCategory {
  if (explicit) return explicit;
  const mime = (mimeType || '').toLowerCase();
  const lower = (fileName || '').toLowerCase();
  if (mime.startsWith('image/') || /\.(png|jpe?g|webp|gif|heic)$/.test(lower)) return 'images';
  if (mime === 'application/pdf' || lower.endsWith('.pdf')) return 'pdfs';
  if (mime.includes('word') || mime.includes('excel') || mime.includes('text/') || /\.(docx?|xlsx?|csv|txt)$/.test(lower)) {
    return 'documents';
  }
  return 'attachments';
}

export async function ensureIosVaultDirectories(): Promise<boolean> {
  if (!isNativeIos()) return false;
  try {
    await Filesystem.mkdir({
      path: ROOT_DIR,
      directory: Directory.Data,
      recursive: true,
    }).catch(() => {});

    for (const sub of CATEGORY_DIRS) {
      await Filesystem.mkdir({
        path: `${ROOT_DIR}/${sub}`,
        directory: Directory.Data,
        recursive: true,
      }).catch(() => {});
    }
    return true;
  } catch {
    return false;
  }
}

export interface InternalStoredFileMeta {
  fileId: string;
  category: InternalFileCategory;
  relativePath: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  sha256: string;
  encrypted: boolean;
}

export async function saveInternalIosFile(options: {
  fileId: string;
  dataUrl: string;
  fileName: string;
  mimeType?: string;
  category?: InternalFileCategory;
  encryptKey: CryptoKey | null;
}): Promise<InternalStoredFileMeta | null> {
  if (!isNativeIos()) return null;
  try {
    await ensureIosVaultDirectories();
    const category = resolveFileCategory(options.mimeType, options.fileName, options.category);
    const safeFile = sanitizeName(options.fileName || options.fileId);
    const encrypted = Boolean(options.encryptKey);
    const payload = options.encryptKey
      ? await encryptStringWithKey(options.dataUrl, options.encryptKey)
      : options.dataUrl;

    const relativePath = `${ROOT_DIR}/${category}/${sanitizeName(options.fileId)}_${safeFile}${encrypted ? '.enc' : '.dat'}`;
    await Filesystem.writeFile({
      path: relativePath,
      data: payload,
      directory: Directory.Data,
      encoding: Encoding.UTF8,
      recursive: true,
    });

    const sizeBytes = new TextEncoder().encode(payload).byteLength;
    const sha256 = await sha256Hex(payload);

    return {
      fileId: options.fileId,
      category,
      relativePath,
      fileName: safeFile,
      mimeType: options.mimeType || 'application/octet-stream',
      sizeBytes,
      sha256,
      encrypted,
    };
  } catch {
    return null;
  }
}

export async function readInternalIosFile(
  relativePath: string,
  decryptKey: CryptoKey | null
): Promise<string | null> {
  if (!isNativeIos() || !relativePath) return null;
  try {
    const res = await Filesystem.readFile({
      path: relativePath,
      directory: Directory.Data,
      encoding: Encoding.UTF8,
    });
    const raw = typeof res.data === 'string' ? res.data : '';
    if (!raw) return null;
    if (raw.startsWith('{') && raw.includes('"iv"') && raw.includes('"data"')) {
      if (!decryptKey) return null;
      return await decryptStringWithKey(raw, decryptKey);
    }
    return raw;
  } catch {
    return null;
  }
}

export async function deleteInternalIosFile(relativePath: string): Promise<boolean> {
  if (!isNativeIos() || !relativePath) return false;
  try {
    await Filesystem.deleteFile({
      path: relativePath,
      directory: Directory.Data,
    });
    return true;
  } catch {
    return false;
  }
}

export async function saveBackupToIosSandbox(
  fileName: string,
  content: string | Blob
): Promise<{ ok: boolean; relativePath?: string; sizeBytes?: number }> {
  if (!isNativeIos()) return { ok: false };
  try {
    await ensureIosVaultDirectories();
    const relativePath = `${ROOT_DIR}/backups/${sanitizeName(fileName)}`;

    if (typeof content === 'string') {
      await Filesystem.writeFile({
        path: relativePath,
        data: content,
        directory: Directory.Data,
        encoding: Encoding.UTF8,
        recursive: true,
      });
      return {
        ok: true,
        relativePath,
        sizeBytes: new TextEncoder().encode(content).byteLength,
      };
    }

    const buf = new Uint8Array(await content.arrayBuffer());
    const chunkSize = 0x8000;
    const parts: string[] = [];
    for (let i = 0; i < buf.length; i += chunkSize) {
      parts.push(String.fromCharCode(...buf.subarray(i, i + chunkSize)));
    }
    const base64 = btoa(parts.join(''));
    await Filesystem.writeFile({
      path: relativePath,
      data: base64,
      directory: Directory.Data,
      recursive: true,
    });
    return {
      ok: true,
      relativePath,
      sizeBytes: buf.byteLength,
    };
  } catch {
    return { ok: false };
  }
}

export async function getIosSandboxFileStats(): Promise<{
  available: boolean;
  filesCount: number;
  totalBytes: number;
  byCategory: Record<InternalFileCategory, number>;
}> {
  const byCategory: Record<InternalFileCategory, number> = {
    images: 0,
    documents: 0,
    pdfs: 0,
    attachments: 0,
    reports: 0,
    backups: 0,
  };
  if (!isNativeIos()) {
    return { available: false, filesCount: 0, totalBytes: 0, byCategory };
  }

  let filesCount = 0;
  let totalBytes = 0;
  try {
    await ensureIosVaultDirectories();
    for (const cat of CATEGORY_DIRS) {
      try {
        const res = await Filesystem.readdir({
          path: `${ROOT_DIR}/${cat}`,
          directory: Directory.Data,
        });
        for (const entry of res.files) {
          if (entry.type === 'file') {
            byCategory[cat]++;
            filesCount++;
            totalBytes += Number(entry.size || 0);
          }
        }
      } catch {
        // Empty or unreadable directory
      }
    }
    return { available: true, filesCount, totalBytes, byCategory };
  } catch {
    return { available: false, filesCount: 0, totalBytes: 0, byCategory };
  }
}

export async function shareIosSandboxFile(relativePath: string): Promise<boolean> {
  if (!isNativeIos() || !relativePath) return false;
  try {
    const res = await MortakizNativeVault.shareFileFromSandbox({
      relativePath,
      directory: 'data',
    });
    return Boolean(res?.ok);
  } catch {
    return false;
  }
}
