// Origin Private File System (OPFS) adapter for heavy attachments & images on iPhone/Desktop
// Falls back cleanly to IndexedDB when unsupported or restricted (e.g. private browsing / embedded iframe)

const OPFS_ATTACHMENTS_DIR = 'mortakiz-attachments';

export function isOpfsSupported(): boolean {
  try {
    return (
      typeof navigator !== 'undefined' &&
      Boolean(navigator.storage) &&
      typeof navigator.storage.getDirectory === 'function'
    );
  } catch {
    return false;
  }
}

function sanitizeFileName(blobId: string): string {
  return (blobId || 'attachment').replace(/[^a-zA-Z0-9_.-]/g, '_');
}

async function getAttachmentsDirectory(create = true): Promise<FileSystemDirectoryHandle | null> {
  if (!isOpfsSupported()) return null;
  try {
    const root = await navigator.storage.getDirectory();
    return await root.getDirectoryHandle(OPFS_ATTACHMENTS_DIR, { create });
  } catch {
    return null;
  }
}

export async function opfsPutBlob(blobId: string, content: string): Promise<{ ok: boolean; byteSize: number }> {
  const byteSize = new TextEncoder().encode(content).byteLength;
  const dir = await getAttachmentsDirectory(true);
  if (!dir) return { ok: false, byteSize };
  try {
    const fileHandle = await dir.getFileHandle(sanitizeFileName(blobId), { create: true });
    const writable = await fileHandle.createWritable();
    await writable.write(content);
    await writable.close();
    return { ok: true, byteSize };
  } catch {
    return { ok: false, byteSize };
  }
}

export async function opfsGetBlob(blobId: string): Promise<string | null> {
  const dir = await getAttachmentsDirectory(false);
  if (!dir) return null;
  try {
    const fileHandle = await dir.getFileHandle(sanitizeFileName(blobId), { create: false });
    const file = await fileHandle.getFile();
    return await file.text();
  } catch {
    return null;
  }
}

export async function opfsDeleteBlob(blobId: string): Promise<boolean> {
  const dir = await getAttachmentsDirectory(false);
  if (!dir) return false;
  try {
    await dir.removeEntry(sanitizeFileName(blobId));
    return true;
  } catch {
    return false;
  }
}

export async function opfsGetStats(): Promise<{
  supported: boolean;
  accessible: boolean;
  filesCount: number;
  totalBytes: number;
}> {
  const supported = isOpfsSupported();
  if (!supported) {
    return { supported: false, accessible: false, filesCount: 0, totalBytes: 0 };
  }
  const dir = await getAttachmentsDirectory(true);
  if (!dir) {
    return { supported: true, accessible: false, filesCount: 0, totalBytes: 0 };
  }
  let filesCount = 0;
  let totalBytes = 0;
  try {
    const iterDir = dir as unknown as {
      values?: () => AsyncIterableIterator<FileSystemHandle>;
    };
    if (typeof iterDir.values === 'function') {
      for await (const handle of iterDir.values()) {
        if (handle.kind === 'file') {
          filesCount++;
          try {
            const f = await (handle as FileSystemFileHandle).getFile();
            totalBytes += f.size;
          } catch {
            // Ignore unreadable file metadata
          }
        }
      }
    }
    return { supported: true, accessible: true, filesCount, totalBytes };
  } catch {
    return { supported: true, accessible: false, filesCount, totalBytes };
  }
}
