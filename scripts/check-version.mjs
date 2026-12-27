#!/usr/bin/env node
// Checks the version of a change: one that ships a different app moves `version` in package.json
// by the step its title names, any other leaves it. Builds the base and HEAD to decide.
import { parseArgs } from 'node:util';

import { appChanges, git, packageAt } from './lib/app-builds.mjs';
import { findVersionProblem } from './lib/version-rules.mjs';

const USAGE =
  'Usage: node scripts/check-version.mjs --base <commit> --title "<pull request title>"';

function main() {
  const { values } = parseArgs({
    options: { base: { type: 'string' }, help: { type: 'boolean' }, title: { type: 'string' } }
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const { base, title } = values;
  if (!base || !title) throw new Error('--base and --title are required');
  const root = git('.', 'rev-parse', '--show-toplevel').trim();
  const head = packageAt(root, 'HEAD').version;
  const problem = findVersionProblem({
    appChanged: appChanges(root, base, 'HEAD'),
    base: packageAt(root, base).version,
    head,
    title
  });
  if (problem) throw new Error(problem);
  console.log(`check-version: ${head}, as it should be`);
}

try {
  main();
} catch (error) {
  console.error(`check-version: ${error.message}\n${USAGE}`);
  process.exitCode = 1;
}
