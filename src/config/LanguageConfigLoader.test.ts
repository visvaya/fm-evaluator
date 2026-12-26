// @vitest-environment jsdom
/**
 * Tests for LanguageConfigLoader
 *
 * LanguageConfigLoader fetches language configuration JSON files,
 * implements caching and deduplication of in-flight requests.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createLanguageConfigLoader, type LanguageConfigLoader } from './languageConfigLoader';

let loader: LanguageConfigLoader;

const mockConfig = (id: string) => ({
  headers: { basic_name: ['Name'], basic_uid: ['UID'] },
  id
});

beforeEach(() => {
  loader = createLanguageConfigLoader();
  // Mock global fetch
  vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => {
  vi.restoreAllMocks();
});

function mockFetchFailure(status: number, statusText: string) {
  (fetch as any).mockResolvedValue({
    ok: false,
    status,
    statusText
  });
}

function mockFetchSuccess(config: any) {
  (fetch as any).mockResolvedValue({
    json: async () => config,
    ok: true
  });
}

describe('LanguageConfigLoader', () => {
  describe('loadLanguageConfig', () => {
    it('should fetch and return config for a language', async () => {
      const config = mockConfig('en');
      mockFetchSuccess(config);

      const result = await loader.loadLanguageConfig('en');
      expect(result).toEqual(config);
      expect(fetch).toHaveBeenCalledWith('/config/languages/en.json');
    });

    it('should cache the result after first load', async () => {
      const config = mockConfig('pl');
      mockFetchSuccess(config);

      await loader.loadLanguageConfig('pl');
      const result = await loader.loadLanguageConfig('pl');

      expect(result).toEqual(config);
      // fetch should only be called once (second call uses cache)
      expect(fetch).toHaveBeenCalledTimes(1);

      // The cache is per language: another one is fetched and does not replace the first.
      mockFetchSuccess(mockConfig('en'));
      expect(await loader.loadLanguageConfig('en')).toEqual(mockConfig('en'));
      expect(await loader.loadLanguageConfig('pl')).toEqual(config);
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('should deduplicate concurrent requests for the same language', async () => {
      const config = mockConfig('de');
      mockFetchSuccess(config);

      const [r1, r2] = await Promise.all([
        loader.loadLanguageConfig('de'),
        loader.loadLanguageConfig('de')
      ]);

      expect(r1).toEqual(config);
      expect(r2).toEqual(config);
      expect(fetch).toHaveBeenCalledTimes(1);
    });

    it('should give each of two languages loaded at once its own config', async () => {
      const answer = (url: string) =>
        Promise.resolve({
          json: () => Promise.resolve(mockConfig(url.includes('/en.json') ? 'en' : 'pl')),
          ok: true
        });
      vi.stubGlobal('fetch', vi.fn(answer));

      const [en, pl] = await Promise.all([
        loader.loadLanguageConfig('en'),
        loader.loadLanguageConfig('pl')
      ]);

      expect(en).toEqual(mockConfig('en'));
      expect(pl).toEqual(mockConfig('pl'));
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('should throw on HTTP error', async () => {
      mockFetchFailure(404, 'Not Found');
      await expect(loader.loadLanguageConfig('xx')).rejects.toThrow(
        'Failed to load language config for xx: 404 Not Found'
      );
    });

    it('should throw on invalid config structure (missing headers)', async () => {
      (fetch as any).mockResolvedValue({
        json: async () => ({ id: 'bad' }), // no headers
        ok: true
      });
      await expect(loader.loadLanguageConfig('bad')).rejects.toThrow(
        'Invalid language config for bad'
      );
    });

    it('should throw on invalid config structure (missing id)', async () => {
      (fetch as any).mockResolvedValue({
        json: async () => ({ headers: {} }), // no id
        ok: true
      });
      await expect(loader.loadLanguageConfig('noid')).rejects.toThrow(
        'Invalid language config for noid'
      );
    });

    it('should reject configs with invalid nested header aliases', async () => {
      (fetch as any).mockResolvedValue({
        json: async () => ({
          headers: { basic_name: ['Name', ''] },
          id: 'broken'
        }),
        ok: true
      });

      await expect(loader.loadLanguageConfig('broken')).rejects.toThrow(
        'Invalid language config for broken'
      );
    });

    it('should clean up loading promise on failure', async () => {
      mockFetchFailure(500, 'Internal Server Error');

      await expect(loader.loadLanguageConfig('fail')).rejects.toThrow('500');
      // A failed load is not kept: the next request fetches again.
      await expect(loader.loadLanguageConfig('fail')).rejects.toThrow('500');
      expect(fetch).toHaveBeenCalledTimes(2);
    });

    it('should wrap fetch TypeError with CORS-friendly message', async () => {
      (fetch as any).mockRejectedValue(new TypeError('Failed to fetch'));
      await expect(loader.loadLanguageConfig('cors')).rejects.toThrow(
        'Cannot load language config for cors'
      );
    });
  });
});
