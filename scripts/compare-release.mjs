#!/usr/bin/env node
// Decides whether the build in dist/ is published over what an address serves
// (scripts/lib/deployment-rules.mjs). Sets the step output same_content; exits with 1 when the
// build must not be published or the host cannot be asked.
import fs from 'node:fs';
import { setTimeout as wait } from 'node:timers/promises';
import { parseArgs } from 'node:util';

import { ask } from './lib/deployment-check.mjs';
import { decidePublication, parseRelease } from './lib/deployment-rules.mjs';
import { RELEASE_FILE } from './lib/release-info.mjs';

const USAGE = 'Usage: node scripts/compare-release.mjs <url>';
const MAX_ATTEMPTS = 3;
const RETRY_DELAY_MS = 5000;

async function decide(local, url) {
  try {
    const { body, status } = await ask(url);
    return decidePublication(local, { status, text: Buffer.from(body).toString() });
  } catch (error) {
    return { kind: 'unknown', reason: `no answer (${error.cause?.message ?? error.message})` };
  }
}

async function main() {
  const { positionals, values } = parseArgs({
    allowPositionals: true,
    options: { help: { type: 'boolean' } }
  });
  if (values.help) {
    console.log(USAGE);
    return;
  }
  if (positionals.length !== 1) throw new Error(USAGE);
  const local = parseRelease(fs.readFileSync(`dist/${RELEASE_FILE}`, 'utf-8'));
  if (!local) throw new Error(`dist/${RELEASE_FILE} is not a valid release`);
  const url = new URL(`/${RELEASE_FILE}`, positionals[0]).href;
  let decision = await decide(local, url);
  for (let attempt = 1; decision.kind === 'unknown' && attempt < MAX_ATTEMPTS; attempt += 1) {
    await wait(RETRY_DELAY_MS);
    decision = await decide(local, url);
  }
  if (decision.kind === 'unknown' || decision.kind === 'refuse') throw new Error(decision.reason);
  console.log(`compare-release: ${decision.kind}: ${decision.reason}`);
  if (process.env.GITHUB_OUTPUT) {
    fs.appendFileSync(process.env.GITHUB_OUTPUT, `same_content=${decision.kind === 'same'}\n`);
  }
}

try {
  await main();
} catch (error) {
  console.error(`compare-release: ${error.message}`);
  process.exitCode = 1;
}
