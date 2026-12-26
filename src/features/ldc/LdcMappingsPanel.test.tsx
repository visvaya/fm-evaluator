// @vitest-environment jsdom
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ldcMappingState } from '@/config/ldcConfig';

import { LdcMappingsModal } from './LdcMappingsPanel';

vi.mock('@/i18n', () => ({ t: (key: string) => key, onLocaleChange: () => vi.fn() }));
vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

const storedKey = (name: string, nation: string) => [name, nation].join(String.fromCodePoint(31));

describe('LdcMappingsPanel', () => {
  afterEach(() => {
    ldcMappingState.cache = null;
    document.body.innerHTML = '';
  });

  it('marks a mapping that another spelling of its key replaces', () => {
    ldcMappingState.cache = {
      [storedKey('Source', 'ENG')]: { name: 'Old target', nation: 'Anglia' },
      [storedKey('Source', 'Anglia')]: { name: 'New target', nation: 'Anglia' }
    };
    const host = document.body.appendChild(document.createElement('div'));
    const root = createRoot(host);

    act(() => root.render(<LdcMappingsModal isOpen onRequestClose={vi.fn()} />));

    const marked = [...document.querySelectorAll('#ldc-mappings-list tbody tr')].filter((row) =>
      row.textContent.includes('ldc_mapping_replaced')
    );
    expect(marked).toHaveLength(1);
    expect(marked[0]?.textContent).toContain('Old target');
    act(() => root.unmount());
  });
});
