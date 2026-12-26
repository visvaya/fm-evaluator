import { readFileSync } from 'node:fs';
import path from 'node:path';

import { expect, type Page, test } from '@playwright/test';

import { serveBuild } from './support/builtApp';
import { uploadAndWaitForTable } from './support/importFlow';

function collectParserWorkerErrors(page: Page, errors: string[]) {
  page.on('console', (msg) => {
    if (msg.type() !== 'error') return;
    const text = msg.text();
    if (text.includes('[ParserBridge] Worker error:') || text.includes('[ParserWorker] Error:')) {
      errors.push(text);
    }
  });
}

// ============================================================================
// LDC FLOW
// ============================================================================

test.describe('LDC Flow', () => {
  test.beforeEach(async ({ page }) => {
    await page.goto('/');
    // LDC button is inside #app-controls which is hidden until data is imported
    await uploadAndWaitForTable(page, 'sample-attributes-en.html');
  });

  test('should open LDC modal', async ({ page }) => {
    const ldcBtn = page.locator('#ldc-btn');
    await expect(ldcBtn).toBeVisible();

    await ldcBtn.click();

    const ldcModal = page.locator('#ldc-modal');
    await expect(ldcModal).toBeVisible({ timeout: 3000 });

    // Modal should have the enable checkbox
    const enableCheckbox = page.locator('#ldc-enabled');
    await expect(enableCheckbox).toBeVisible();
  });

  test('should toggle LDC enabled state', async ({ page }) => {
    const ldcBtn = page.locator('#ldc-btn');
    await ldcBtn.click();

    const ldcModal = page.locator('#ldc-modal');
    await expect(ldcModal).toBeVisible({ timeout: 3000 });

    const enableCheckbox = page.locator('#ldc-enabled');

    await expect(enableCheckbox).not.toBeChecked();
    await enableCheckbox.click();
    await expect(enableCheckbox).toBeChecked();
    await enableCheckbox.click();
    await expect(enableCheckbox).not.toBeChecked();
  });

  test('should close LDC modal with close button', async ({ page }) => {
    const ldcBtn = page.locator('#ldc-btn');
    await ldcBtn.click();

    const ldcModal = page.locator('#ldc-modal');
    await expect(ldcModal).toBeVisible({ timeout: 3000 });

    const closeBtn = page.locator('#ldc-close');
    await closeBtn.click();

    await expect(ldcModal).toBeHidden();
  });

  test('should have model selection options', async ({ page }) => {
    const ldcBtn = page.locator('#ldc-btn');
    await ldcBtn.click();

    const ldcModal = page.locator('#ldc-modal');
    await expect(ldcModal).toBeVisible({ timeout: 3000 });

    // Model selection is a radio group (input[name="ldc-model"]), not a
    // <select> – the old <select id="ldc-model"> markup predates the React
    // migration and no longer exists.
    const basketRadio = ldcModal.locator('input[name="ldc-model"][value="basket"]');
    const simpleRadio = ldcModal.locator('input[name="ldc-model"][value="simple"]');
    await expect(basketRadio).toBeVisible();
    await expect(simpleRadio).toBeVisible();
    await expect(basketRadio).toBeChecked();
    await expect(simpleRadio).not.toBeChecked();
  });

  test('should have alpha/parameter controls that swap with the selected model', async ({
    page
  }) => {
    const ldcBtn = page.locator('#ldc-btn');
    await ldcBtn.click();

    const ldcModal = page.locator('#ldc-modal');
    await expect(ldcModal).toBeVisible({ timeout: 3000 });

    // Only one alpha input exists at a time – its id tracks the active
    // model (settings.model === 'basket' ? 'ldc-alpha-basket' : 'ldc-alpha-simple').
    await expect(ldcModal.locator('#ldc-alpha-basket')).toBeVisible();
    await expect(ldcModal.locator('#ldc-alpha-simple')).toHaveCount(0);

    await ldcModal.locator('input[name="ldc-model"][value="simple"]').click();

    await expect(ldcModal.locator('#ldc-alpha-simple')).toBeVisible();
    await expect(ldcModal.locator('#ldc-alpha-basket')).toHaveCount(0);
  });

  test('should expand the league list and append a new league from the add button', async ({
    page
  }) => {
    await page.locator('#ldc-btn').click();
    await expect(page.locator('#ldc-modal')).toBeVisible({ timeout: 3000 });

    await expect(page.locator('#ldc-leagues-scroll')).toHaveCount(0);

    await page.locator('#ldc-add-league-btn').click();

    await expect(page.locator('#ldc-leagues-scroll')).toBeVisible({ timeout: 3000 });
    await expect(page.locator('#ldc-leagues-tbody input[data-field="name"]').last()).toHaveValue(
      'Nowa liga'
    );
  });
});

