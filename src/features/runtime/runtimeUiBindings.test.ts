// @vitest-environment jsdom
import { beforeEach, describe, expect, it, vi } from 'vitest';

const renderLanguageDropdown = vi.fn();
const onLocaleChange = vi.fn();
const createFocusTrap = vi.fn();

vi.mock('@/i18n', () => ({
  default: {
    onLocaleChange,
    renderLanguageDropdown
  }
}));

vi.mock('@/ui/focusTrap', () => ({
  createFocusTrap
}));

describe('runtimeUiBindings', () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    document.body.innerHTML = '';
    delete (window as any).toggleLanguageDropdown;
    delete (window as any).CURRENT_LANGUAGE;
    delete (window as any).updateUI;
  });

  it('installs language bindings and reacts to locale changes', async () => {
    (window as any).CURRENT_LANGUAGE = 'en';
    (window as any).updateUI = vi.fn();

    const { installLanguageBindings } = await import('./runtimeUiBindings');

    installLanguageBindings();

    expect(renderLanguageDropdown).toHaveBeenCalledWith('language-dropdown');
    expect(typeof (window as any).toggleLanguageDropdown).toBe('function');
    expect(onLocaleChange).toHaveBeenCalledOnce();

    const localeHandler = onLocaleChange.mock.calls[0][0] as (locale: string) => void;
    localeHandler('pl');

    expect((window as any).CURRENT_LANGUAGE).toBe('pl');
    expect((window as any).updateUI).toHaveBeenCalledOnce();
    expect(renderLanguageDropdown).toHaveBeenCalledTimes(2);
  });

  it('traps focus in the settings modal, closes it on Escape and returns to the opener', async () => {
    document.body.innerHTML = `
      <button id="settings-btn" type="button">Open</button>
      <div id="settings-modal" class="hidden"><input id="setting-percentile" /></div>
    `;
    const actual = await vi.importActual<{ createFocusTrap: (...args: unknown[]) => unknown }>(
      '@/ui/focusTrap'
    );
    createFocusTrap.mockImplementation(actual.createFocusTrap);
    const openButton = document.querySelector<HTMLButtonElement>('#settings-btn');
    const modal = document.querySelector<HTMLElement>('#settings-modal');

    const { getActiveModalTrap, setupSettingsModalFocusTrap } = await import('./runtimeUiBindings');
    setupSettingsModalFocusTrap();
    // React's handler runs after every listener bound on the button itself.
    document.addEventListener('click', () => modal?.classList.remove('hidden'), { once: true });
    openButton?.focus();
    openButton?.click();

    await vi.waitFor(() => expect(document.activeElement?.id).toBe('setting-percentile'));
    expect(modal?.getAttribute('aria-modal')).toBe('true');

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    await vi.waitFor(() => expect(document.activeElement).toBe(openButton));
    expect(modal?.classList.contains('hidden')).toBe(true);
    expect(modal?.hasAttribute('aria-modal')).toBe(false);
    expect(getActiveModalTrap()).toBeNull();
  });
});
