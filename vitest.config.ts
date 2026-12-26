import { mergeConfig } from 'vite';
import { defineConfig } from 'vitest/config';

import { createSharedViteConfig } from './vite.shared.ts';

export default defineConfig(
  mergeConfig(createSharedViteConfig(), {
    test: {
      environment: 'node',
      // The excluded scripts tests are node:test files (`test:scripts`), kept as their source has them.
      exclude: ['e2e/**', 'scripts/check-{comment-language,freshness}.test.mjs'],
      coverage: {
        exclude: ['src/**/*.{test,spec}.{ts,tsx}', 'src/**/*.d.ts'],
        include: ['src/**/*.{ts,tsx,js}'],
        provider: 'v8',
        reporter: ['text-summary', 'json-summary'],
        // Floors one point below the values measured on 2026-12-26, rounded down: the whole
        // tree (statements 72.37, branches 65.22, functions 73.45, lines 73.44) and each logic
        // directory (UI directories are covered by component and browser tests instead).
        // Raise them with tests, never lower them.
        thresholds: {
          branches: 64,
          functions: 72,
          lines: 72,
          statements: 71,
          'src/computing/**': { branches: 77, functions: 94, lines: 89, statements: 86 },
          'src/config/**': { branches: 85, functions: 83, lines: 91, statements: 91 },
          'src/data/**': { branches: 84, functions: 93, lines: 93, statements: 91 },
          'src/export/**': { branches: 81, functions: 93, lines: 80, statements: 80 },
          'src/mapping/**': { branches: 89, functions: 99, lines: 97, statements: 96 },
          'src/parsing/**': { branches: 93, functions: 99, lines: 98, statements: 97 },
          'src/processing/**': { branches: 99, functions: 99, lines: 99, statements: 99 },
          'src/schema/**': { branches: 95, functions: 99, lines: 97, statements: 97 },
          'src/storage/**': { branches: 63, functions: 74, lines: 70, statements: 69 },
          'src/store/**': { branches: 49, functions: 78, lines: 77, statements: 77 },
          'src/utils/**': { branches: 95, functions: 99, lines: 97, statements: 96 },
          'src/workerBridge/**': { branches: 80, functions: 99, lines: 95, statements: 93 },
          'src/workers/**': { branches: 99, functions: 99, lines: 99, statements: 99 }
        }
      },
      globals: true,
      include: ['src/**/*.{test,spec}.{ts,tsx}', 'scripts/**/*.test.mjs'],
      pool: 'threads',
      setupFiles: ['./vitest.setup.ts'],
      // Node 25+ defines its own localStorage, which hides the one jsdom provides.
      execArgv: ['--no-experimental-webstorage']
    }
  })
);
