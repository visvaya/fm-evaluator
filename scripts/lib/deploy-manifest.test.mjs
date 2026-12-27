import { readdirSync, readFileSync } from 'node:fs';

import { expect, it } from 'vitest';

const readManifest = (path) =>
  JSON.parse(readFileSync(new URL(`../../${path}`, import.meta.url), 'utf8'));

// The weekly freshness check reads only the root manifest, so raising the root alone would leave
// the deployment tool behind unnoticed.
it('keeps the Node floor and the pnpm of the deployment tool equal to the root', () => {
  const root = readManifest('package.json');
  const deploy = readManifest('deploy/package.json');
  expect(deploy.engines.node).toBe(root.engines.node);
  expect(deploy.packageManager).toBe(root.packageManager);
});

// Unpacked over the checkout, an artifact could replace the scripts that later run with a token.
it('unpacks every downloaded artifact outside the checkout', () => {
  const directory = new URL('../../.github/workflows/', import.meta.url);
  const downloads = readdirSync(directory)
    .map((name) => readFileSync(new URL(name, directory), 'utf8'))
    .flatMap((text) => text.split(/^ {6}- /m))
    .filter((step) => step.includes('uses: actions/download-artifact@'));

  expect(downloads.length).toBeGreaterThan(0);
  for (const step of downloads) expect(step).toMatch(/^ {10}path: \$\{\{ runner\.temp \}\}\//m);
});
