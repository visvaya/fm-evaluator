import { addAudit, type FileMetadata, listFiles, saveFileMetadata } from './storage/db';

export interface FileMetaHelper {
  releaseClaim: (file: File) => void;
  isDuplicateOrClaim: (file: File) => Promise<boolean>;
  recordFile: (file: File, structureHash?: string) => Promise<void>;
}

function toBase64(buffer: ArrayBuffer) {
  const bytes = new Uint8Array(buffer);
  let binary = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    binary += String.fromCharCode(bytes[i]);
  }
  return btoa(binary);
}

let hashUnavailableLogged = false;

export function createFileMetaHelper(): FileMetaHelper {
  let cache: Map<string, FileMetadata> | null = null;

  const ensureCache = async () => {
    if (cache) return cache;
    cache = new Map();
    try {
      const files = await listFiles();
      files.forEach((f) => cache.set(f.id, f));
    } catch (error) {
      console.warn('[FileMeta] Failed to load cache', error);
    }
    return cache;
  };

  // Content hashes of files whose import is still running, so a renamed copy selected meanwhile is
  // refused. A claim ends when the import is recorded or when its run releases it.
  const claimedHashes = new Map<File, string>();

  /** Reports a recorded or running import of the same content, otherwise claims the content. */
  const isDuplicateOrClaim = async (file: File): Promise<boolean> => {
    const h = await hashFile(file);
    if (!h) return false;
    const c = await ensureCache();
    if (c.has(h) || [...claimedHashes.values()].includes(h)) return true;
    claimedHashes.set(file, h);
    return false;
  };

  const releaseClaim = (file: File): void => {
    claimedHashes.delete(file);
  };

  const recordFile = async (file: File, structureHash?: string) => {
    const h = await hashFile(file);
    if (!h) return;
    const c = await ensureCache();
    const meta: FileMetadata = {
      id: h,
      importedAt: Date.now(),
      name: file.name,
      size: file.size,
      structureHash
    };
    c.set(h, meta);
    await saveFileMetadata(meta);
    claimedHashes.delete(file);
    await addAudit(
      'file_imported',
      { hash: h, name: file.name, size: file.size, structureHash },
      'info'
    );
  };

  return {
    isDuplicateOrClaim,
    recordFile,
    releaseClaim
  };
}

async function hashFile(file: File): Promise<null | string> {
  if (!crypto.subtle?.digest) {
    if (!hashUnavailableLogged) {
      console.warn('[FileMeta] SubtleCrypto unavailable, skipping content hash dedup');
      hashUnavailableLogged = true;
    }
    return null;
  }
  const buf = await file.arrayBuffer();
  const digest = await crypto.subtle.digest('SHA-256', buf);
  return `sha256-${toBase64(digest)}`;
}
