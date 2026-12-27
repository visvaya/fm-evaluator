// Whether a change ships a different app, decided by building it: base and head are built in
// temporary worktrees under one placeholder version, and their content ids are compared. A list
// of input files cannot tell, because a development tool in the lockfile may change nothing. The
// placeholder is needed because the version goes into the bundle and its hashed file names.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { RELEASE_FILE } from './release-info.mjs';
import { withVersion } from './version-rules.mjs';

// `scripts.build` of package.json, run without pnpm; a test keeps the two equal.
export const BUILD_SCRIPT = 'vite build';
const PLACEHOLDER_VERSION = '0.0.0';
const LOCKFILE = 'pnpm-lock.yaml';
// Inside the checkout, so that a worktree without dependencies finds the checkout's by walking up.
const BUILDS_DIRECTORY = path.join('.scratch', 'version-builds');

/**
 * Runs git and returns its output.
 * @param {string} root
 * @param {string[]} args
 * @returns {string}
 */
export function git(root, ...args) {
  // oxlint-disable-next-line sonarjs/no-os-command-from-path -- git comes from PATH, as in the other scripts
  return execFileSync('git', args, { cwd: root, encoding: 'utf-8' });
}

/**
 * package.json at a commit, parsed.
 * @param {string} root
 * @param {string} commit
 * @returns {{ version: string, scripts: Record<string, string> }}
 */
export function packageAt(root, commit) {
  return JSON.parse(git(root, 'show', `${commit}:package.json`));
}

function readLockfile(directory) {
  return fs.readFileSync(path.join(directory, LOCKFILE), 'utf-8');
}

function buildContentId(root, commit, directory) {
  git(root, 'worktree', 'add', '--quiet', '--detach', directory, commit);
  const packageFile = path.join(directory, 'package.json');
  fs.writeFileSync(
    packageFile,
    withVersion(fs.readFileSync(packageFile, 'utf-8'), PLACEHOLDER_VERSION)
  );
  const hasOwnDependencies = readLockfile(root) !== readLockfile(directory);
  if (hasOwnDependencies) {
    // stdout carries nothing the caller needs; errors go to stderr.
    // oxlint-disable-next-line sonarjs/no-os-command-from-path -- pnpm comes from PATH, as in the other scripts
    execFileSync('pnpm', ['install', '--frozen-lockfile', '--prefer-offline', '--ignore-scripts'], {
      cwd: directory,
      // On Windows pnpm is a .cmd file, which only a shell runs; the arguments are fixed here.
      shell: process.platform === 'win32',
      stdio: 'inherit'
    });
  }
  const dependencies = path.join(hasOwnDependencies ? directory : root, 'node_modules');
  const [tool, ...buildArgs] = BUILD_SCRIPT.split(' ');
  const entry = path.join(dependencies, tool, 'bin', `${tool}.js`);
  execFileSync(process.execPath, [entry, ...buildArgs, '--logLevel', 'warn'], {
    cwd: directory,
    stdio: 'inherit'
  });
  return JSON.parse(fs.readFileSync(path.join(directory, 'dist', RELEASE_FILE), 'utf-8')).contentId;
}

/**
 * Whether `head` builds a different app than `base`. Another build script counts as a change.
 * @param {string} root the checkout
 * @param {string} base
 * @param {string} head
 * @returns {boolean}
 */
export function appChanges(root, base, head) {
  if (packageAt(root, base).scripts.build !== packageAt(root, head).scripts.build) return true;
  fs.mkdirSync(path.join(root, BUILDS_DIRECTORY), { recursive: true });
  // A directory of its own, so that two runs never remove each other's worktrees.
  const runDirectory = fs.mkdtempSync(path.join(root, BUILDS_DIRECTORY, 'run-'));
  try {
    const baseId = buildContentId(root, base, path.join(runDirectory, 'base'));
    const headId = buildContentId(root, head, path.join(runDirectory, 'head'));
    console.log(`app builds: base ${baseId}, head ${headId}`);
    return baseId !== headId;
  } finally {
    fs.rmSync(runDirectory, { force: true, recursive: true });
    git(root, 'worktree', 'prune');
  }
}
