// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { setLocale } from '@/i18n';
import { useTableStore } from '@/store/useTableStore';

import { loadCatalogs } from '../test/loadCatalogs';

import type * as RuntimeDiagnostics from '@/features/diagnostics/runtimeDiagnostics';

vi.mock('@/features/diagnostics/runtimeDiagnostics', async (importOriginal) => {
  const actual = await importOriginal<typeof RuntimeDiagnostics>();
  return { ...actual, applyServiceWorkerUpdate: vi.fn(() => Promise.resolve(true)) };
});

import {
  applyServiceWorkerUpdate,
  resetDiagnosticsStore,
  useDiagnosticsStore
} from '@/features/diagnostics/runtimeDiagnostics';

import { ServiceWorkerUpdateNotice } from './ServiceWorkerUpdateNotice';

const IDLE_STATUS = { canRetry: false, details: [], kind: 'idle' as const, message: '' };

function setPlayers(count: number) {
  const players = Array.from({ length: count }, (_value, index) => ({
    name: `Player ${index}`,
    uid: String(index)
  }));
  useTableStore.setState({ data: players, filteredData: players });
}

describe('ServiceWorkerUpdateNotice', () => {
  let container: HTMLDivElement;
  let root: Root;

  const render = () =>
    act(() => {
      root.render(createElement(ServiceWorkerUpdateNotice));
    });

  const show = (update: 'applying' | 'hidden' | 'ready' | 'updated-elsewhere') =>
    act(() => {
      useDiagnosticsStore.setState({ serviceWorkerUpdate: update });
      render();
    });

  beforeEach(async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    await loadCatalogs();
    resetDiagnosticsStore();
    useTableStore.setState({ importStatus: IDLE_STATUS, isAnalyzing: false });
    setPlayers(0);
    vi.mocked(applyServiceWorkerUpdate).mockClear();
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
    vi.restoreAllMocks();
  });

  const button = () => container.querySelector<HTMLButtonElement>('button');
  const region = () => container.querySelector('output');

  it('keeps an empty live region while hidden', () => {
    render();

    expect(region()).not.toBeNull();
    expect(region()?.textContent).toBe('');
    expect(button()).toBeNull();
  });

  it('announces a ready update without the files sentence when no players are loaded', () => {
    show('ready');

    expect(region()?.textContent).toContain('A new version of the app is ready.');
    expect(region()?.textContent).not.toContain('load your files again');
    expect(button()?.textContent).toBe('Refresh');
    expect(button()?.disabled).toBe(false);
  });

  it('adds the files sentence when players are loaded', () => {
    setPlayers(1);
    show('ready');

    expect(region()?.textContent).toContain(
      'A new version of the app is ready. After refreshing you will need to load your files again.'
    );
  });

  it('shows the applying text without a button', () => {
    show('applying');

    expect(region()?.textContent).toContain('Turning on the new version of the app…');
    expect(button()).toBeNull();
  });

  it('announces an update activated elsewhere and only reloads on Refresh', () => {
    const reload = vi.fn();
    const originalLocation = window.location;
    Object.defineProperty(window, 'location', {
      configurable: true,
      value: { reload }
    });
    try {
      show('updated-elsewhere');

      expect(region()?.textContent).toContain(
        'The app was updated in another window. Refresh this one too.'
      );
      expect(button()?.textContent).toBe('Refresh');
      act(() => button()?.click());

      expect(reload).toHaveBeenCalledTimes(1);
      expect(applyServiceWorkerUpdate).not.toHaveBeenCalled();
    } finally {
      Object.defineProperty(window, 'location', { configurable: true, value: originalLocation });
    }
  });

  it('adds the files sentence to the elsewhere message when players are loaded', () => {
    setPlayers(2);
    show('updated-elsewhere');

    expect(region()?.textContent).toContain(
      'The app was updated in another window. Refresh this one too. After refreshing you will need to load your files again.'
    );
  });

  it.each([
    ['en', 'A new version of the app is ready.', 'Refresh'],
    ['pl', 'Nowa wersja aplikacji jest gotowa.', 'Odśwież']
  ] as const)('shows the ready state in %s', async (locale, text, buttonText) => {
    await setLocale(locale);
    show('ready');

    expect(region()?.textContent).toContain(text);
    expect(button()?.textContent).toBe(buttonText);
  });

  it.each([
    ['en', 'Turning on the new version of the app…'],
    ['pl', 'Włączam nową wersję aplikacji…']
  ] as const)('shows the applying state in %s', async (locale, text) => {
    await setLocale(locale);
    show('applying');

    expect(region()?.textContent).toContain(text);
  });

  it.each([
    [
      'en',
      'The app was updated in another window. Refresh this one too. After refreshing you will need to load your files again.',
      'Refresh'
    ],
    [
      'pl',
      'Aplikacja została zaktualizowana w innym oknie. Odśwież też to okno. Po odświeżeniu trzeba będzie ponownie wczytać pliki.',
      'Odśwież'
    ]
  ] as const)('shows the elsewhere state with players in %s', async (locale, text, buttonText) => {
    await setLocale(locale);
    setPlayers(1);
    show('updated-elsewhere');

    expect(region()?.textContent).toContain(text);
    expect(button()?.textContent).toBe(buttonText);
  });

  it('disables Refresh while an import runs', () => {
    show('ready');
    expect(button()?.disabled).toBe(false);

    act(() => {
      useTableStore.setState({
        importStatus: { canRetry: false, details: [], kind: 'processing', message: '...' }
      });
    });
    expect(button()?.disabled).toBe(true);

    act(() => {
      useTableStore.setState({ importStatus: IDLE_STATUS });
    });
    expect(button()?.disabled).toBe(false);
  });

  it('disables Refresh while the players are analysed', () => {
    show('ready');
    act(() => {
      useTableStore.setState({ isAnalyzing: true });
    });

    expect(button()?.disabled).toBe(true);
  });

  it('moves focus to the main area when Refresh is clicked', () => {
    const main = document.createElement('main');
    main.tabIndex = -1;
    main.append(container);
    document.body.append(main);
    show('ready');
    button()?.focus();

    act(() => button()?.click());

    expect(document.activeElement).toBe(main);
    main.remove();
  });

  it('calls the shared update once per Refresh click', () => {
    show('ready');
    act(() => button()?.click());

    expect(applyServiceWorkerUpdate).toHaveBeenCalledTimes(1);
  });

  it('keeps the live region mounted across states', () => {
    render();
    const liveRegion = region();
    show('ready');

    expect(region()).toBe(liveRegion);
    expect(liveRegion?.textContent).not.toBe('');
  });
});
