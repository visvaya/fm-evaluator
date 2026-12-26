import path from 'node:path';

import { expect, type Page } from '@playwright/test';

const FIXTURES = path.resolve(import.meta.dirname, '../fixtures');
export const IMPORT_TIMEOUT_MS = 20_000;

// Which dialogs an import raises depends on the file, so each one is answered as it appears.
const IMPORT_STEPS = [
  ['#language-choice-modal', '#language-choice-ui-btn'],
  ['#format-verification-modal', '#confirm-btn'],
  ['#single-type-prompt', '#btn-process-now'],
  ['#header-mapping-modal', '#confirm-header-btn']
] as const;

export async function resolveImportStep(page: Page) {
  for (const [rootSelector, actionSelector] of IMPORT_STEPS) {
    if (await page.locator(rootSelector).isVisible()) {
      await page.locator(actionSelector).click();
      return;
    }
  }
}

/** A fixture file name, or a file built by the test. */
export async function uploadAndWaitForTable(
  page: Page,
  file: string | { buffer: Buffer; mimeType: string; name: string }
) {
  await page
    .locator('#files-input')
    .setInputFiles(typeof file === 'string' ? path.join(FIXTURES, file) : file);

  await expect
    .poll(
      async () => {
        await resolveImportStep(page);
        return page.locator('#table-body tr:not(.virtual-spacer)').count();
      },
      { intervals: [250, 500, 1000], timeout: IMPORT_TIMEOUT_MS }
    )
    .toBeGreaterThan(0);
}
