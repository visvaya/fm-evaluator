// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';

import { setLocale } from '@/i18n';

import { loadCatalogs } from '../test/loadCatalogs';

import { SettingsShell } from './SettingsShell';

vi.mock('@/storage/db', () => ({ saveSettings: vi.fn() }));
vi.mock('@/lib/legacyActionBridge', () => ({ rerunCurrentAnalysis: vi.fn() }));
vi.mock('@/lib/reactTableCompat', () => ({ requestTableSync: vi.fn() }));

describe('SettingsShell messages', () => {
  it('follows the interface language', async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    await loadCatalogs();
    const container = document.createElement('div');
    const root = createRoot(container);
    act(() => root.render(createElement(SettingsShell)));

    expect(container.textContent).toContain('Minimum minutes');
    expect(container.textContent).not.toMatch(/[ąćęłńóśźż]/i);
    expect(container.querySelector('button')?.getAttribute('aria-label')).toBe('Close');

    await act(() => setLocale('pl'));

    expect(container.textContent).toContain('Minimalna liczba minut');
    act(() => root.unmount());
  });
});
