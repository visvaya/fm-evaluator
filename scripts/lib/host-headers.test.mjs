import { describe, expect, it } from 'vitest';

import { generateHostHeaders } from './host-headers.mjs';

const HEADERS = {
  'Cross-Origin-Opener-Policy': 'same-origin',
  'Content-Security-Policy': "default-src 'self'; form-action 'none'",
  'X-Frame-Options': 'DENY'
};

describe('generateHostHeaders', () => {
  it('writes one rule for every path with each security header and X-Robots-Tag: noindex', () => {
    expect(generateHostHeaders(HEADERS)).toBe(
      [
        '/*',
        '  Cross-Origin-Opener-Policy: same-origin',
        "  Content-Security-Policy: default-src 'self'; form-action 'none'",
        '  X-Frame-Options: DENY',
        '  X-Robots-Tag: noindex',
        ''
      ].join('\n')
    );
  });

  it('throws, naming the header, when a line would exceed the host limit of 2000 characters', () => {
    const name = 'Content-Security-Policy';
    const prefix = `  ${name}: `.length;

    expect(() => generateHostHeaders({ [name]: 'a'.repeat(2001 - prefix) })).toThrow(name);
    expect(() => generateHostHeaders({ [name]: 'a'.repeat(2000 - prefix) })).not.toThrow();
  });

  it.each([
    ['name', { 'X-Bad\nName': 'value' }, 'X-Bad'],
    ['name', { 'X-Bad\rName': 'value' }, 'X-Bad'],
    ['value', { 'X-Frame-Options': 'DENY\nX-Injected: 1' }, 'X-Frame-Options'],
    ['value', { 'X-Frame-Options': 'DENY\r\nX-Injected: 1' }, 'X-Frame-Options']
  ])('throws when a header %s contains a line break', (_kind, headers, headerName) => {
    expect(() => generateHostHeaders(headers)).toThrow(headerName);
  });
});
