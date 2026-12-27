import { expect, it } from 'vitest';

import packageJson from '../../package.json' with { type: 'json' };

import { BUILD_SCRIPT } from './app-builds.mjs';

it('builds the app the way package.json does', () => {
  expect(packageJson.scripts.build).toBe(BUILD_SCRIPT);
});
