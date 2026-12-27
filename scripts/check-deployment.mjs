#!/usr/bin/env node
// Checks over HTTP that an address serves the build in dist/, or with --served that it serves a
// whole release (of --commit, whose security headers it then expects). Repeats for --wait-s
// seconds, because a fresh deployment is not everywhere at once.
import fs from 'node:fs';
import path from 'node:path';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';

import { git } from './lib/app-builds.mjs';
import { findDeploymentProblems } from './lib/deployment-check.mjs';

const USAGE =
  'Usage: node scripts/check-deployment.mjs <url> [--served [--commit <sha>]] [--wait-s <seconds>]';
const RETRY_DELAY_MS = 5000;

function readBuild() {
  return fs
    .readdirSync('dist', { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .map((file) => ({
      content: fs.readFileSync(file),
      path: path.relative('dist', file).replaceAll(path.sep, '/')
    }));
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      commit: { type: 'string' },
      help: { type: 'boolean' },
      served: { type: 'boolean' },
      'wait-s': { default: '0', type: 'string' }
    }
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const waitSeconds = Number(values['wait-s']);
  if (positionals.length !== 1 || Number.isNaN(waitSeconds)) throw new Error(USAGE);
  if (values.commit && !values.served) throw new Error(USAGE);
  const { origin } = new URL(positionals[0]);
  const headersText = values.commit
    ? git('.', 'show', `${values.commit}:security_headers.json`)
    : fs.readFileSync('security_headers.json', 'utf-8');
  const expected = {
    commit: values.commit,
    files: values.served ? undefined : readBuild(),
    securityHeaders: JSON.parse(headersText)
  };
  const deadline = Date.now() + waitSeconds * 1000;
  const look = async () => {
    try {
      return await findDeploymentProblems(origin, expected);
    } catch (error) {
      return [`no answer (${error.cause?.message ?? error.message})`];
    }
  };
  let problems = await look();
  while (problems.length > 0 && Date.now() < deadline) {
    await wait(RETRY_DELAY_MS);
    problems = await look();
  }
  if (problems.length > 0) throw new Error(`${origin}\n${problems.join('\n')}`);
  console.log(`check-deployment: ${origin} serves what it should`);
}

try {
  await main();
} catch (error) {
  console.error(`check-deployment: ${error.message}`);
  process.exitCode = 1;
}
