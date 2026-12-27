/**
 * WorkerParser - parses in the Web Worker and falls back to the main thread.
 * Both paths run the same shared UniversalParser.
 */
import { getFeatureFlags } from '@/config/featureFlags';

import { getParserBridge } from '../workerBridge/parserBridge';

import { universalParser } from './universalParser';

import type {
  BatchParseRequest,
  LanguageConfig,
  NormalizationConfig,
  ParsedCell,
  ParseFormat,
  SchemaInfo
} from './parserTypes';

const BATCH_SIZE = 500;

let workerAvailable: boolean | null = null;

export async function parseBatch(
  values: string[],
  schemaInfo: SchemaInfo,
  formatContext: ParseFormat = {},
  normalizationConfig: NormalizationConfig | null = null,
  languageConfig: LanguageConfig = {}
): Promise<ParsedCell[]> {
  // Not isEnabled(): in auto mode it asks for cross-origin isolation, which the worker does not need.
  const isSwitchedOff = getFeatureFlags().getState('workerParser') === 'disabled';
  if (!isSwitchedOff && (await checkWorkerAvailable())) {
    try {
      const bridge = getParserBridge();
      const results: ParsedCell[] = [];

      for (let i = 0; i < values.length; i += BATCH_SIZE) {
        const request: BatchParseRequest = {
          formatContext,
          languageConfig,
          normalizationConfig,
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
    universalParser.parse(v, schemaInfo, { formatContext, languageConfig, normalizationConfig })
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

// The legacy import code reads the parser from window
window.WorkerParser = { parseBatch };
