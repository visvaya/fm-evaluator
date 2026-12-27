import { readFileSync } from 'node:fs';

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
