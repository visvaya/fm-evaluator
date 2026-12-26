// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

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

describe('application entry', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it('shows no translation key while the catalogs load', async () => {
    let releaseCatalogs!: () => void;
    const catalogsReleased = new Promise<void>((resolve) => {
      releaseCatalogs = resolve;
    });
    vi.stubGlobal('fetch', async (url: string) => {
      await catalogsReleased;
      return Response.json(CATALOGS[url]);
    });
    vi.spyOn(console, 'info').mockReturnValue();
    vi.spyOn(console, 'log').mockReturnValue();
    document.body.innerHTML = '<div id="root"></div>';
    const root = document.querySelector('#root');

    const entry = import('./main');
    await new Promise((resolve) => setTimeout(resolve, 50));

    expect(root?.textContent).toBe('');

    releaseCatalogs();
    await entry;

    await vi.waitFor(() => expect(root?.textContent).toBe('FM Evaluator'));
  });
});
