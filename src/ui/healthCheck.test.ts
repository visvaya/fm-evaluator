// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';

import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';

import { init, setLocale } from '../i18n';

import { getStartupReport, initHealthCheck, runHealthCheck } from './healthCheck';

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

  it('reports an unavailable check in Polish without adding anything to the page', async () => {
    await setLocale('pl');
    vi.stubGlobal('indexedDB', undefined);

    const report = await initHealthCheck();

    expect(report.overall).toBe('unavailable');
    expect(report.items.find((item) => item.id === 'indexeddb')?.message).toBe(
      'IndexedDB jest niedostępne, więc twoje dane nie zostaną zapisane.'
    );
    expect(getStartupReport()).toBe(report);
    expect(document.body.innerHTML).toBe('');
  });
});
