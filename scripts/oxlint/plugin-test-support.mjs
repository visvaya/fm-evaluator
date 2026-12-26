// Shared test support for the local oxlint plugins.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { RuleTester } from 'oxlint/plugins-dev';
import { describe, it } from 'vitest';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

// RuleTester reserves one 6 GiB ArrayBuffer. Windows commits it against RAM and the page file, so
// on a small machine the allocation can fail: local Windows runs skip these cases unless
// FM_RULE_TESTS=1, and CI (Linux) always runs them.
export function configureRuleTester() {
  const skip =
    process.platform === 'win32' &&
    process.env.CI === undefined &&
    process.env.FM_RULE_TESTS !== '1';
  RuleTester.describe = skip ? describe.skip : describe;
  RuleTester.it = it;
}

/**
 * Lints `source` as a TypeScript file with the real oxlint binary and the project config, so a
 * plugin that stops loading after an oxlint upgrade fails a test instead of passing as a clean
 * lint. Returns the diagnostics of the given rule code.
 */
export function lintWithProjectConfig(source, ruleCode) {
  const [diagnostics] = lintInDirectories(source, [os.tmpdir()]);
  return diagnostics.filter((diagnostic) => diagnostic.code === ruleCode);
}

/**
 * Lints `source` as a file inside each of `parents` (relative to the app, or absolute), so the
 * config's directory overrides apply to it. One oxlint run covers them all, because starting it
 * costs far more than linting a file. Returns every diagnostic, per parent in the given order.
 */
export function lintInDirectories(source, parents) {
  const dirs = parents.map((parent) =>
    fs.mkdtempSync(path.join(path.resolve(appDir, parent), 'oxlint-wiring-'))
  );
  try {
    const fixtures = dirs.map((dir) => path.join(dir, 'fixture.ts'));
    fixtures.forEach((fixture) => fs.writeFileSync(fixture, source));
    const { diagnostics } = runOxlint(fixtures);
    return dirs.map((dir) =>
      diagnostics.filter((diagnostic) => diagnostic.filename.includes(path.basename(dir)))
    );
  } finally {
    dirs.forEach((dir) => fs.rmSync(dir, { force: true, recursive: true }));
  }
}

function runOxlint(files) {
  const bin = path.join(appDir, 'node_modules/oxlint/bin/oxlint');
  const config = path.join(appDir, '.oxlintrc.json');
  try {
    execFileSync(
      process.execPath,
      [bin, '-c', config, '--disable-nested-config', '-f', 'json', ...files],
      { cwd: appDir, encoding: 'utf-8' }
    );
    return { diagnostics: [] };
  } catch (error) {
    // oxlint exits with 1 when it reports findings; the JSON report is on stdout. Without a report
    // (the binary is missing or crashed) the original error says more than a JSON parse error.
    if (typeof error.stdout !== 'string' || error.stdout.trim() === '') throw error;
    return JSON.parse(error.stdout);
  }
}
