// Describes the release a built dist/ belongs to: the version from package.json, the commit
// the host serves, and a content id over the final files. Pure functions; the Vite plugin and
// check-dist do the file I/O and read the commit.
import { createHash } from 'node:crypto';

export const RELEASE_FILE = 'release.json';

const COMMIT_PATTERN = /^[0-9a-f]{40}$/;
const VERSION_PATTERN = /^\d+\.\d+\.\d+$/;

/**
 * SHA-256 hex over the sorted paths and contents of the final files. release.json itself is
 * left out, so writing it does not change the id it holds.
 * @param {{ path: string, content: string | Uint8Array }[]} files paths relative to dist/
 * @returns {string}
 */
export function computeContentId(files) {
  const hash = createHash('sha256');
  const sorted = files
    .filter((file) => file.path !== RELEASE_FILE)
    .toSorted((a, b) => (a.path < b.path ? -1 : 1));
  for (const file of sorted) {
    hash.update(file.path).update('\0').update(file.content).update('\0');
  }
  return hash.digest('hex');
}

/**
 * The contents of dist/release.json: version, commit and contentId, ending with a newline.
 * @param {{ version: string, commit: string, files: { path: string, content: string | Uint8Array }[] }} release
 * @returns {string}
 */
export function renderReleaseFile({ version, commit, files }) {
  if (typeof version !== 'string' || !VERSION_PATTERN.test(version)) {
    throw new Error(`release version must be x.y.z, got ${JSON.stringify(version)}`);
  }
  if (typeof commit !== 'string' || !COMMIT_PATTERN.test(commit)) {
    throw new Error(
      `release commit must be a full 40-character lowercase hex hash, got ${JSON.stringify(commit)}`
    );
  }
  const release = { version, commit, contentId: computeContentId(files) };
  return `${JSON.stringify(release, null, 2)}\n`;
}