// Players get a league missing from the LDC list by importing a copy of the fixture with the
// Division renamed; this goes through the UI only, so it runs on the dev server and on preview.
function syntheticLeagueFixture() {
  const source = readFileSync(
    path.join(import.meta.dirname, 'fixtures', 'sample-attributes-en.html'),
    'utf-8'
  );
  return {
    buffer: Buffer.from(source.replaceAll('EFL League One', 'Synthetic English League')),
    mimeType: 'text/html',
    name: 'synthetic-league-en.html'
  };
}

test.describe('LDC missing-league mapping', () => {
  test('should reveal missing leagues panel and bulk actions for synthetic missing leagues', async ({
    page
  }) => {
    await page.goto('/');
    await uploadAndWaitForTable(page, syntheticLeagueFixture());

    await page.locator('#ldc-btn').click();
    await expect(page.locator('#ldc-modal')).toBeVisible({ timeout: 3000 });

    const showMissingBtn = page.locator('#ldc-show-missing-btn');
    await expect(showMissingBtn).toBeVisible();
    await showMissingBtn.click();

    const missingPanel = page.locator('#ldc-missing-leagues');
    await expect(missingPanel).toBeVisible();

    const countryCheckbox = missingPanel.locator('.ldc-country-checkbox').first();
    await countryCheckbox.check();

    await expect(page.locator('#ldc-selected-count')).toContainText('1 zaznaczona');
    await expect(page.locator('#ldc-add-selected-btn')).toBeVisible();
    await expect(page.locator('#ldc-match-selected-btn')).toBeVisible();

    await page.locator('#ldc-hide-missing-btn').click();
    await expect(missingPanel).toBeHidden();
    await expect(showMissingBtn).toBeVisible();
  });

  test('should preserve source and target nations through the missing-league mapping flow', async ({
    page
  }) => {
    await page.goto('/');
    await uploadAndWaitForTable(page, syntheticLeagueFixture());

    await page.locator('#ldc-btn').click();
    await page.locator('#ldc-show-missing-btn').click();
    const missingPanel = page.locator('#ldc-missing-leagues');
    await expect(missingPanel).toBeVisible();
    await missingPanel.locator('.ldc-country-checkbox').first().check();
    await page.locator('#ldc-match-selected-btn').click();

    const matchDialog = page
      .locator('div.fixed.inset-0')
      .filter({ has: page.getByPlaceholder('Wyszukaj ligę...') })
      .last();
    await expect(matchDialog).toBeVisible();
    await matchDialog.getByPlaceholder('Wyszukaj ligę...').fill('Premier League');
    await matchDialog
      .getByText(/Premier League.*Anglia/)
      .first()
      .click();
    await matchDialog.getByRole('button', { name: 'Wybierz', exact: true }).click();

    // Mappings created inside the modal are transactional: storage is written
    // on "Zastosuj" (covered by unit tests), so assert the in-memory state shown here.
    await page.locator('#ldc-manage-mappings-btn').click();
    const mappingsModal = page.locator('#ldc-mappings-modal');
    await expect(mappingsModal).toBeVisible();
    await expect(mappingsModal.getByText('Synthetic English League')).toBeVisible();
    await expect(mappingsModal.getByText('Premier League')).toBeVisible();
    await expect(mappingsModal.getByText('Anglia')).toHaveCount(2);
  });

  test('should save mappings as a template, load it back and keep it after a reload', async ({
    page
  }) => {
    await page.goto('/');
    await uploadAndWaitForTable(page, syntheticLeagueFixture());

    await page.locator('#ldc-btn').click();
    await page.locator('#ldc-show-missing-btn').click();
    const missingPanel = page.locator('#ldc-missing-leagues');
    await missingPanel.locator('.ldc-country-checkbox').first().check();
    await page.locator('#ldc-match-selected-btn').click();
    const matchDialog = page
      .locator('div.fixed.inset-0')
      .filter({ has: page.getByPlaceholder('Wyszukaj ligę...') })
      .last();
    await matchDialog.getByPlaceholder('Wyszukaj ligę...').fill('Premier League');
    await matchDialog
      .getByText(/Premier League.*Anglia/)
      .first()
      .click();
    await matchDialog.getByRole('button', { name: 'Wybierz', exact: true }).click();

    await page.locator('#ldc-manage-mappings-btn').click();
    const mappingsModal = page.locator('#ldc-mappings-modal');
    await mappingsModal.locator('#ldc-template-name').fill('Sezon testowy');
    await mappingsModal.locator('#ldc-save-template-btn').click();
    await expect(mappingsModal.locator('#ldc-load-template')).toHaveValue('Sezon testowy');

    await mappingsModal.locator('#ldc-mappings-select-all').check();
    await mappingsModal.locator('#ldc-mappings-bulk-delete-btn').click();
    await expect(mappingsModal.getByText('Synthetic English League')).toHaveCount(0);
    await mappingsModal.locator('#ldc-load-template-btn').click();
    await expect(mappingsModal.getByText('Synthetic English League')).toBeVisible();

    // Templates live in IndexedDB, so they outlast a reload without another import.
    await page.reload();
    await page.locator('#ldc-btn').click();
    await page.locator('#ldc-manage-mappings-btn').click();
    await expect(
      page.locator('#ldc-mappings-modal #ldc-load-template option', { hasText: 'Sezon testowy' })
    ).toHaveCount(1);
  });
});

