// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';

import { bindLegacyUpload } from './upload';

describe('legacy upload binding', () => {
  afterEach(() => {
    delete (window as Partial<Window>).handleFiles;
    document.body.innerHTML = '';
  });

  it('leaves file drops to React and only stops the browser from opening the file', () => {
    document.body.innerHTML = '<div id="drop-area"></div><input id="files-input" type="file" />';
    const handleFiles = vi.fn();
    window.handleFiles = handleFiles;
    expect(bindLegacyUpload()).toBe(true);

    for (const target of [document.body, document.querySelector('#drop-area')]) {
      const drop = new Event('drop', { bubbles: true, cancelable: true });
      Object.defineProperty(drop, 'dataTransfer', {
        value: { files: [new File(['a'], 'a.html')], types: ['Files'] }
      });
      target?.dispatchEvent(drop);
      expect(drop.defaultPrevented).toBe(true);
    }

    expect(handleFiles).not.toHaveBeenCalled();
  });
});
