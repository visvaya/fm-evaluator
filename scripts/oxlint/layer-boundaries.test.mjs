import { beforeAll, describe, expect, it } from 'vitest';

import { lintInDirectories } from './plugin-test-support.mjs';

// One violation of each layer rule. A directory dropped from the override, or a rule that stops
// applying after an oxlint upgrade, leaves the finding out and fails the test.
const FIXTURE = `import { createRoot } from 'react-dom/client';
export const leak = () => [createRoot, window.innerWidth, Date.now()];
`;

const LOGIC_DIRS = [
  'src/computing',
  'src/parsing',
  'src/processing',
  'src/mapping',
  'src/schema',
  'src/data'
];

const RULES = [
  'eslint(no-restricted-imports)',
  'eslint(no-restricted-globals)',
  'eslint(no-restricted-properties)'
];

const OUTSIDE_DIR = 'src/components';

// The layer rules reported for the fixture placed in each of `dirs`, from one oxlint run.
const layerRulesIn = (dirs) =>
  new Map(
    lintInDirectories(FIXTURE, dirs).map((diagnostics, index) => {
      const codes = new Set(diagnostics.map((diagnostic) => diagnostic.code));
      return [dirs[index], RULES.filter((rule) => codes.has(rule))];
    })
  );

describe('layer boundary overrides', () => {
  let found;

  beforeAll(() => {
    found = layerRulesIn([...LOGIC_DIRS, OUTSIDE_DIR]);
  }, 60_000);

  it.each(LOGIC_DIRS)('apply the layer rules in %s', (dir) => {
    expect(found.get(dir)).toEqual(RULES);
  });

  it('do not apply outside the logic layers', () => {
    expect(found.get(OUTSIDE_DIR)).toEqual([]);
  });
});