// ============================================================================
// OFFLINE MODE
// ============================================================================

test.describe('Offline Mode', () => {
  test('should show the network banner while offline and remove it after reconnecting', async ({
    context,
    page
  }) => {
    await page.goto('/');
    await expect(page.locator('#drop-area')).toBeVisible();
    const networkBanner = page.locator('#network-banner > div');
    await expect(networkBanner).toHaveCount(0);

    await context.setOffline(true);
    await expect(networkBanner).toBeVisible();
    const offlineText = await networkBanner.textContent();

    await context.setOffline(false);
    await expect(networkBanner).not.toHaveText(offlineText ?? '');
    await expect(networkBanner).toHaveCount(0);

    await page.reload();
    await expect(page.locator('#drop-area')).toBeVisible();
  });
});

const isControlled = (page: Page) =>
  page.evaluate(() => navigator.serviceWorker.controller !== null);

// The server is closed before each offline reload, so only the service worker can answer it.
test.describe('Service worker offline (production build)', () => {
  test.use({ serviceWorkers: 'allow' });

  let server: Awaited<ReturnType<typeof serveBuild>>;

  test.beforeEach(async ({ page }) => {
    server = await serveBuild();
    await page.goto(server.url);
    await expect.poll(() => isControlled(page), { timeout: 30_000 }).toBe(true);
  });

  test.afterEach(async () => {
    await server.close();
  });

  test('should precache the build and reload offline with messages', async ({ context, page }) => {
    const cached = await page.evaluate(async () => {
      const names = await caches.keys();
      const releases = names.filter((name) => !name.endsWith('-rollback'));
      const keys = await Promise.all(
        releases.map(async (name) => (await caches.open(name)).keys())
      );
      return keys.flat().map((request) => new URL(request.url).pathname);
    });
    expect(cached).toContain('/i18n/messages/index.json');
    expect(cached).toContainEqual(expect.stringMatching(/^\/assets\//));

    await server.close();
    await context.setOffline(true);
    await page.reload();

    await expect(page.locator('#drop-area')).toBeVisible();
    const messagesStatus = await page.evaluate(
      async () => (await fetch('/i18n/messages/index.json')).status
    );
    expect(messagesStatus).toBe(200);
  });

  test('should not log parser worker teardown errors across import, LDC, and offline reload', async ({
    context,
    page
  }) => {
    const parserWorkerErrors: string[] = [];
    collectParserWorkerErrors(page, parserWorkerErrors);
    await uploadAndWaitForTable(page, 'sample-attributes-en.html');

    expect(await page.evaluate(() => window.crossOriginIsolated)).toBe(true);
    await expect
      .poll(() =>
        page.evaluate(() =>
          (
            window as Window & { parserBridge?: { getState: () => string } }
          ).parserBridge?.getState()
        )
      )
      .toBe('idle');

    await page.locator('#ldc-btn').click();
    await expect(page.locator('#ldc-modal')).toBeVisible();
    await page.locator('#ldc-close').click();
    await expect(page.locator('#ldc-modal')).toBeHidden();

    await server.close();
    await context.setOffline(true);
    await page.reload();

    await expect(page.locator('#drop-area')).toBeVisible();
    expect(parserWorkerErrors).toEqual([]);
  });
});
