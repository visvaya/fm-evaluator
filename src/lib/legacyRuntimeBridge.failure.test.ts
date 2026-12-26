// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

import { useTableStore } from '@/store/useTableStore';

import { initializeLegacyRuntimeBridge } from './legacyRuntimeBridge';

const { handleFiles } = vi.hoisted(() => ({ handleFiles: vi.fn() }));

vi.mock('@/i18n', async (importOriginal) => {
  const actual = await importOriginal<{ default: object }>();
  return {
    ...actual,
    default: { ...actual.default, init: () => Promise.reject(new Error('start failed')) }
  };
});
vi.mock('@/data/handleFiles', () => ({ handleFiles }));

describe('legacy runtime bridge after a failed start', () => {
  it('shows the import error for a picked file', async () => {
    vi.spyOn(console, 'log').mockReturnValue();
    vi.spyOn(console, 'info').mockReturnValue();
    vi.spyOn(console, 'warn').mockReturnValue();
    vi.spyOn(console, 'error').mockReturnValue();
    const input = document.createElement('input');
    input.id = 'files-input';
    input.type = 'file';
    document.body.append(input);
    Object.defineProperty(input, 'files', { value: [new File(['<table></table>'], 'a.html')] });

    const starting = initializeLegacyRuntimeBridge();
    input.dispatchEvent(new Event('change'));
    await expect(starting).rejects.toThrow('start failed');

    await vi.waitFor(() =>
      expect(useTableStore.getState().importStatus).toMatchObject({
        details: ['start failed'],
        kind: 'error'
      })
    );
    expect(handleFiles).not.toHaveBeenCalled();
  });
});
