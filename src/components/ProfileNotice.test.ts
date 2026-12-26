// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import {
  resetDiagnosticsStore,
  useDiagnosticsStore,
  type ProfileReport
} from '@/features/diagnostics/runtimeDiagnostics';
import { setLocale } from '@/i18n';

import { loadCatalogs } from '../test/loadCatalogs';

import { ProfileNotice } from './ProfileNotice';

const report = (partial: Partial<ProfileReport>): ProfileReport => ({
  crossOriginIsolated: true,
  hasIndexedDb: true,
  lowHardware: false,
  profile: 'full',
  reasons: [],
  saveData: false,
  ...partial
});

describe('ProfileNotice', () => {
  let container: HTMLDivElement;
  let root: Root;

  const show = (partial: Partial<ProfileReport>) =>
    act(() => {
      useDiagnosticsStore.setState({ profileReport: report(partial) });
      root.render(createElement(ProfileNotice));
    });

  beforeEach(async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    await loadCatalogs();
    sessionStorage.clear();
    resetDiagnosticsStore();
    container = document.createElement('div');
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => root.unmount());
  });

  it('says nothing with the full profile', () => {
    show({});

    expect(container.textContent).toBe('');
  });

  it('does not claim that storage is off when only isolation is missing', () => {
    show({ crossOriginIsolated: false, profile: 'ts-only' });

    expect(container.textContent).toContain('may freeze for a moment');
    expect(container.textContent).not.toMatch(/save data|settings|Pyodide|OCR/);
    // Its files are not downloaded in advance with a reduced profile.
    expect(container.textContent).toContain('screenshots may need the internet');
  });

  it('says that settings are not kept without storage', () => {
    show({ hasIndexedDb: false, profile: 'ts-only' });

    expect(container.textContent).toContain('your settings are lost');
  });

  it('follows the interface language', async () => {
    show({ profile: 'lite', saveData: true });
    expect(container.textContent).toContain('does not download extra files');

    await act(() => setLocale('pl'));

    expect(container.textContent).toContain('nie pobiera dodatkowych plików');
  });

  it('stays dismissed for the session', () => {
    show({ profile: 'lite', saveData: true });

    act(() => container.querySelector('button')?.click());
    act(() => root.unmount());
    root = createRoot(container);
    show({ profile: 'lite', saveData: true });

    expect(container.textContent).toBe('');
  });

  it('fills a live region that was there before the report', () => {
    act(() => root.render(createElement(ProfileNotice)));
    const region = container.querySelector('output');
    expect(region?.textContent).toBe('');

    show({ profile: 'lite', saveData: true });

    expect(container.querySelector('output')).toBe(region);
    expect(region?.textContent).not.toBe('');
  });

  it('moves focus to the main content when dismissed', () => {
    const main = document.createElement('main');
    main.tabIndex = -1;
    main.append(container);
    document.body.append(main);
    show({ profile: 'lite', saveData: true });
    const button = container.querySelector('button');
    button?.focus();

    act(() => button?.click());

    expect(document.activeElement).toBe(main);
    main.remove();
  });
});
