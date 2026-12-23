#!/usr/bin/env node
// Plants one violation per gate and requires that gate to fail on it: a gate that has never failed
// may be checking nothing.
// Usage: node scripts/gate-canaries.mjs
// Exit codes: 0 every gate caught its canary; 1 a gate passed, failed for another reason or already
// fails on the clean tree, or the working tree is not clean.
// Needs a clean working tree and gitleaks on PATH (or its path in GITLEAKS_BIN).
//
// Without a canary, with the reason:
// - jscpd: .jscpd.json allows 2% duplication, so a small clone passes by design (add at threshold 0).
// - sri:check, validate:configs:check, suppressions growth: they judge changes to existing files.
// - coverage floors, build, check:dist, E2E: each costs a full suite or build run.
// - audit:prod, dependency review: they read the advisory database, not the tree.
// - ShellCheck, actionlint, zizmor, hadolint, Semgrep: CI downloads the tools inside ci.yml.
import { execFileSync, spawn } from 'node:child_process';
import { rmSync, writeFileSync } from 'node:fs';

import { canaries } from './lib/canary-list.mjs';

const CANARIES = canaries(process.env.GITLEAKS_BIN || 'gitleaks');

// oxlint-disable-next-line sonarjs/no-os-command-from-path -- git comes from PATH, as in every script here
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });

let interrupted = false;
let child;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    interrupted = true;
    // The whole process group: pnpm starts the tool as its own child.
    if (child?.pid === undefined) return;
    try {
      process.kill(-child.pid, 'SIGTERM');
    } catch (error) {
      // The group ended between the check and the signal.
      if (error.code !== 'ESRCH') throw error;
    }
  });
}

const execute = ([file, ...args]) =>
  new Promise((resolve) => {
    let output = '';
    const collect = (chunk) => {
      output += chunk;
    };
    child = spawn(file, args, {
      detached: true,
      env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' }
    });
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', (error) => resolve({ code: 1, output: error.message }));
    child.on('close', (code) => {
      child = undefined;
      resolve({ code, output });
    });
  });

/** Plants the files, runs the gate and removes them again; returns what is wrong, if anything. */
const tryCanary = async ({ command, plant, expect, unnamed = false, stage = false }) => {
  const planted = [];
  try {
    for (const [file, content] of Object.entries(plant)) {
      // 'wx' refuses to overwrite a file that happens to carry the canary's name.
      writeFileSync(file, content, { flag: 'wx' });
      planted.push(file);
    }
    if (stage) git('add', '--', ...planted);
    const { code, output } = await execute(command);
    if (code === 0) return `the gate passed\n${output}`;
    const wanted = [...(unnamed ? [] : Object.keys(plant)), ...expect];
    const missing = wanted.filter((text) => !output.includes(text));
    return missing.length === 0 ? undefined : `failed without ${missing.join(', ')}\n${output}`;
  } finally {
    try {
      if (stage && planted.length > 0) git('reset', '--quiet', '--', ...planted);
    } finally {
      for (const file of planted) rmSync(file);
    }
  }
};

const failingOnCleanTree = async () => {
  const commands = CANARIES.filter(({ cleanRun = true }) => cleanRun).map(({ command }) => command);
  const unique = new Map(commands.map((command) => [command.join(' '), command]));
  for (const [label, command] of unique) {
    if (interrupted) return 'interrupted';
    const { code, output } = await execute(command);
    if (code !== 0) return `${label} already fails on the clean tree\n${output}`;
  }
  return undefined;
};

const main = async () => {
  if (git('status', '--porcelain') !== '') {
    console.error('gate-canaries: the working tree is not clean; commit or remove the changes.');
    return 1;
  }
  const broken = await failingOnCleanTree();
  if (broken !== undefined) {
    console.error(`gate-canaries: ${broken}`);
    return 1;
  }
  let failures = 0;
  for (const canary of CANARIES) {
    if (interrupted) break;
    const problem = await tryCanary(canary);
    console.log(`${problem === undefined ? 'caught' : 'MISSED'}  ${canary.gate}`);
    if (problem !== undefined) {
      failures += 1;
      console.error(problem);
    }
  }
  if (git('status', '--porcelain') !== '') {
    console.error('gate-canaries: the run left the working tree changed.');
    return 1;
  }
  return failures === 0 && !interrupted ? 0 : 1;
};

process.exitCode = await main();
