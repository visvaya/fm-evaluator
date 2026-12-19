/* eslint-disable fp/no-let, fp/no-mutation -- Per-run import notices are shared between the import
handler and the finalization bridge, like the legacy action callback bridge. */

let pendingImportNotices: string[] = [];

/**
 * Keeps refusal messages until the final import status shows them. Notices are added, not
 * replaced: an import run that waits for the user (language or format choice) must not lose its
 * notices to another run, and the final status shows the merged data of both runs.
 */
export function addPendingImportNotices(notices: readonly string[]): void {
  pendingImportNotices = [...pendingImportNotices, ...notices];
}

/** Removes one entry per given notice, so a failed run withdraws its own notices only. */
export function dropPendingImportNotices(notices: readonly string[]): void {
  let remaining = pendingImportNotices;
  for (const notice of notices) {
    const index = remaining.indexOf(notice);
    if (index !== -1) remaining = remaining.toSpliced(index, 1);
  }
  pendingImportNotices = remaining;
}

/** Returns the collected notices and clears them for the next final import status. */
export function takePendingImportNotices(): string[] {
  const notices = pendingImportNotices;
  pendingImportNotices = [];
  return notices;
}
