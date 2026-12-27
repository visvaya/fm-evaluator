// The update path of the service worker. It serves a copy of dist/, so that a second release
// can be published while a page is open.
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

import { expect, type Page, test } from '@playwright/test';

import { buildPrecacheManifest, injectPrecacheManifest } from '../scripts/lib/sw-precache.mjs';

import { DIST, ROOT, serveBuild } from './support/builtApp';

test.use({ serviceWorkers: 'allow' });

function publishSecondRelease(site: string) {
  const index = path.join(site, 'index.html');
  const html = readFileSync(index, { encoding: 'utf-8' });
  writeFileSync(index, html.replace('<head>', '<head><meta name="e2e-release" content="2" />'));

  const files = readdirSync(site, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => path.join(entry.parentPath, entry.name))
    .map((file) => ({
      content: readFileSync(file),
      path: path.relative(site, file).split(path.sep).join('/')
    }));
  const source = readFileSync(path.join(ROOT, 'public/service-worker.js'), 'utf-8');
  writeFileSync(
    path.join(site, 'service-worker.js'),
    String(injectPrecacheManifest(source, buildPrecacheManifest(files)))
  );
}

const releaseCaches = (page: Page) =>
  page.evaluate(async () =>
    (await caches.keys())
      .filter((name) => !name.endsWith('-rollback'))
      .toSorted((a, b) => a.localeCompare(b))
  );

const hasWaitingWorker = (page: Page) =>
  page.evaluate(async () => Boolean((await navigator.serviceWorker.getRegistration())?.waiting));

test('an update waits for the user, reloads once and can be rolled back', async ({ page }) => {
  // Outside the test output, which CI scans and uploads.
  const site = mkdtempSync(path.join(tmpdir(), 'fm-site-'));
  let server: Awaited<ReturnType<typeof serveBuild>> | undefined;
  const release = page.locator('meta[name="e2e-release"]');
  const openDiagnostics = () => page.locator('#toggle-diagnostics-panel').click();

  try {
    cpSync(DIST, site, { recursive: true });
    server = await serveBuild(site);
    await page.goto(server.url);
    await expect
      .poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state))
      .toBe('activated');
    const [firstCache] = await releaseCaches(page);
    let loads = 0;
    page.on('load', () => {
      loads += 1;
    });

    publishSecondRelease(site);
    // What the browser does by itself from time to time.
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.getRegistration())?.update();
    });
    await expect.poll(() => hasWaitingWorker(page)).toBe(true);
    await expect(release).toHaveCount(0);
    expect(loads).toBe(0);

    await openDiagnostics();
    await page.locator('#sw-apply-update').click();

    await expect(release).toHaveAttribute('content', '2');
    await expect.poll(() => hasWaitingWorker(page)).toBe(false);
    await openDiagnostics();
    await expect(page.locator('#sw-diag-backup')).toHaveAttribute('data-status', 'ok');
    const secondCache = (await releaseCaches(page)).join(',');
    expect(secondCache).not.toBe(firstCache);
    await expect(page.locator('#sw-diag-cache')).toContainText(secondCache);
    expect(loads).toBe(1);

    await page.locator('#sw-trigger-rollback').click();
    await expect(page.locator('#sw-diagnostics-log')).toContainText(
      'The previous version of the app is back.'
    );
    await page.reload();

    await expect(page.locator('#drop-area')).toBeVisible();
    await expect(release).toHaveCount(0);
  } finally {
    await server?.close();
    rmSync(site, { force: true, recursive: true });
  }
});

test('an update can be applied from the bar on the main screen', async ({ context, page }) => {
  const site = mkdtempSync(path.join(tmpdir(), 'fm-site-'));
  let server: Awaited<ReturnType<typeof serveBuild>> | undefined;
  const release = page.locator('meta[name="e2e-release"]');

  try {
    cpSync(DIST, site, { recursive: true });
    server = await serveBuild(site);
    await page.goto(server.url);
    await expect
      .poll(() => page.evaluate(() => navigator.serviceWorker.controller?.state))
      .toBe('activated');
    let loads = 0;
    page.on('load', () => {
      loads += 1;
    });
    const otherWindow = await context.newPage();
    await otherWindow.goto(server.url);

    publishSecondRelease(site);
    await page.evaluate(async () => {
      await (await navigator.serviceWorker.getRegistration())?.update();
    });
    await expect.poll(() => hasWaitingWorker(page)).toBe(true);

    const bar = page.locator('#service-worker-update-notice');
    await expect(bar).toContainText('A new version of the app is ready.');
    expect(loads).toBe(0);

    await page.locator('#sw-update-refresh').click();

    await expect(release).toHaveAttribute('content', '2');
    await expect.poll(() => hasWaitingWorker(page)).toBe(false);
    await expect(page.locator('#drop-area')).toBeVisible();
    await expect.poll(() => loads).toBe(1);

    // The other window keeps its release and its data until its own user refreshes it.
    const otherBar = otherWindow.locator('#service-worker-update-notice');
    await expect(otherBar).toContainText('The app was updated in another window.');
    await expect(otherWindow.locator('meta[name="e2e-release"]')).toHaveCount(0);
  } finally {
    await server?.close();
    rmSync(site, { force: true, recursive: true });
  }
});
