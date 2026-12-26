// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { showAlertModal, showConfirmModal } from './ldcModalHelpers';

const HOSTILE = '<img src=x data-injected="1">';

describe('ldcModalHelpers', () => {
  afterEach(() => {
    document.body.innerHTML = '';
  });

  it.each([
    ['alert', () => showAlertModal(`Usuń "${HOSTILE}"`, HOSTILE)],
    ['confirm', () => showConfirmModal(`Usuń "${HOSTILE}"`, HOSTILE)]
  ])('renders the %s title and message as text, not markup', (_name, open) => {
    open();

    const dialog = document.querySelector('[role="dialog"]');
    expect(dialog?.querySelector('[data-injected]')).toBeNull();
    expect(dialog?.querySelector('h3')?.textContent).toBe(`Usuń "${HOSTILE}"`);
    expect(dialog?.querySelector('p')?.textContent?.trim()).toBe(HOSTILE);
  });
  it('labels the buttons from the message catalog', () => {
    showConfirmModal('Title', 'Message');

    const labels = [...document.querySelectorAll('button')].map((b) => b.textContent.trim());

    expect(labels).toEqual(['ldc_dialog_cancel', 'ldc_dialog_ok']);
  });
  it('dismisses a confirmation on Escape', () => {
    const onCancel = vi.fn();
    showConfirmModal('Title', 'Message', vi.fn(), onCancel);

    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));

    expect(onCancel).toHaveBeenCalledOnce();
    expect(document.querySelector('[role="dialog"]')).toBeNull();
  });
});
