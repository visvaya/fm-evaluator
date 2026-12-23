import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { createScratchIndex } from './scratch-index.mjs';

describe('createScratchIndex', () => {
  let repository;
  // Without the variables a git hook sets, which would point these commands at its repository.
  const env = Object.fromEntries(
    Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'))
  );
  const git = (args, extra = {}) =>
    // oxlint-disable-next-line sonarjs/no-os-command-from-path -- git comes from PATH, as in every script here
    execFileSync('git', args, { cwd: repository, encoding: 'utf8', env: { ...env, ...extra } });
  const listed = (extra) => git(['ls-files'], extra).split('\n').filter(Boolean);

  beforeEach(() => {
    repository = mkdtempSync(path.join(tmpdir(), 'scratch-index-test-'));
    git(['init', '--quiet']);
    writeFileSync(path.join(repository, 'kept.txt'), 'kept\n');
    git(['add', 'kept.txt']);
  });

  afterEach(() => {
    rmSync(repository, { force: true, recursive: true });
  });

  it('stages into a copy and leaves the index of the repository alone', () => {
    writeFileSync(path.join(repository, 'planted.txt'), 'planted\n');
    const scratch = createScratchIndex({ cwd: repository, env });

    git(['add', 'planted.txt'], scratch.env);

    expect(listed(scratch.env)).toEqual(['kept.txt', 'planted.txt']);
    expect(listed()).toEqual(['kept.txt']);
    scratch.dispose();
    expect(listed(scratch.env)).toEqual([]);
  });
});
