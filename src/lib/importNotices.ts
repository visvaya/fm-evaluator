/* eslint-disable fp/no-let, fp/no-mutation -- Per-run import notices are shared between the import
handler and the finalization bridge, like the legacy action callback bridge. */

interface PendingImportNotice {
  message: string;
  retryable: boolean;
}

export interface PendingImportNotices {
  /** Whether any pending notice came from a retryable import failure. */
  canRetry: boolean;
  notices: string[];
  /** The files that retry imports again; absent when there are none. */
  retryFiles?: File[];
}

let pendingImportNotices: PendingImportNotice[] = [];
let pendingRetryFiles: File[] = [];

/**
 * Keeps refusal messages and retryable errors until the final import status shows them. Notices
 * are added, not replaced: an import run that waits for the user (language or format choice) must
 * not lose its notices to another run, and the final status shows the merged data of both runs.
 * Retryable failures also keep the retry offered by the final status.
 */
export function addPendingImportNotices(
  notices: readonly string[],
  retryableNotices: readonly string[],
  retryFiles: readonly File[] = []
): void {
  pendingRetryFiles = [...pendingRetryFiles, ...retryFiles];
  pendingImportNotices = [
    ...pendingImportNotices,
    ...notices.map((message) => ({ message, retryable: false })),
    ...retryableNotices.map((message) => ({ message, retryable: true }))
  ];
}

/** Removes one entry per given notice, so a failed run withdraws its own notices only. */
export function dropPendingImportNotices(
  notices: readonly string[],
  retryFiles: readonly File[] = []
): void {
  pendingRetryFiles = pendingRetryFiles.filter((file) => !retryFiles.includes(file));
  let remaining = pendingImportNotices;
  for (const notice of notices) {
    const index = remaining.findIndex((entry) => entry.message === notice);
    if (index !== -1) remaining = remaining.toSpliced(index, 1);
  }
  pendingImportNotices = remaining;
}

/**
 * A run imported these files, so a retry still pending under their names would load them twice.
 */
export function dropPendingRetriesOf(importedFiles: readonly File[]): void {
  const names = new Set(importedFiles.map((file) => file.name));
  const remaining = pendingRetryFiles.filter((file) => !names.has(file.name));
  if (remaining.length === pendingRetryFiles.length) return;
  pendingRetryFiles = remaining;
  // With no file left there is nothing to offer a retry for.
  if (remaining.length === 0) {
    pendingImportNotices = pendingImportNotices.map((entry) => ({ ...entry, retryable: false }));
  }
}

/** Returns the collected notices and clears them for the next final import status. */
export function takePendingImportNotices(): PendingImportNotices {
  const entries = pendingImportNotices;
  const retryFiles = pendingRetryFiles;
  pendingImportNotices = [];
  pendingRetryFiles = [];
  return {
    canRetry: entries.some((entry) => entry.retryable),
    notices: entries.map((entry) => entry.message),
    ...(retryFiles.length > 0 && { retryFiles })
  };
}
