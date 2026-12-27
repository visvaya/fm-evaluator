#!/usr/bin/env node
// Checks over HTTP that an address serves the build in dist/, file by file. With --same-content the
// served release may come from another commit; with --restored it is the release of that commit,
// checked without its files but with the security headers of that commit. Repeats for --wait-s
// seconds, because a fresh deployment is not everywhere at once.
import fs from 'node:fs';
import path from 'node:path';
import { parseArgs } from 'node:util';

import { git } from './lib/app-builds.mjs';
import { findDeploymentProblems, lookUntil } from './lib/deployment-check.mjs';
import { parseRelease } from './lib/deployment-rules.mjs';
import { RELEASE_FILE } from './lib/release-info.mjs';

const USAGE =
  'Usage: node scripts/check-deployment.mjs <url> [--same-content | --restored <commit>] [--wait-s <seconds>]';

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

function expectedBuild(isSameContent) {
  const files = readBuild();
  const release = parseRelease(fs.readFileSync(`dist/${RELEASE_FILE}`, 'utf-8'));
  if (!release) throw new Error(`dist/${RELEASE_FILE} is not a valid release`);
  const { commit, ...content } = release;
  return { files, release: isSameContent ? content : { commit, ...content } };
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: {
      help: { type: 'boolean' },
      restored: { type: 'string' },
      'same-content': { type: 'boolean' },
      'wait-s': { default: '0', type: 'string' }
    }
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  const waitSeconds = Number(values['wait-s']);
  if (positionals.length !== 1 || Number.isNaN(waitSeconds)) throw new Error(USAGE);
  const { restored, 'same-content': isSameContent } = values;
  if (restored === '' || (restored && isSameContent)) throw new Error(USAGE);
  const { origin } = new URL(positionals[0]);
  const headersText = restored
    ? git('.', 'show', `${restored}:security_headers.json`)
    : fs.readFileSync('security_headers.json', 'utf-8');
  const expected = {
    ...(restored ? { release: { commit: restored } } : expectedBuild(isSameContent)),
    securityHeaders: JSON.parse(headersText)
  };
  const look = async () => {
    try {
      return await findDeploymentProblems(origin, expected);
    } catch (error) {
      return [`no answer (${error.cause?.message ?? error.message})`];
    }
  };
  const problems = await lookUntil(look, (found) => found.length === 0, {
    waitMs: waitSeconds * 1000
  });
  if (problems.length > 0) throw new Error(`${origin}\n${problems.join('\n')}`);
  console.log(`check-deployment: ${origin} serves what it should`);
}

try {
  await main();
} catch (error) {
  console.error(`check-deployment: ${error.message}`);
  process.exitCode = 1;
}
