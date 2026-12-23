import { format } from 'node:util';

import { vi } from 'vitest';

/**
 * Silences the console output that a test expects, by the start of its text. Anything else still
 * reaches the guard in vitest.setup.ts and fails the test. Call once per method in a test.
 */
export function silenceConsole(method: 'error' | 'warn', ...expected: string[]) {
  const forward = console[method];
  return vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
    const text = format(...args);
    if (!expected.some((start) => text.startsWith(start))) forward(...args);
  });
}
