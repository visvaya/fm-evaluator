import { execFileSync, spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { inflateRawSync } from 'node:zlib';

import { afterAll, beforeAll, describe, expect, it } from 'vitest';

const SCRIPT = fileURLToPath(new URL('extract-report-data.mjs', import.meta.url));
const require = createRequire(import.meta.url);

// The unpacked entries of a zip, read through its central directory.
function zipText(zip) {
  const end = zip.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  let offset = zip.readUInt32LE(end + 16);
  let text = '';
  for (let entry = 0; entry < zip.readUInt16LE(end + 10); entry += 1) {
    const local = zip.readUInt32LE(offset + 42);
    const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
    const data = zip.subarray(start, start + zip.readUInt32LE(offset + 20));
    text += (zip.readUInt16LE(offset + 10) === 0 ? data : inflateRawSync(data)).toString();
    offset +=
      46 +
      zip.readUInt16LE(offset + 28) +
      zip.readUInt16LE(offset + 30) +
      zip.readUInt16LE(offset + 32);
  }
  return text;
}

const run = (...args) => spawnSync(process.execPath, [SCRIPT, ...args], { encoding: 'utf8' });

describe('extract-report-data', () => {
  let directory;

  beforeAll(() => {
    directory = mkdtempSync(path.join(tmpdir(), 'report-data-'));
  });
  afterAll(() => rmSync(directory, { recursive: true, force: true }));

  // A real report, so that a Playwright upgrade that stores the data elsewhere fails here.
  it('extracts the data of a real HTML report, with what a test printed', () => {
    const token = `planted-${process.pid}-${Date.now()}`;
    writeFileSync(
      path.join(directory, 'playwright.config.cjs'),
      "module.exports = { testDir: __dirname, reporter: [['html', { outputFolder: 'report', open: 'never' }]] };\n"
    );
    writeFileSync(
      path.join(directory, 'print.spec.cjs'),
      `const { test } = require(${JSON.stringify(require.resolve('@playwright/test'))});\n` +
        `test('prints', () => console.log(${JSON.stringify(token)}));\n`
    );
    execFileSync(
      process.execPath,
      [require.resolve('@playwright/test/cli'), 'test', '--config', directory],
      { cwd: directory, stdio: 'pipe' }
    );
    const html = path.join(directory, 'report', 'index.html');
    const output = path.join(directory, 'data.zip');

    expect(readFileSync(html, 'utf8')).not.toContain(token);
    expect(run(html, output).status).toBe(0);
    expect(zipText(readFileSync(output))).toContain(token);
  }, 60000);

  it('fails when the page holds no report data', () => {
    const html = path.join(directory, 'empty.html');
    writeFileSync(html, '<template id="playwrightReportBase64"></template>');

    const result = run(html, path.join(directory, 'none.zip'));

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('No report data');
  });

  it('fails without both paths', () => {
    expect(run().status).not.toBe(0);
  });
});
