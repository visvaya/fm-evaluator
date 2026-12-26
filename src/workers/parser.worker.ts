/**
 * ParserWorker - Web Worker for parsing operations
 * Runs the shared UniversalParser off the main thread, so the worker and the
 * main-thread fallback in workerParser.ts give the same results.
 */
import { expose } from 'comlink';

import { universalParser, type ParseContext } from '../parsing/universalParser';

import type {
  BatchParseRequest,
  BatchParseResult,
  ParseResult,
  SchemaInfo
} from '../parsing/parserTypes';

function parseOne(value: string, schemaInfo: SchemaInfo, context: ParseContext): ParseResult {
  try {
    return { value: universalParser.parse(value, schemaInfo, context) };
  } catch (error) {
    return { error: String(error), value: null };
  }
}

const parserApi = {
  parseBatch(request: BatchParseRequest): BatchParseResult {
    const start = performance.now();
    const context = {
      formatContext: request.formatContext,
      languageConfig: request.languageConfig ?? {},
      normalizationConfig: request.normalizationConfig ?? null
    };
    const results = request.values.map((value) => parseOne(value, request.schemaInfo, context));

    return {
      duration: performance.now() - start,
      results
    };
  },

  ping(): string {
    return 'pong';
  }
};

export type ParserApi = typeof parserApi;

expose(parserApi);
