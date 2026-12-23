// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import App from '@/App';
import { useTableStore } from '@/store/useTableStore';
import { useWorkspaceStore } from '@/store/useWorkspaceStore';
import { bindLegacyUpload } from '@/upload';

// The real file manager and table, so their own drop handlers run before the page's.
const { processFiles } = vi.hoisted(() => ({ processFiles: vi.fn() }));

vi.mock('@/hooks/useDataBoundary', () => ({
  useDataBoundary: () => ({ isProcessing: false, processFiles, runAnalysis: vi.fn() })
}));
vi.mock('@/hooks/useUiText', () => ({ useUiText: () => (key: string) => key }));
vi.mock('@/lib/legacyBootstrap', () => ({
  initializeLegacyBootstrap: () => Promise.resolve()
}));
vi.mock('@/features/workspace/useWorkspaceSurfaceSync', () => ({
  useWorkspaceSurfaceSync: vi.fn()
}));
vi.mock('@/features/workspace/shortcuts', () => ({ useAppShortcuts: vi.fn() }));
vi.mock('@/components/CompatibilityHost', () => ({ CompatibilityHost: () => null }));
vi.mock('@/components/Header', () => ({ default: () => null }));
vi.mock('@/components/LeftRail', () => ({ LeftRail: () => null }));
vi.mock('@/components/ImportStatusBanner', () => ({ ImportStatusBanner: () => null }));
vi.mock('@/features/playerDetails/PlayerDetails', () => ({ PlayerDetails: () => null }));

const file = new File(['<table></table>'], 'stats.html');

// The document-level listener that the running app binds next to React.
function bindFallbackImport() {
  if (!document.querySelector('#files-input')) {
    document.body.insertAdjacentHTML('beforeend', '<input id="files-input" type="file" />');
  }
  bindLegacyUpload();
  const handleFiles = vi.fn();
  window.handleFiles = handleFiles;
  return handleFiles;
}

describe('a file dropped on an element with its own drop handler', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    vi.clearAllMocks();
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
    vi.stubGlobal('processor', { fileStack: [{ name: 'attr.html', type: 'attr' }] });
    useTableStore
      .getState()
      .setData([{ club: '', league: '', name: 'Player', statScore: 0, totalScore: 0, uid: '1' }]);
    useWorkspaceStore.setState({ isFileManagerOpen: true });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    await act(async () => {
      root.render(createElement(App));
      await Promise.resolve();
    });
  });

  afterEach(() => {
    act(() => {
      root.unmount();
    });
    container.remove();
    vi.unstubAllGlobals();
  });

  it.each([
    ['a file card', 'article'],
    ['a table header', 'th[data-col-id]'],
    ['the file manager drop zone', '#react-files-input-modal']
  ])('is imported once when it lands on %s', async (_name, selector) => {
    const target = container.querySelector(selector);
    const event = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { files: [file] } });
    const fallback = bindFallbackImport();
    await act(() => {
      target?.dispatchEvent(event);
      return Promise.resolve();
    });

    expect(target).not.toBeNull();
    expect(processFiles).toHaveBeenCalledTimes(1);
    expect(fallback).not.toHaveBeenCalled();
  });

  it('is imported once when it lands on a dialog outside the page', () => {
    const fallback = bindFallbackImport();
    const dialog = document.createElement('div');
    document.body.append(dialog);
    const event = new Event('drop', { bubbles: true, cancelable: true });
    Object.defineProperty(event, 'dataTransfer', { value: { files: [file] } });

    act(() => {
      dialog.dispatchEvent(event);
    });
    dialog.remove();

    expect(fallback).toHaveBeenCalledExactlyOnceWith([file]);
    expect(processFiles).not.toHaveBeenCalled();
  });
});
