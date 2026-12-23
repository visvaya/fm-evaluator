import { describe, expect, it } from 'vitest';

import { canaries } from './canary-list.mjs';

describe('gate canaries', () => {
  it.each(canaries('gitleaks').map((canary) => [canary.gate, canary]))(
    '%s expects a rule id or message, not only the planted files',
    (_gate, { expect: messages, plant }) => {
      expect(messages?.length).toBeGreaterThan(0);
      for (const message of messages) {
        expect(Object.keys(plant).filter((file) => file.includes(message))).toEqual([]);
      }
    }
  );
});
