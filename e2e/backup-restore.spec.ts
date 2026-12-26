import { expect, test } from '@playwright/test';

test('a restore tells the other open tab and reloads it', async ({ context, page }) => {
  await page.goto('/');
  await expect(page.locator('header')).toBeVisible();

  const other = await context.newPage();
  await other.goto('/');
  await expect(other.locator('header')).toBeVisible();
  // Gone after a reload.
  await other.evaluate(() => {
    document.documentElement.classList.add('before-restore');
  });

  const notice = other.waitForEvent('dialog');
  page.on('dialog', (dialog) => void dialog.accept());

  await page.bringToFront();
  await page.locator('#toggle-diagnostics-panel').click();
  await page.locator('#db-create-backup').click();
  await page.locator('#db-backup-list button').first().click();

  const dialog = await notice;
  expect(dialog.type()).toBe('alert');
  await dialog.accept();
  await expect(other.locator('html')).not.toHaveClass(/before-restore/);
  await expect(other.locator('header')).toBeVisible();
  // The restoring tab keeps the safety backup next to the manual one.
  await expect(page.locator('#db-backup-list button')).toHaveCount(2);
});
