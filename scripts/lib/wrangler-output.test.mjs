import { execFileSync } from 'node:child_process';

import { describe, expect, it } from 'vitest';

import { redactOutput, versionIdOf } from './wrangler-output.mjs';

const VERSION_ID = '0f3c1a2b-1111-2222-3333-444455556666';

describe('versionIdOf', () => {
  it('reads the published version', () => {
    expect(versionIdOf(`Uploaded\nCurrent Version ID: ${VERSION_ID}\n`)).toBe(VERSION_ID);
  });

  it('gives null when the output names none', () => {
    expect(versionIdOf('Uploaded')).toBeNull();
  });
});

describe('redactOutput', () => {
  it('removes secrets, account ids and e-mail addresses and keeps the version', () => {
    const account = 'ab12'.repeat(8);
    const output = `token-value for ${account} (someone@example.com), again token-value: ${VERSION_ID}`;

    expect(redactOutput(output, ['token-value'])).toBe(
      `[redacted] for [redacted id] [redacted] again [redacted]: ${VERSION_ID}`
    );
  });
});

describe('run-wrangler', () => {
  it('stops on an empty secret and names it', () => {
    const env = { ...process.env, CLOUDFLARE_ACCOUNT_ID: 'x', CLOUDFLARE_API_TOKEN: '' };

    expect(() =>
      execFileSync(process.execPath, ['scripts/run-wrangler.mjs', 'deploy'], { env, stdio: 'pipe' })
    ).toThrow('CLOUDFLARE_API_TOKEN not set');
  });
});
