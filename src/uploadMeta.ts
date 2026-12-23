import { addAudit, type FileMetadata, saveFileMetadata } from './storage/db';

export interface FileMetaHelper {
  releaseClaim: (file: File) => void;
  isDuplicateOrClaim: (file: File, loadedFiles: () => readonly File[]) => Promise<boolean>;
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
  // Hashed once per File: a loaded file may have changed on disk and no longer be readable.
  const hashes = new WeakMap<File, Promise<null | string>>();
  const hashOf = (file: File) => {
    const hash = hashes.get(file) ?? hashFile(file);
    hashes.set(file, hash);
    return hash;
  };

  // A loaded file that cannot be read stays unknown; the others are still compared.
  const loadedHashOf = async (file: File) => {
    try {
      return await hashOf(file);
    } catch (error) {
      console.warn('[FileMeta] A loaded file could not be hashed', error);
      return null;
    }
  };

  // Content hashes of files whose import is still running, so a renamed copy selected meanwhile is
  // refused. A claim ends when the import is recorded or when its run releases it.
  const claimedHashes = new Map<File, string>();

  /** Reports a loaded or running import of the same content, otherwise claims the content. */
  const isDuplicateOrClaim = async (
    file: File,
    loadedFiles: () => readonly File[]
  ): Promise<boolean> => {
    const h = await hashOf(file);
    if (!h) return false;
    // Read together: an import that ended meanwhile is in the list, a running one holds its claim.
    const running = [...claimedHashes.values()];
    const loaded = await Promise.all(loadedFiles().map(loadedHashOf));
    if (loaded.includes(h) || running.includes(h) || [...claimedHashes.values()].includes(h)) {
      return true;
    }
    claimedHashes.set(file, h);
    return false;
  };

  const releaseClaim = (file: File): void => {
    claimedHashes.delete(file);
  };

  const recordFile = async (file: File, structureHash?: string) => {
    const h = await hashOf(file);
    if (!h) return;
    const meta: FileMetadata = {
      id: h,
      importedAt: Date.now(),
      name: file.name,
      size: file.size,
      structureHash
    };
    // Not read for duplicates; the storage diagnostics count these records and backups keep them.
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
