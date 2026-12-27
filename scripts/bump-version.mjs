#!/usr/bin/env node
// Sets `version` in package.json for a pull request: the next version after the base's when the
// committed change ships a different app, the base's otherwise. check-version.mjs checks it in CI.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { appChanges, git, packageAt } from './lib/app-builds.mjs';
import { nextVersion, withVersion } from './lib/version-rules.mjs';

const USAGE = 'Usage: pnpm run version:bump "<pull request title>" [--base <ref>]';

// An earlier run's own edit may stay; anything else uncommitted would be missing from the build.
function assertCommitted(root, packageText) {
  // Untracked files count too, whatever the user's git settings. Each line is two status letters,
  // a space and the path.
  const changed = git(root, 'status', '--porcelain', '--untracked-files=normal')
    .split('\n')
    .filter(Boolean);
  const committedText = git(root, 'show', 'HEAD:package.json');
  const onlyVersionDiffers = withVersion(packageText, '') === withVersion(committedText, '');
  if (changed.some((line) => line.slice(3) !== 'package.json') || !onlyVersionDiffers) {
    throw new Error('commit the change first: the version follows what HEAD builds');
  }
}

function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { base: { default: 'origin/main', type: 'string' }, help: { type: 'boolean' } }
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const [title] = positionals;
  if (!title || positionals.length > 1) throw new Error('give one title, in quotes');
  const root = git('.', 'rev-parse', '--show-toplevel').trim();
  const packageFile = path.join(root, 'package.json');
  const packageText = fs.readFileSync(packageFile, 'utf-8');
  assertCommitted(root, packageText);
  const fork = git(root, 'merge-base', values.base, 'HEAD').trim();
  const base = packageAt(root, fork).version;
  // Computed before the builds, so that a wrong title fails at once.
  const next = nextVersion(base, title);
  const version = appChanges(root, fork, 'HEAD') ? next : base;
  fs.writeFileSync(packageFile, withVersion(packageText, version));
  console.log(`version:bump: ${base} on the base, ${version} here`);
}

try {
  main();
} catch (error) {
  console.error(`version:bump: ${error.message}\n${USAGE}`);
  process.exitCode = 1;
}
