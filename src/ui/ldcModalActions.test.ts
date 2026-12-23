// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ldcSettings } from '@/config/ldcConfig';

import { resetLdcSettingsAction } from './ldcModalActions';

describe('resetLdcSettingsAction', () => {
  afterEach(() => {
    document.body.innerHTML = '';
    vi.unstubAllGlobals();
  });

  it('resets nothing when the second question is dismissed', async () => {
    vi.stubGlobal('addAudit', vi.fn());
    ldcSettings.alphaBasket = 3;

    const done = resetLdcSettingsAction();
    document.querySelector<HTMLElement>('#modal-confirm-btn')?.click();
    await vi.waitFor(() => expect(document.querySelector('[role="dialog"]')).not.toBeNull());
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    await done;

    expect(ldcSettings.alphaBasket).toBe(3);
  });
});
