import { describe, expect, it } from 'vitest';

import { computeContentId, RELEASE_FILE, renderReleaseFile } from './release-info.mjs';

const COMMIT = '0123456789abcdef0123456789abcdef01234567';
const FILES = [
  { content: '<html></html>', path: 'index.html' },
  { content: 'console.log(1)', path: 'assets/index-abc123.js' },
  { content: '/*\n  X-Robots-Tag: noindex\n', path: '_headers' },
  { content: 'const SW_VERSION = "x";', path: 'service-worker.js' }
];

const releaseFiles = (content) => [...FILES, { content, path: RELEASE_FILE }];

describe('computeContentId', () => {
  it('is a SHA-256 hex digest', () => {
    expect(computeContentId(FILES)).toMatch(/^[0-9a-f]{64}$/);
  });

  it('stays stable for the same paths and contents', () => {
    // The framing below the digest is part of the release contract with the host.
    expect(computeContentId(FILES)).toBe(
      'a4ecd55f21f3205ea7457632e6dad0c20b99e61cd5cdae324ce2f80d2e2461c4'
    );
  });

  it('covers every final file including the service worker and _headers', () => {
    const base = computeContentId(FILES);

    expect(computeContentId(FILES.filter((file) => file.path !== 'service-worker.js'))).not.toBe(
      base
    );
    expect(computeContentId(FILES.filter((file) => file.path !== '_headers'))).not.toBe(base);
    expect(
      computeContentId(
        FILES.map((file) => (file.path === 'service-worker.js' ? { ...file, content: 'y' } : file))
      )
    ).not.toBe(base);
  });

  it('ignores the order in which the files are listed', () => {
    expect(computeContentId(FILES.toReversed())).toBe(computeContentId(FILES));
    expect(computeContentId([FILES[2], FILES[0], FILES[3], FILES[1]])).toBe(
      computeContentId(FILES)
    );
  });

  it('changes when a file is renamed even if its content stays the same', () => {
    const renamed = FILES.map((file) =>
      file.path === 'index.html' ? { content: file.content, path: 'home.html' } : file
    );

    expect(computeContentId(renamed)).not.toBe(computeContentId(FILES));
  });

  it('leaves out release.json itself', () => {
    expect(computeContentId(releaseFiles('{"version":"0.1.0"}'))).toBe(computeContentId(FILES));
    expect(computeContentId(releaseFiles('{"version":"9.9.9"}'))).toBe(computeContentId(FILES));
  });
});

describe('renderReleaseFile', () => {
  it('writes version, commit and contentId as JSON ending with a newline', () => {
    const text = renderReleaseFile({ commit: COMMIT, files: FILES, version: '0.1.0' });
    const parsed = JSON.parse(text);

    expect(text.endsWith('\n')).toBe(true);
    expect(text).toBe(`${JSON.stringify(parsed, null, 2)}\n`);
    expect(Object.keys(parsed)).toEqual(['version', 'commit', 'contentId']);
    expect(parsed).toEqual({
      commit: COMMIT,
      contentId: computeContentId(FILES),
      version: '0.1.0'
    });
  });

  it('accepts multi-digit version numbers', () => {
    expect(() =>
      renderReleaseFile({ commit: COMMIT, files: FILES, version: '12.34.567' })
    ).not.toThrow();
  });

  it.each([
    ['a short commit', { commit: 'abc123' }],
    ['an uppercase commit', { commit: 'A'.repeat(40) }],
    ['a commit that is too long', { commit: 'a'.repeat(41) }],
    ['a commit with a non-hex character', { commit: 'g'.repeat(40) }]
  ])('rejects %s and names the bad value', (_case, { commit }) => {
    expect(() => renderReleaseFile({ commit, files: FILES, version: '0.1.0' })).toThrow(commit);
  });

  it.each(['0.1', 'v0.1.0', '0.1.0-beta', '0.1.0.0', ''])(
    'rejects the version %j and names the bad value',
    (version) => {
      expect(() => renderReleaseFile({ commit: COMMIT, files: FILES, version })).toThrow(version);
    }
  );
});
