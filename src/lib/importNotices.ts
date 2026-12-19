/* eslint-disable fp/no-let, fp/no-mutation -- Per-run import notices are shared between the import
handler and the finalization bridge, like the legacy action callback bridge. */

let pendingImportNotices: string[] = [];

/** Stores refusal messages from the current import run until the final import status replaces it. */
export function setPendingImportNotices(notices: readonly string[]): void {
  pendingImportNotices = [...notices];
}

/** Returns the notices collected for the current import and clears them for the next run. */
export function takePendingImportNotices(): string[] {
  const notices = pendingImportNotices;
  pendingImportNotices = [];
  return notices;
}
