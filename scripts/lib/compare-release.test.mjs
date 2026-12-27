import { execFile } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { afterEach, beforeEach, expect, it } from 'vitest';

const SCRIPT = path.resolve(import.meta.dirname, '..', 'compare-release.mjs');
const local = { commit: 'c1', contentId: 'new', version: '0.2.0' };

let directory;
let server;

beforeEach(() => {
  directory = mkdtempSync(path.join(tmpdir(), 'compare-release-'));
  mkdirSync(path.join(directory, 'dist'));
  writeFileSync(path.join(directory, 'dist', 'release.json'), JSON.stringify(local));
  writeFileSync(path.join(directory, 'output'), '');
});

afterEach(() => {
  server.close();
  rmSync(directory, { recursive: true });
});

async function compareWith(served) {
  server = createServer((_request, response) => {
    response.end(JSON.stringify({ ...local, ...served }));
  });
  await new Promise((resolve) => {
    server.listen(0, '127.0.0.1', resolve);
  });
  const url = `http://127.0.0.1:${server.address().port}`;
  const env = { ...process.env, GITHUB_OUTPUT: path.join(directory, 'output') };
  const exitCode = await new Promise((resolve) => {
    execFile(process.execPath, [SCRIPT, url], { cwd: directory, env }, (error) => {
      resolve(error?.code ?? 0);
    });
  });
  return { exitCode, output: readFileSync(env.GITHUB_OUTPUT, 'utf-8') };
}

it.each([
  ['this very commit', {}, 'same_content=true\nsame_commit=true\n', 0],
  ['the same content', { commit: 'c0' }, 'same_content=true\nsame_commit=false\n', 0],
  [
    'an older app',
    { contentId: 'old', version: '0.1.0' },
    'same_content=false\nsame_commit=false\n',
    0
  ],
  ['another app of the same version', { contentId: 'old' }, '', 1]
])('tells the workflow that %s is served', async (_case, served, output, exitCode) => {
  expect(await compareWith(served)).toEqual({ exitCode, output });
});
