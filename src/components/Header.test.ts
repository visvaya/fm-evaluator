// @vitest-environment jsdom
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { setLocale } from '@/i18n';
import { useTableStore } from '@/store/useTableStore';

import packageJson from '../../package.json' with { type: 'json' };
import { loadCatalogs } from '../test/loadCatalogs';

import Header from './Header';

const { version } = packageJson;

describe('Header', () => {
  let container: HTMLDivElement;
  let root: Root;

  beforeEach(async () => {
    Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
    await loadCatalogs();
    useTableStore.setState({ currentEngine: 'Default', currentPosition: '' });
    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    act(() => {
      root.render(createElement(Header));
    });
  });

  afterEach(() => {
    act(() => root.unmount());
    container.remove();
  });

  it('shows the package version next to the name, outside the truncated name', () => {
    const versionText = `Version ${version}`;
    const versionElement = [...container.querySelectorAll('div')].find(
      (element) => element.textContent === versionText
    );

    expect(container.textContent).toContain(versionText);
    expect(versionElement).toBeDefined();
    expect(versionElement?.closest('.truncate')).toBeNull();
    expect(versionElement?.className).toContain('text-text-muted');
  });

  it('translates the version label', async () => {
    await act(() => setLocale('pl'));

    expect(container.textContent).toContain(`Wersja ${version}`);
  });
});
