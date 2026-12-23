/* oxlint-disable fp/no-mutation, fp/no-mutating-methods -- the guard replaces the console methods and collects what they receive */
// Fails a test on console.error or console.warn that it did not expect. A test that expects the
// output replaces the method with a spy (vi.spyOn(console, 'warn').mockImplementation(...)).
import { format } from 'node:util';

import { afterAll, afterEach } from 'vitest';

import en from './public/i18n/messages/en.json' with { type: 'json' };

const unexpected: string[] = [];
const catalog: Record<string, Record<string, unknown>> = en;

// Two warnings come from how unit tests are set up, not from the code under test:
// the processor module reports on import that the legacy mapping globals are absent, and no message
// catalog is loaded, so t() warns for every key. A key that en.json lacks still counts: it would be
// missing in the running app too.
const NO_LEGACY_GLOBALS = '[DataProcessor] New mapping system modules not loaded yet:';

const isTestSetupOutput = (text: string): boolean => {
  if (text.startsWith(NO_LEGACY_GLOBALS)) return true;
  const match = /^\[i18n\] Missing translation: (\w+)\.([\w.]+)$/.exec(text);
  const [, category = '', key = ''] = match ?? [];
  return match !== null && Object.hasOwn(catalog[category] ?? {}, key);
};

const collect =
  (method: 'error' | 'warn') =>
  (...args: unknown[]): void => {
    const text = format(...args);
    if (method === 'warn' && isTestSetupOutput(text)) return;
    unexpected.push(`console.${method}: ${text}`);
  };

const watchConsole = (): void => {
  console.error = collect('error');
  console.warn = collect('warn');
};

const failOnUnexpectedOutput = (): void => {
  // Put the collectors back: a spy left in place would hide the output of the following tests.
  watchConsole();
  const output = unexpected.splice(0);
  if (output.length > 0) throw new Error(`Unexpected console output\n${output.join('\n')}`);
};

watchConsole();
afterEach(failOnUnexpectedOutput);
// Output from an afterAll hook or from work that outlived the last test.
afterAll(failOnUnexpectedOutput);
