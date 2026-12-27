import { defineConfig, devices } from '@playwright/test';

// One typed read of the environment (this config gets no Node types).
const env: Record<string, string | undefined> = process.env;
const { CI, PLAYWRIGHT_BASE_URL, README_SCREENSHOTS, BROWSER_TESTS_EDGE, TEST_WORKERS } = env;
const baseURL = PLAYWRIGHT_BASE_URL ?? 'http://localhost:5173';
const useExternalServer = PLAYWRIGHT_BASE_URL !== undefined;

export default defineConfig({
  testDir: './e2e',
  // The README screenshot writer runs only through `pnpm run screenshots:readme`.
  testIgnore: README_SCREENSHOTS ? [] : ['**/readme-screenshots.spec.ts'],
  fullyParallel: false,
  forbidOnly: !!CI,
  retries: CI ? 2 : 0,
  // A retry is for the trace only: a test that passes on retry still fails the run.
  failOnFlakyTests: !!CI,
  // A browser that stops answering fails here instead of running into the job's time limit,
  // which would cancel the job before the report is uploaded.
  maxFailures: CI ? 10 : 0,
  // One worker per core of the 2-vCPU CI runner; one locally, unless TEST_WORKERS names how many the machine carries.
  workers: CI ? 2 : Number(TEST_WORKERS ?? 1),
  reporter: CI ? [['github'], ['html', { open: 'never' }]] : 'list',
  timeout: 60000,

  use: {
    baseURL,
    trace: 'on-first-retry',
    screenshot: 'only-on-failure',
    navigationTimeout: 30000,
    actionTimeout: 15000,
    serviceWorkers: 'block'
  },

  projects: [
    {
      name: 'chromium',
      // BROWSER_TESTS_EDGE (the Edge on Windows workflow): the Microsoft Edge already on the machine.
      use: { ...devices['Desktop Chrome'], ...(BROWSER_TESTS_EDGE ? { channel: 'msedge' } : {}) }
    }
  ],

  webServer: useExternalServer
    ? undefined
    : {
        command: 'pnpm exec vite --port 5173 --strictPort',
        url: baseURL,
        // A server already on the port may be another project's app: fail instead of testing it.
        reuseExistingServer: false,
        timeout: 120000
      }
});
