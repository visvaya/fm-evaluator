import { expect, test } from '@playwright/test';

// The entry script: the source file on the dev server, the hashed chunk in a build.
const ENTRY_SCRIPT = /\/(?:src\/main\.tsx|assets\/index-[\w-]+\.js)(?:\?.*)?$/;

test.use({ locale: 'pl-PL' });

test('offers a reload in the browser language when the entry script does not load', async ({
  page
}) => {
  await page.route(ENTRY_SCRIPT, (route) => route.abort());

  await page.goto('/');

  await expect(page.getByRole('alert')).toHaveText(/Aplikacja jeszcze się nie wczytała\./);
  await expect(page.getByRole('button', { name: 'Odśwież', exact: true })).toBeVisible();

  await page.unroute(ENTRY_SCRIPT);
  await page.getByRole('button', { name: 'Odśwież', exact: true }).click();

  await expect(page.locator('#app-loading')).toHaveCount(0);
});
