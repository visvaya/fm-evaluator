/**
 * WorkerParser - parses in the Web Worker and falls back to the main thread.
 * Both paths run the same shared UniversalParser.
 */
import { getParserBridge } from '../workerBridge/parserBridge';

import { UniversalParser } from './universalParser.js';

import type {
  BatchParseRequest,
  FormatContext,
  LanguageConfig,
  NormalizationConfig,
  SchemaInfo
} from './parserTypes';

const BATCH_SIZE = 500;

let legacyParser: null | UniversalParser = null;
let workerAvailable: boolean | null = null;

export async function parseBatch(
  values: string[],
  schemaInfo: SchemaInfo,
  formatContext: Partial<FormatContext> = {},
  normalizationConfig: NormalizationConfig | null = null,
  languageConfig: LanguageConfig = {}
): Promise<unknown[]> {
  if (await checkWorkerAvailable()) {
    try {
      const bridge = getParserBridge();
      const results: unknown[] = [];

      for (let i = 0; i < values.length; i += BATCH_SIZE) {
        const request: BatchParseRequest = {
          formatContext,
          languageConfig,
          normalizationConfig: normalizationConfig ?? undefined,
          schemaInfo,
          values: values.slice(i, i + BATCH_SIZE)
        };

        const batchResult = await bridge.parseBatch(request);
        results.push(...batchResult.results.map((r) => r.value));
      }

      return results;
    } catch (error) {
      console.warn('[WorkerParser] Worker batch failed, falling back to main thread:', error);
    }
  }

  return values.map((v) =>
    parseMainThread(v, schemaInfo, formatContext, normalizationConfig, languageConfig)
  );
}

async function checkWorkerAvailable(): Promise<boolean> {
  if (workerAvailable !== null) return workerAvailable;

  try {
    const bridge = getParserBridge();
    await bridge.init();
    workerAvailable = bridge.getState() !== 'error';
  } catch {
    workerAvailable = false;
  }

  return workerAvailable;
}

function getLegacyParser(): UniversalParser {
  legacyParser ??= new UniversalParser();
  return legacyParser;
}

function parseMainThread(
  value: string,
  schemaInfo: SchemaInfo,
  formatContext: Partial<FormatContext>,
  normalizationConfig: NormalizationConfig | null,
  languageConfig: LanguageConfig
): unknown {
  return getLegacyParser().parse(
    value,
    schemaInfo,
    formatContext,
    normalizationConfig,
    languageConfig
  );
}

// The legacy import code reads the parser from window
(window as any).WorkerParser = { parseBatch };
