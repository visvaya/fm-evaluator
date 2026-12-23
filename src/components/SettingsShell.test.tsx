// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { defaultSettings } from '@/config/settingsModel';
import { saveSettings } from '@/storage/db';
import { useSettingsStore } from '@/store/useSettingsStore';

import { SettingsShell } from './SettingsShell';

vi.mock('@/storage/db', () => ({ saveSettings: vi.fn(() => Promise.resolve()) }));
vi.mock('@/lib/legacyActionBridge', () => ({ rerunCurrentAnalysis: vi.fn() }));
vi.mock('@/lib/reactTableCompat', () => ({ requestTableSync: vi.fn() }));

describe('SettingsShell', () => {
  it('saves the automatic minimum-minutes threshold as automatic', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    useSettingsStore.setState({ settings: { ...defaultSettings, adaptiveMinMins: 270 } });
    const container = document.createElement('div');
    const root = createRoot(container);
    act(() => {
      root.render(<SettingsShell />);
    });
    const input = container.querySelector<HTMLInputElement>('#setting-min-minutes');

    expect(input?.value).toBe('');
    expect(input?.placeholder).toBe('270');

    await act(async () => {
      container.querySelector<HTMLButtonElement>('#save-settings')?.click();
    });

    expect(saveSettings).toHaveBeenCalledWith(expect.objectContaining({ minMins: null }));
    act(() => {
      root.unmount();
    });
  });

  it('keeps the minutes threshold automatic when the user saves without typing one', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    useSettingsStore.setState({ settings: { ...defaultSettings } });
    useSettingsStore.getState().applySettings({ adaptiveMinMins: 150 });
    const container = document.createElement('div');
    const root = createRoot(container);
    act(() => {
      root.render(<SettingsShell />);
    });
    const input = container.querySelector<HTMLInputElement>('#setting-min-minutes');
    expect(input?.value).toBe('');
    expect(input?.placeholder).toBe('150');

    await act(async () => {
      container.querySelector<HTMLButtonElement>('#save-settings')?.click();
    });

    expect(useSettingsStore.getState().settings.minMins).toBeNull();
    act(() => {
      root.unmount();
    });
  });
});
