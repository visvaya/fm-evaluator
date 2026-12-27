#!/usr/bin/env node
// Runs the pinned publishing tool in deploy/ and prints only what may stand in a public log: the
// id of the published version, or the redacted output of a failure.
// Usage: node scripts/run-wrangler.mjs <arguments of the tool...>, after pnpm install in deploy/
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { redactOutput, versionIdOf } from './lib/wrangler-output.mjs';

const DEPLOY_DIRECTORY = path.resolve(import.meta.dirname, '..', 'deploy');
const TOOL = path.join(DEPLOY_DIRECTORY, 'node_modules', 'wrangler', 'bin', 'wrangler.js');
const CREDENTIALS = ['CLOUDFLARE_API_TOKEN', 'CLOUDFLARE_ACCOUNT_ID'];

function main(args) {
  if (args.length === 0) throw new Error('give the arguments of the tool, for example "deploy"');
  // A missing secret arrives as an empty string.
  const missing = CREDENTIALS.filter((name) => !process.env[name]?.trim());
  if (missing.length > 0) throw new Error(`${missing.join(' and ')} not set; nothing was changed`);
  const result = spawnSync(process.execPath, [TOOL, ...args], {
    cwd: DEPLOY_DIRECTORY,
    encoding: 'utf-8',
    env: { ...process.env, CI: 'true', NO_COLOR: '1', WRANGLER_SEND_METRICS: 'false' }
  });
  const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
  if (result.status !== 0) {
    const secrets = CREDENTIALS.map((name) => process.env[name].trim());
    throw new Error(
      `the tool failed (${result.error?.message ?? result.status})\n${redactOutput(output, secrets)}`
    );
  }
  const versionId = versionIdOf(output);
  console.log(`run-wrangler: done, version ${versionId ?? 'not named by the tool'}`);
  if (versionId && process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `version_id=${versionId}\n`);
  }
}

try {
  main(process.argv.slice(2));
} catch (error) {
  console.error(`run-wrangler: ${error.message}`);
  process.exitCode = 1;
}
