import { describe, expect, it } from 'vitest';

import { decidePublication, parseRelease } from './deployment-rules.mjs';

const local = { contentId: 'new', version: '0.10.0' };
const answer = (release, status = 200) => ({
  status,
  text: JSON.stringify({ commit: 'c', contentId: 'old', version: '0.9.0', ...release })
});

describe('decidePublication', () => {
  it.each([
    ['nothing is published yet', { status: 404, text: 'Not found' }, 'publish'],
    ['the served version is lower, by number', answer({}), 'publish'],
    ['the content is the same', answer({ contentId: 'new', version: '0.11.0' }), 'same'],
    ['the version is the served one', answer({ version: '0.10.0' }), 'refuse'],
    ['the served version is higher', answer({ version: '0.11.0' }), 'refuse'],
    ['the host fails', answer({}, 503), 'unknown'],
    ['the answer is a page', { status: 200, text: '<!doctype html>' }, 'unknown'],
    ['a field is missing', answer({ contentId: undefined }), 'unknown']
  ])('when %s', (_case, served, kind) => {
    expect(decidePublication(local, served).kind).toBe(kind);
  });
});

describe('parseRelease', () => {
  it.each(['null', '[]', '{"version":"1"}', ''])('refuses %s', (text) => {
    expect(parseRelease(text)).toBeNull();
  });
});
