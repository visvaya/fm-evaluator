// The limits of the import parsers, each value computed by hand.
import { describe, expect, it } from 'vitest';

import { detectFileType } from '../data/detectFileType';
import { parseFeet } from '../data/parseFeet';
import { parseNumber } from '../data/parseNumber';

import { formatInspector } from './formatInspector';
import { createNormalizationConfig, wageMultiplier } from './normalizationConfig';
import { parseAttribute } from './parsers/attributeParser';
import { parseCurrency, parseCurrencyRange } from './parsers/currencyParser';
import { parseDate } from './parsers/dateParser';
import { parseStatistic } from './parsers/statisticParser';
import { splitFrequency } from './parsers/wageParser';

const items = (...values: string[]) => values.map((value) => ({ value }));
const NBSP = String.fromCodePoint(0xa0);
const EN_DASH = String.fromCodePoint(0x2013);

describe('cells', () => {
  it('reads an attribute range only from two numbers', () => {
    expect(parseAttribute('12-15-18')).toBe(12);
  });

  it('reads parentheses as a minus only when both are there', () => {
    expect(parseStatistic('(57)')).toBe(-57);
    expect(parseStatistic('(57')).toBeNull();
    expect(parseCurrency('(57')).toBe(57);
  });

  it('splits a money range at a spaced dash with a number on both sides', () => {
    expect(parseCurrency(`1K ${EN_DASH} 2K`)).toBe(1500);
    expect(parseCurrency(`1K${NBSP}-${NBSP}2K`)).toBe(1500);
    expect(parseCurrencyRange(`1K${NBSP}-${NBSP}2K`)).toEqual({ high: 2000, low: 1000 });
    expect(parseCurrency('€5 - N/A')).toBe(5);
  });

  it('turns a two digit year at 50', () => {
    expect(parseDate('1/2/49')).toBe('2049-02-01');
    expect(parseDate('1/2/50')).toBe('1950-02-01');
  });

  it('reads the month first where the second part is no month', () => {
    const ambiguous = { dateFormat: { format: 'AMBIGUOUS' } };
    expect(parseDate('12/25/2000', ambiguous)).toBe('2000-12-25');
  });

  it('takes a wage period only as a whole word', () => {
    expect(splitFrequency('€5 p/wx').frequency).toBeNull();
  });

  it('leaves a wage as written for a period it does not know', () => {
    const config = createNormalizationConfig();
    Object.assign(config, { targetWageFrequency: 'fortnightly' });
    expect(wageMultiplier(config, 'weekly')).toBe(1);
  });

  it('reads three digits after a separator as a fraction before a unit', () => {
    expect(parseNumber('1,125M')).toBe(1_125_000);
    expect(parseNumber('123.456')).toBe(123.456);
  });

  it('trims the preferred foot', () => {
    expect(parseFeet({ 'Preferred Foot': ' Left ' })).toEqual({ left: 5, right: 1 });
  });
});

describe('separator detection', () => {
  it.each(['1,9500', '0.125'])('reads no thousands separator in %s', (value) => {
    expect(formatInspector.detectThousandSeparator(items(value))).toBeNull();
  });

  it.each([
    ['1.250', '2.5'],
    ['1,250', '2,5']
  ])('reads no thousands separator where %s ties with %s', (grouped, decimal) => {
    expect(formatInspector.detectThousandSeparator(items(grouped, decimal))).toBeNull();
  });

  it('prefers a dot to a space that groups as often', () => {
    expect(formatInspector.detectThousandSeparator(items('1 250', '1.250'))).toBe('.');
  });
});

describe('date order detection', () => {
  it.each([
    { date: '12/01/2000', format: 'AMBIGUOUS' },
    { date: '12/25/2000', format: 'MM/DD' },
    { date: '13/12/2000', format: 'DD/MM' }
  ])('reads $date as $format', ({ date, format }) => {
    expect(formatInspector.detectDateFormat(items(date))?.format).toBe(format);
  });

  it('is sure of a date with the year first', () => {
    expect(formatInspector.detectDateFormat(items('2000-01-02'))?.confidence).toBe(1);
  });
});

// The currency of eleven euro amounts where one, at `at`, is in dollars.
function currencyWithDollarAt(at: number) {
  const rows = Array.from({ length: 11 }, (_, row) => [row === at ? '$1' : '€1']);
  const registry = { get: () => ({ type: 'currency' }) };
  return formatInspector.analyze(rows, { 0: 'money' }, registry, 'f').currencySymbol;
}

describe('sample', () => {
  // 0.5, 1/30 per value up to 0.3, 0.1 for decimals and 0.1 for a currency symbol.
  it.each([
    { confidence: 0.5 + 1 / 30, values: ['5'] },
    { confidence: 0.6 + 1 / 30, values: ['1.5'] },
    { confidence: 0.6 + 1 / 30, values: ['€5'] },
    { confidence: 0.8, values: Array.from({ length: 12 }, () => '5') },
    { confidence: 1, values: Array.from({ length: 12 }, () => '€1.5') }
  ])('is $confidence sure of $values', ({ confidence, values }) => {
    expect(formatInspector.calculateConfidence(items(...values))).toBeCloseTo(confidence, 9);
  });

  it('takes the currency from the first ten values', () => {
    expect(currencyWithDollarAt(9)).toBeNull();
    expect(currencyWithDollarAt(10)).toBe('€');
  });
});

describe('file type', () => {
  const registry = {
    get: (id: string) => ({ type: id.split('_')[0] ?? id }),
    getAllIds: () => ['missing']
  };

  it.each([
    { attributes: 7, statistics: 3 },
    { attributes: 3, statistics: 7 }
  ])('is both at $attributes attributes and $statistics statistics', (counts) => {
    const ids = [
      ...Array.from({ length: counts.attributes }, (_, at) => `attribute_${at}`),
      ...Array.from({ length: counts.statistics }, (_, at) => `statistic_${at}`)
    ];
    const columnMap = Object.fromEntries(ids.map((id, at) => [String(at), id]));
    expect(detectFileType(columnMap, registry).type).toBe('both');
  });
});
