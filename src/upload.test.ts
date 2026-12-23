// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { bindLegacyUpload } from './upload';

/** Dispatches a file drop and checks that the browser was kept from opening it. */
function dropOn(target: Element | null, files: File[]) {
  const drop = new Event('drop', { bubbles: true, cancelable: true });
  Object.defineProperty(drop, 'dataTransfer', { value: { files, types: ['Files'] } });
  target?.dispatchEvent(drop);
  expect(drop.defaultPrevented).toBe(true);
}

describe('legacy upload binding', () => {
  afterEach(() => {
    delete (window as Partial<Window>).handleFiles;
    document.body.innerHTML = '';
  });

  it('leaves a drop that React handled alone and imports one that nothing handled', () => {
    document.body.innerHTML = '<div id="drop-area"></div><input id="files-input" type="file" />';
    const handleFiles = vi.fn();
    window.handleFiles = handleFiles;
    expect(bindLegacyUpload()).toBe(true);

    const file = new File(['a'], 'a.html');
    const handled = document.querySelector('#drop-area');
    handled?.addEventListener('drop', (event) => event.preventDefault());

    dropOn(handled, [file]);
    dropOn(document.body, []);
    expect(handleFiles).not.toHaveBeenCalled();

    dropOn(document.body, [file]);
    expect(handleFiles).toHaveBeenCalledExactlyOnceWith([file]);
  });
});
