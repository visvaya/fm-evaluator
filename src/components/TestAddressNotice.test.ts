// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setLocale } from '@/i18n';

import { loadCatalogs } from '../test/loadCatalogs';

import { isTestAddressHostname, TestAddressNotice } from './TestAddressNotice';

const PROFILE_NOTICE_KEY = 'fm-evaluator-profile-notice-dismissed';

describe('isTestAddressHostname', () => {
  it.each(['fm-evaluator.example.workers.dev', 'a.b.workers.dev'])(
    'matches the temporary host %s',
    (hostname) => {
      expect(isTestAddressHostname(hostname)).toBe(true);
    }
  );

  it.each(['localhost', 'workers.dev.example.com', 'notworkers.dev', 'workers.dev', ''])(
    'does not match %j',
    (hostname) => {
      expect(isTestAddressHostname(hostname)).toBe(false);
    }
  );
});

describe('TestAddressNotice', () => {
  let container: HTMLDivElement;
  let root: Root;

  const show = (hostname: string) => {
    act(() => {
      root.render(createElement(TestAddressNotice, { hostname }));
    });
  };

  beforeEach(async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    await loadCatalogs();
    sessionStorage.clear();
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.restoreAllMocks();
  });

  it('warns on a workers.dev address that the settings will not move', () => {
    show('fm-evaluator.example.workers.dev');

    expect(container.textContent).toContain(
      'This is a test address. When the app gets its permanent address, the settings saved here will not move there.'
    );
  });

  it('follows the interface language', async () => {
    show('fm-evaluator.example.workers.dev');

    await act(() => setLocale('pl'));

    expect(container.textContent).toContain(
      'To adres testowy. Gdy aplikacja dostanie stały adres, zapisane tu ustawienia się tam nie przeniosą.'
    );
  });

  it('is absent on localhost and on look-alike hosts', () => {
    show('localhost');
    expect(container.textContent).toBe('');
    show('notworkers.dev');
    expect(container.textContent).toBe('');
  });

  it('stays dismissed for the session under its own storage key', () => {
    show('fm-evaluator.example.workers.dev');
    const button = container.querySelector('button');

    act(() => button?.click());

    expect(container.textContent).toBe('');
    expect(sessionStorage.getItem(PROFILE_NOTICE_KEY)).toBeNull();
    expect(sessionStorage).toHaveLength(1);
    act(() => root.unmount());
    root = createRoot(container);
    show('fm-evaluator.example.workers.dev');

    expect(container.textContent).toBe('');
  });

  it('describes its button by the text and moves focus to the main content on dismiss', () => {
    const main = document.createElement('main');
    main.tabIndex = -1;
    main.append(container);
    document.body.append(main);
    show('fm-evaluator.example.workers.dev');

    const region = container.querySelector('output');
    expect(region?.id).toBe('test-address-notice');
    expect(region?.textContent).toContain('This is a test address.');

    const button = container.querySelector('button');
    const describedBy = button?.getAttribute('aria-describedby') ?? '';
    expect(document.getElementById(describedBy)?.textContent).toContain('This is a test address.');
    button?.focus();
    act(() => button?.click());

    expect(document.activeElement).toBe(main);
    main.remove();
  });

  it('still renders and dismisses when storage throws', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });
    show('fm-evaluator.example.workers.dev');
    expect(container.textContent).toContain('This is a test address.');

    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('storage blocked');
    });
    expect(() => act(() => container.querySelector('button')?.click())).not.toThrow();

    expect(container.textContent).toBe('');
  });
});
