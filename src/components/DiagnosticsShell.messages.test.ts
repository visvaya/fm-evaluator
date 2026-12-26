// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it } from 'vitest';

import {
  formatRelativeTimestamp,
  useDiagnosticsStore
} from '@/features/diagnostics/runtimeDiagnostics';

import { loadCatalogs } from '../test/loadCatalogs';

import { DiagnosticsShell } from './DiagnosticsShell';

const POLISH = /[ąćęłńóśźż]|Brak|Pliki|TAK|temu|Tryb/i;

describe('DiagnosticsShell messages', () => {
  it('shows no Polish text in the English interface', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    await loadCatalogs();
    useDiagnosticsStore.setState({
      profileReport: {
        crossOriginIsolated: false,
        hasIndexedDb: true,
        lowHardware: false,
        profile: 'ts-only',
        reasons: ['profile_reason_no_isolation'],
        saveData: false
      },
      serviceWorkerHealth: {
        backupAvailable: true,
        cachedEntries: 4,
        cacheName: 'fm-cache',
        profile: null,
        swVersion: '1'
      }
    });
    const container = document.createElement('div');
    const root = createRoot(container);

    act(() => root.render(createElement(DiagnosticsShell)));

    expect(container.textContent).not.toMatch(POLISH);
    expect(formatRelativeTimestamp(Date.now() - 2 * 60_000)).toBe('2 minutes ago');
    act(() => root.unmount());
  });
});
