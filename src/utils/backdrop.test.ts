// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

import { onBackdropClick } from './backdrop';

const press = (element: Element) =>
  element.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));

describe('onBackdropClick', () => {
  it('dismisses only when the press also started on the backdrop', () => {
    const backdrop = document.createElement('div');
    const field = document.createElement('input');
    backdrop.append(field);
    const dismiss = vi.fn();
    onBackdropClick(backdrop, dismiss);

    press(field);
    backdrop.click();
    field.click();
    expect(dismiss).not.toHaveBeenCalled();

    press(backdrop);
    backdrop.click();
    expect(dismiss).toHaveBeenCalledOnce();
  });
});
