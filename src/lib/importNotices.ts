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

/** Returns the collected notices and clears them for the next final import status. */
export function takePendingImportNotices(): string[] {
  const notices = pendingImportNotices;
  pendingImportNotices = [];
  return notices;
}
