/**
 * Pins `integer` parsing on both parser paths. No golden fixture
 * reaches this type, so the goldens would not notice a change. The worker
 * runs in the default node environment with comlink's `expose` captured.
 */
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { universalParser } from '../parsing/universalParser';

import type { SchemaInfo } from '../parsing/parserTypes';
import type { ParserApi } from './parser.worker';

let workerApi: ParserApi | undefined;

vi.mock('comlink', () => ({
  expose: (api: ParserApi) => {
    workerApi = api;
  }
}));

beforeAll(async () => {
  await import('./parser.worker');
});

const INTEGER: SchemaInfo = { id: 'basic_age', type: 'integer' };

const integerCases: [string, Record<string, unknown>, null | number][] = [
  ['25', {}, 25],
  ['1,234', { thousandSeparator: ',' }, 1234],
  ['1.234', { thousandSeparator: '.' }, 1234],
  ['1 234', {}, 1234],
  ['12.7', {}, 12],
  ['25 years', {}, 25],
  ['-', {}, null],
  ['', {}, null],
  ['abc', {}, null]
];

function parseWithWorker(value: string, schema: SchemaInfo, ctx: Record<string, unknown>) {
  if (!workerApi) throw new Error('parser.worker.ts did not expose its API');
  return workerApi.parseBatch({ formatContext: ctx, schemaInfo: schema, values: [value] })
    .results[0]?.value;
}

describe.each([
  [
    'fallback UniversalParser',
    (v: string, s: SchemaInfo, c: Record<string, unknown>) =>
      universalParser.parse(v, s, { formatContext: c })
  ],
  ['worker parserApi', parseWithWorker]
])('%s', (_name, parse) => {
  it.each(integerCases)('integer %j with %j -> %j', (value, ctx, expected) => {
    expect(parse(value, INTEGER, ctx)).toBe(expected);
  });
});

describe('worker parseBatch in the node environment', () => {
  // No jsdom here: anything in the worker's import graph that touches window or
  // document at import time would already have failed in beforeAll.
  function batch(values: string[], schemaInfo: SchemaInfo, extra: Record<string, unknown> = {}) {
    if (!workerApi) throw new Error('parser.worker.ts did not expose its API');
    return workerApi.parseBatch(
      structuredClone({ formatContext: {}, schemaInfo, values, ...extra })
    ).results;
  }

  const WAGE: SchemaInfo = { id: 'basic_wage', supportsFrequency: true, type: 'currency' };

  it('has no window or document in scope', () => {
    expect(typeof window).toBe('undefined');
    expect(typeof document).toBe('undefined');
  });

  it('rebuilds the plain normalisation config and normalises wages to yearly', () => {
    const plain = {
      targetWageFrequency: 'yearly'
    };
    expect(batch(['£1,700 p/a', '£100 p/w'], WAGE, { normalizationConfig: plain })).toEqual([
      { value: 1700 },
      { value: 5200 }
    ]);
  });

  it('treats a missing or null config as no normalisation', () => {
    expect(batch(['£100 p/w'], WAGE)).toEqual([{ value: 100 }]);
    expect(batch(['£100 p/w'], WAGE, { normalizationConfig: null })).toEqual([{ value: 100 }]);
  });

  it('answers the ping that the bridge waits for', () => {
    expect(workerApi?.ping()).toBe('pong');
  });

  it('reports a cell it cannot parse without losing the rest of the batch', () => {
    // A number where the export text is expected makes the currency parser throw.
    const VALUE: SchemaInfo = { id: 'basic_transfer_value', type: 'currency' };
    const [bad, good] = batch([], VALUE, { values: [5, '\u00A3100'] });
    expect(bad?.value).toBeNull();
    expect(bad?.error).toContain('TypeError');
    expect(good).toEqual({ value: 100 });
  });

  it('translates enums through the language config', () => {
    const languageConfig = { valueTranslations: { position: { 'O (L)': 'D (L)' } } };
    expect(batch(['O (L)'], { id: 'basic_position', type: 'enum' }, { languageConfig })).toEqual([
      { value: 'D (L)' }
    ]);
  });

  it('returns ISO dates like the shared DateParser', () => {
    expect(batch(['30.6.2025'], { id: 'basic_expires', type: 'date' })).toEqual([
      { value: '2025-06-30' }
    ]);
  });
});
