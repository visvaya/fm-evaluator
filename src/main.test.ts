// @vitest-environment jsdom
import { readFileSync } from 'node:fs';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('./App', async () => {
  const { createElement } = await import('react');
  const { t } = await import('@/i18n');
  return { default: () => createElement('h1', null, t('app_name')) };
});

const CATALOGS: Record<string, unknown> = {
  '/i18n/messages/en.json': { ui: { app_name: 'FM Evaluator' } },
  '/i18n/messages/index.json': {
    defaultLocale: 'en',
    fallbackLocale: 'en',
    locales: [{ id: 'en', nativeName: 'English' }]
  }
};

// The static markup of the page, without its module script.
const html = readFileSync('index.html', 'utf8');
const shell = html.slice(html.indexOf('<div id="root">'), html.indexOf('<script type="module"'));

const failure = () => document.querySelector<HTMLElement>('#app-load-failed');
const spinner = () => document.querySelector<HTMLElement>('#app-loading');

describe('application entry', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.spyOn(console, 'info').mockReturnValue();
    vi.spyOn(console, 'log').mockReturnValue();
    vi.spyOn(console, 'warn').mockReturnValue();
    vi.spyOn(console, 'error').mockReturnValue();
    document.body.innerHTML = shell;
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows a loading state and no translation key while the catalogs load', async () => {
    let releaseCatalogs!: () => void;
    const catalogsReleased = new Promise<void>((resolve) => {
      releaseCatalogs = resolve;
    });
    vi.stubGlobal('fetch', async (url: string) => {
      await catalogsReleased;
      return Response.json(CATALOGS[url]);
    });
    const root = document.querySelector('#root');

    const entry = import('./main');
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(spinner()?.hidden).toBe(false);
    expect(failure()?.hidden).toBe(true);
    expect(root?.textContent).not.toContain('app_name');

    releaseCatalogs();
    await entry;

    await vi.waitFor(() => expect(root?.textContent).toBe('FM Evaluator'));
  });

  it('offers a reload when the catalogs do not arrive in time', async () => {
    vi.useFakeTimers();
    vi.stubGlobal('fetch', () => Promise.withResolvers<Response>().promise);

    void import('./main');
    await vi.advanceTimersByTimeAsync(15_000);

    await vi.waitFor(() => expect(failure()?.hidden).toBe(false));
    expect(spinner()?.hidden).toBe(true);
    expect(failure()?.querySelector('button')).not.toBeNull();
  });

  it('offers a reload instead of raw keys when the catalogs fail', async () => {
    vi.stubGlobal('fetch', () => Promise.reject(new Error('offline')));

    await import('./main');

    expect(failure()?.hidden).toBe(false);
    expect(document.querySelector('h1')).toBeNull();
  });
});
