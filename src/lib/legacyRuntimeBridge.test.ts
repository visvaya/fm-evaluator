// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest';

import { initializeLegacyRuntimeBridge } from './legacyRuntimeBridge';

const { catalogs, handleFiles } = vi.hoisted(() => {
  let release!: () => void;
  const loaded = new Promise<void>((resolve) => {
    release = resolve;
  });
  return { catalogs: { loaded, release: () => release() }, handleFiles: vi.fn() };
});

vi.mock('@/i18n', async (importOriginal) => {
  const actual = await importOriginal<{ default: object }>();
  return { ...actual, default: { ...actual.default, init: () => catalogs.loaded } };
});
vi.mock('@/data/handleFiles', () => ({ handleFiles }));
vi.mock('@/bootstrap', () => ({ bootstrapUI: vi.fn() }));
vi.mock('@/runtime', () => ({}));

describe('legacy runtime bridge', () => {
  it('holds a file picked during the bootstrap and imports it once the bootstrap ends', async () => {
    vi.spyOn(console, 'log').mockReturnValue();
    vi.spyOn(console, 'info').mockReturnValue();
    vi.spyOn(console, 'warn').mockReturnValue();
    vi.spyOn(console, 'error').mockReturnValue();
    const input = document.createElement('input');
    input.id = 'files-input';
    input.type = 'file';
    document.body.append(input);
    const file = new File(['<table></table>'], 'stats.html');
    Object.defineProperty(input, 'files', { value: [file] });

    const bootstrap = initializeLegacyRuntimeBridge();
    input.dispatchEvent(new Event('change'));
    await new Promise((resolve) => setTimeout(resolve, 20));

    expect(handleFiles).not.toHaveBeenCalled();

    catalogs.release();
    await bootstrap;

    await vi.waitFor(() => expect(handleFiles).toHaveBeenCalledExactlyOnceWith([file]));
  });
});
