/**
 * LanguageConfigLoader - loads the header configuration of an export language from its JSON file
 */
import {
  formatValidationErrors,
  validateLanguageConfig,
  type LanguageConfig
} from '../schema/contracts';

async function fetchConfig(languageId: string): Promise<LanguageConfig> {
  try {
    const response = await fetch(`/config/languages/${languageId}.json`);

    if (!response.ok) {
      throw new Error(
        `Failed to load language config for ${languageId}: ${response.status} ${response.statusText}`
      );
    }

    const config: unknown = await response.json();
    const validationResult = validateLanguageConfig(config);

    if ('errors' in validationResult) {
      const errorSummary = formatValidationErrors(validationResult.errors).join(', ');
      throw new Error(`Invalid language config for ${languageId}: ${errorSummary}`);
    }

    return validationResult.data;
  } catch (error) {
    // Enhanced error message for CORS issues
    if (
      error instanceof Error &&
      (error.message.includes('Failed to fetch') || error.name === 'TypeError')
    ) {
      throw new Error(
        `Cannot load language config for ${languageId}. ` +
          `If running locally (file://), use a local HTTP server (e.g., 'python -m http.server 8000'). ` +
          `Original error: ${error.message}`,
        { cause: error }
      );
    }
    throw error;
  }
}

/** A loader with its own cache; concurrent requests for one language share a fetch. */
export function createLanguageConfigLoader() {
  const cache = new Map<string, LanguageConfig>();
  const loading = new Map<string, Promise<LanguageConfig>>();

  const load = async (languageId: string): Promise<LanguageConfig> => {
    try {
      const config = await fetchConfig(languageId);
      cache.set(languageId, config);
      return config;
    } finally {
      loading.delete(languageId);
    }
  };

  const loadLanguageConfig = async (languageId: string): Promise<LanguageConfig> => {
    const cached = cache.get(languageId);
    if (cached) return cached;

    const running = loading.get(languageId);
    if (running !== undefined) return running;

    const started = load(languageId);
    loading.set(languageId, started);
    return started;
  };

  return {
    /** Forgets one language, or every language. */
    clearCache(languageId: null | string = null): void {
      if (languageId) cache.delete(languageId);
      else cache.clear();
    },
    getCachedConfig: (languageId: string): LanguageConfig | null => cache.get(languageId) ?? null,
    loadLanguageConfig,
    async preloadConfigs(languageIds: readonly string[]): Promise<Record<string, LanguageConfig>> {
      const entries = await Promise.all(
        languageIds.map(async (id) => [id, await loadLanguageConfig(id)] as const)
      );
      return Object.fromEntries(entries);
    }
  };
}

export type LanguageConfigLoader = ReturnType<typeof createLanguageConfigLoader>;

window.createLanguageConfigLoader = createLanguageConfigLoader;
