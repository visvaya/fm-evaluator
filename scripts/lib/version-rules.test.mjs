import { describe, expect, it } from 'vitest';

import { findVersionProblem, nextVersion, withVersion } from './version-rules.mjs';

const packageText = (version) =>
  `{\n  "volta": {\n    "version": "9.9.9"\n  },\n  "version": "${version}",\n  "x":  1\n}\n`;

describe('nextVersion', () => {
  it.each([
    ['0.1.4', 'feat(ui): add a mode', '0.2.0'],
    ['0.1.4', 'fix: keep the name (#12)', '0.1.5'],
    ['0.1.9', 'build(deps): bump react from 19.0.0 to 19.0.1', '0.1.10'],
    ['0.1.4', 'feat(api)!: drop the old format', '0.2.0'],
    ['0.1.4', 'fix!: drop the old format', '0.2.0'],
    ['1.2.3', 'fix!: drop the old format', '2.0.0'],
    ['1.2.3', 'feat: add a mode', '1.3.0']
  ])('moves %s by "%s" to %s', (version, title, expected) => {
    expect(nextVersion(version, title)).toBe(expected);
  });

  it.each(['Add a mode', 'feat add a mode', 'feat:', ''])('rejects the title "%s"', (title) => {
    expect(() => nextVersion('0.1.0', title)).toThrow('not a Conventional Commits title');
  });

  it.each(['1.2', 'v1.2.3', '1.2.3-beta', ''])('rejects the version "%s"', (version) => {
    expect(() => nextVersion(version, 'fix: a name')).toThrow('not an x.y.z version');
  });
});

describe('withVersion', () => {
  it('changes only the top-level version', () => {
    expect(withVersion(packageText('0.1.0'), '0.2.0')).toBe(packageText('0.2.0'));
  });

  it('refuses a text without the field', () => {
    expect(() => withVersion('{\n  "name": "app"\n}\n', '0.2.0')).toThrow('no "version" line');
  });
});

describe('findVersionProblem', () => {
  const change = { appChanged: true, base: '0.1.0', head: '0.2.0', title: 'feat: add a mode' };

  it('accepts the next version for a changed app and the same for an unchanged one', () => {
    expect(findVersionProblem(change)).toBeNull();
    expect(findVersionProblem({ ...change, appChanged: false, head: '0.1.0' })).toBeNull();
  });

  it.each(['0.1.0', '0.1.1', '0.3.0', 'abc'])('reports %s for a changed app', (head) => {
    const problem = findVersionProblem({ ...change, head });

    expect(problem).toContain(`must say 0.2.0 (base 0.1.0), not ${head}`);
    // The bump starts from the merge base, so alone it cannot follow a main that moved on.
    expect(problem).toContain(
      'fetch and merge origin/main, run pnpm install and pnpm run version:bump'
    );
  });

  it('reports a raised version of an unchanged app', () => {
    expect(findVersionProblem({ ...change, appChanged: false })).toContain(
      'did not change, so package.json must say 0.1.0'
    );
  });
});
