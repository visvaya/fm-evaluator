// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { init, setLocale } from '../i18n';

import { runHealthCheck, showHealthCheckModal } from './healthCheck';

function catalogResponse(url: string): Response {
  if (!url.startsWith('/i18n/')) return new Response(null, { status: 200 });
  return new Response(readFileSync(path.resolve(process.cwd(), `public${url}`), 'utf8'));
}

async function messagesById() {
  const report = await runHealthCheck();
  return Object.fromEntries(report.items.map((item) => [item.id, item.message]));
}

describe('health check', () => {
  beforeAll(async () => {
    vi.stubGlobal('fetch', (url: string) => Promise.resolve(catalogResponse(url)));
    await init();
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('reports in the interface language and only what it checked', async () => {
    await setLocale('en');
    Object.defineProperty(navigator, 'serviceWorker', {
      configurable: true,
      value: { getRegistration: () => Promise.resolve(undefined) }
    });
    vi.stubGlobal('crossOriginIsolated', false);
    vi.stubGlobal('Worker', undefined);

    expect(await messagesById()).toMatchObject({
      'coop-coep': 'The page is not cross-origin isolated, so SharedArrayBuffer is not available.',
      indexeddb: 'IndexedDB is not available, so your data will not be saved.',
      ocr: 'The text recognition engine file is available.',
      'service-worker': 'No service worker is registered.',
      workers: 'Web Workers are not available. Files are read on the main thread.'
    });
  });

  it('shows the dialog in Polish', async () => {
    await setLocale('pl');

    showHealthCheckModal(await runHealthCheck());

    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.querySelector('.health-check-title')?.textContent).toContain('Stan aplikacji');
    expect(dialog?.querySelector('.health-check-footer')?.textContent).toMatch(
      /^Sprawdzono w \d+ ms\.$/
    );
    expect(dialog?.querySelector('button')?.textContent).toBe('Kontynuuj');
  });
});
