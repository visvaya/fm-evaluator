// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import Header from '@/components/Header';
import {
  resetDiagnosticsStore,
  useDiagnosticsStore
} from '@/features/diagnostics/runtimeDiagnostics';
import { useTableStore } from '@/store/useTableStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';

import { DiagnosticsShell } from './DiagnosticsShell';

const translateKey = (key: string) => key;

vi.mock('@/hooks/useUiText', () => ({
  useUiText: () => translateKey
}));

const dispatchNetworkEvent = (event: 'offline' | 'online') =>
  act(() => {
    window.dispatchEvent(new Event(event));
  });
const advanceTimers = (ms: number) =>
  act(() => {
    vi.advanceTimersByTime(ms);
  });
// Reads the live region each time: React replaces its content.
const bannerIn = (container: HTMLElement) => container.querySelector('#network-banner');

describe('DiagnosticsShell', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    useTableStore.setState({
      bootstrap: { error: null, ready: true },
      currentEngine: 'Default',
      currentPosition: '',
      mergeMode: 'merge'
    });
    useWorkspaceStore.setState({
      activeRailSection: 'none',
      graphicsEnabled: true,
      isDiagnosticsOpen: false,
      isFileManagerOpen: false,
      isLdcOpen: false,
      isSettingsOpen: false,
      lastFocusedElement: null
    } as any);
    resetDiagnosticsStore();
    useDiagnosticsStore.setState({
      dbHealth: {
        backups: 1,
        lastAudit: Date.now(),
        tables: {
          audit: 1,
          files: 2,
          ldcMappings: 3,
          ldcSettings: 4,
          settings: 5,
          uiState: 6
        },
        version: 5
      },
      profileReport: {
        crossOriginIsolated: true,
        effectiveType: '4g',
        hasIndexedDb: true,
        lowHardware: false,
        profile: 'full',
        reasons: [],
        saveData: false
      },
      serviceWorkerHealth: {
        backupAvailable: true,
        cachedEntries: 4,
        cacheName: 'fm-cache',
        profile: null,
        swVersion: '1.0.0'
      }
    });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
  });

  it('announces going offline and back outside the closed panel', () => {
    vi.useFakeTimers();
    act(() => {
      root.render(createElement(DiagnosticsShell));
    });
    expect(bannerIn(container)?.textContent).toBe('');
    // The note stays for the whole offline time, so it must not take clicks from the page.
    expect(bannerIn(container)?.classList).toContain('pointer-events-none');
    dispatchNetworkEvent('offline');
    expect(bannerIn(container)?.closest('#diagnostics-panel')).toBeNull();
    expect(bannerIn(container)?.textContent).toBe('network_offline');

    // A connection that drops again before the "restored" note ends stays announced.
    dispatchNetworkEvent('online');
    expect(bannerIn(container)?.textContent).toBe('network_restored');
    advanceTimers(1000);
    dispatchNetworkEvent('offline');
    advanceTimers(5000);
    expect(bannerIn(container)?.textContent).toBe('network_offline');

    dispatchNetworkEvent('online');
    advanceTimers(5000);
    expect(bannerIn(container)?.textContent).toBe('');
    vi.useRealTimers();
  });

  it('opens and closes from the header diagnostics button', () => {
    act(() => {
      root.render(
        createElement('div', null, createElement(Header), createElement(DiagnosticsShell))
      );
    });

    const trigger = container.querySelector<HTMLButtonElement>('#toggle-diagnostics-panel');
    const panel = () => container.querySelector<HTMLElement>('#diagnostics-panel');

    expect(panel()?.className).toContain('hidden');

    act(() => {
      trigger?.click();
    });
    expect(panel()?.className).toContain('absolute');
    expect(container.textContent).toContain('Profil FULL');

    act(() => {
      trigger?.click();
    });
    expect(panel()?.className).toContain('hidden');
  });
});
