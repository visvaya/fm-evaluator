// A throwaway copy of the git index, so that planting a file never touches the developer's own.
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

/**
 * `env` points git, and every tool that runs it, at the copy; `dispose` removes the copy.
 * @param {{ cwd: string, env: Record<string, string | undefined> }} repository
 */
export const createScratchIndex = ({ cwd, env }) => {
  // oxlint-disable-next-line sonarjs/no-os-command-from-path -- git comes from PATH, as in every script here
  const index = execFileSync('git', ['rev-parse', '--git-path', 'index'], {
    cwd,
    encoding: 'utf8',
    env
  }).trim();
  const directory = mkdtempSync(path.join(tmpdir(), 'gate-canaries-'));
  const copy = path.join(directory, 'index');
  copyFileSync(path.resolve(cwd, index), copy);
  return {
    env: { GIT_INDEX_FILE: copy },
    dispose: () => rmSync(directory, { force: true, recursive: true })
  };
};
