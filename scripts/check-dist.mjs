#!/usr/bin/env node
// Guards the production build: dist/ may contain only Vite output (index.html, assets/,
// _headers, release.json) and files copied from public/, every licence text ships
// (scripts/lib/license-texts.mjs), dist/_headers matches security_headers.json,
// dist/release.json is what scripts/lib/release-info.mjs gives for the final files, the
// package version and the commit it names, and the service worker must carry the generated
// precache manifest whose entries all exist in dist/ and whose version covers the final
// files. It also enforces the JS bundle budget (scripts/lib/bundle-budget.mjs) and prints
// the measured sizes on every run.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { BUNDLE_BUDGET, evaluateBundleBudget, formatKiB } from './lib/bundle-budget.mjs';
import { generateHostHeaders, HOST_HEADERS_FILE } from './lib/host-headers.mjs';
import { findLicenseProblems, GENERATED_LICENSES } from './lib/license-texts.mjs';
import { RELEASE_FILE, renderReleaseFile } from './lib/release-info.mjs';
import { buildPrecacheManifest, readPrecacheManifest } from './lib/sw-precache.mjs';

const appDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const distDir = path.join(appDir, 'dist');
const publicDir = path.join(appDir, 'public');
const VITE_OUTPUT = new Set([
  'index.html',
  'assets',
  GENERATED_LICENSES,
  HOST_HEADERS_FILE,
  RELEASE_FILE
]);

function listFiles(dir, prefix = '') {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const relative = prefix ? `${prefix}/${entry.name}` : entry.name;
    return entry.isDirectory() ? listFiles(path.join(dir, entry.name), relative) : [relative];
  });
}

function readDistFiles(files) {
  return files.map((file) => ({
    content: fs.readFileSync(path.join(distDir, file)),
    path: file
  }));
}

function findUnexpectedFiles(files) {
  const publicFiles = new Set(listFiles(publicDir));
  return files.filter((file) => !VITE_OUTPUT.has(file.split('/')[0]) && !publicFiles.has(file));
}

function findMissingPrecacheEntries() {
  const source = fs.readFileSync(path.join(distDir, 'service-worker.js'), 'utf-8');
  const { coreAssets, vendorAssets } = readPrecacheManifest(source);
  return [...coreAssets, ...vendorAssets].filter((url) => {
    const file = url === '/' ? 'index.html' : url.replace(/^\//, '');
    return !fs.existsSync(path.join(distDir, file));
  });
}

function findStaleVersionProblem(distFiles) {
  const source = fs.readFileSync(path.join(distDir, 'service-worker.js'), 'utf-8');
  return buildPrecacheManifest(distFiles).version === readPrecacheManifest(source).version
    ? null
    : 'service worker version does not cover the final files in dist/';
}

function readReleaseCommit(source) {
  try {
    const parsed = JSON.parse(source);
    return typeof parsed?.commit === 'string' ? parsed.commit : null;
  } catch {
    return null;
  }
}

function findReleaseProblem(distFiles) {
  const releasePath = path.join(distDir, RELEASE_FILE);
  if (!fs.existsSync(releasePath)) return `${RELEASE_FILE} is missing from dist/`;
  const actual = fs.readFileSync(releasePath, 'utf-8');
  const commit = readReleaseCommit(actual);
  if (commit === null) return `${RELEASE_FILE} is not valid JSON with a commit`;
  const { version } = JSON.parse(fs.readFileSync(path.join(appDir, 'package.json'), 'utf-8'));
  let expected;
  try {
    expected = renderReleaseFile({ commit, files: distFiles, version });
  } catch (error) {
    return `${RELEASE_FILE} is invalid: ${error.message}`;
  }
  return actual === expected
    ? null
    : `${RELEASE_FILE} does not match the final files, package version and commit; rebuild before checking`;
}

function findHostHeadersProblem() {
  const headersPath = path.join(distDir, HOST_HEADERS_FILE);
  if (!fs.existsSync(headersPath)) {
    return `${HOST_HEADERS_FILE} is missing from dist/`;
  }
  const securityHeaders = JSON.parse(
    fs.readFileSync(path.join(appDir, 'security_headers.json'), 'utf-8')
  );
  const expected = generateHostHeaders(securityHeaders);
  const actual = fs.readFileSync(headersPath, 'utf-8');
  return actual === expected
    ? null
    : `${HOST_HEADERS_FILE} does not match security_headers.json; rebuild before checking`;
}

function listJsChunks() {
  const assetsDir = path.join(distDir, 'assets');
  if (!fs.existsSync(assetsDir)) return [];
  return fs
    .readdirSync(assetsDir)
    .filter((name) => name.endsWith('.js'))
    .map((name) => ({ name, bytes: fs.statSync(path.join(assetsDir, name)).size }));
}

function describeViolation(violation) {
  const size = `${formatKiB(violation.bytes)} > ${formatKiB(violation.limitBytes)}`;
  return violation.kind === 'total'
    ? `check:dist: total dist/assets/*.js over budget: ${size}`
    : `check:dist: largest chunk ${violation.name} over budget: ${size}`;
}

function checkBundleBudget() {
  const { totalBytes, largest, violations } = evaluateBundleBudget({
    chunks: listJsChunks(),
    budget: BUNDLE_BUDGET
  });
  console.log(
    `check:dist: JS total ${formatKiB(totalBytes)} (limit ${formatKiB(BUNDLE_BUDGET.totalJsBytesMax)}); ` +
      `largest ${largest ? `${largest.name} ${formatKiB(largest.bytes)}` : 'none'} ` +
      `(limit ${formatKiB(BUNDLE_BUDGET.largestChunkBytesMax)}).`
  );
  violations.forEach((violation) => console.error(describeViolation(violation)));
  return violations;
}

function main() {
  if (!fs.existsSync(distDir)) {
    console.error('check:dist: dist/ does not exist; run `pnpm run build` first.');
    return 1;
  }
  const files = listFiles(distDir);
  const distFiles = readDistFiles(files);
  const unexpected = findUnexpectedFiles(files);
  const missing = findMissingPrecacheEntries();
  unexpected.forEach((file) => console.error(`check:dist: not allowed in dist/: ${file}`));
  missing.forEach((url) => console.error(`check:dist: precache entry missing from dist/: ${url}`));
  const licenseProblems = findLicenseProblems(files, (file) =>
    fs.readFileSync(path.join(distDir, file), 'utf-8')
  );
  licenseProblems.forEach((problem) => console.error(`check:dist: ${problem}`));
  const generatedFileProblems = [
    findHostHeadersProblem(),
    findStaleVersionProblem(distFiles),
    findReleaseProblem(distFiles)
  ].filter(Boolean);
  generatedFileProblems.forEach((problem) => console.error(`check:dist: ${problem}`));
  const budgetViolations = checkBundleBudget();
  const failures = [unexpected, missing, licenseProblems, generatedFileProblems, budgetViolations];
  if (failures.some((list) => list.length > 0)) return 1;
  console.log(
    'check:dist: dist/ contains only allowed files; all precache entries present; service worker version covers the final files; _headers matches security_headers.json; release.json matches the final files; bundle within budget.'
  );
  return 0;
}

process.exitCode = main();
