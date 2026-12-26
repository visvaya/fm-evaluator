// @vitest-environment jsdom
/**
 * Tests for all 6 specialized parsers + UniversalParser router
 *
 * The six value parsers and UniversalParser are imported directly.
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';

import { validateLanguageConfig, type LanguageConfig } from '../../schema/contracts';
import { universalParser } from '../universalParser';

import { parseAttribute } from './attributeParser';
import { parseCurrency, parseCurrencyRange } from './currencyParser';
import { parseDate } from './dateParser';
import { parseStatistic } from './statisticParser';
import { parseWage } from './wageParser';

// ============================================================================
// AttributeParser
// ============================================================================

describe('AttributeParser', () => {
  it('should parse single integer', () => {
    expect(parseAttribute('14')).toBe(14);
    expect(parseAttribute('1')).toBe(1);
    expect(parseAttribute('20')).toBe(20);
  });

  it('should clamp to 1-20', () => {
    expect(parseAttribute('0')).toBe(1);
    expect(parseAttribute('25')).toBe(20);
    expect(parseAttribute('-3')).toBe(1);
  });

  it('should parse ranges and average them', () => {
    expect(parseAttribute('7-14')).toBe(11); // (7+14)/2 = 10.5 → 11
    expect(parseAttribute('1-20')).toBe(11); // (1+20)/2 = 10.5 → 11
    expect(parseAttribute('10-10')).toBe(10);
  });

  it('should return null for empty / null / dash / N/A', () => {
    expect(parseAttribute('')).toBeNull();
    expect(parseAttribute(null)).toBeNull();
    expect(parseAttribute(undefined)).toBeNull();
    expect(parseAttribute('-')).toBeNull();
    expect(parseAttribute('N/A')).toBeNull();
  });

  it('should return null for non-numeric strings', () => {
    expect(parseAttribute('abc')).toBeNull();
    expect(parseAttribute('Bardzo mocna')).toBeNull();
  });

  it('should trim whitespace', () => {
    expect(parseAttribute('  12  ')).toBe(12);
  });
});

// ============================================================================
// CurrencyParser
// ============================================================================

describe('CurrencyParser', () => {
  it('should parse plain number', () => {
    expect(parseCurrency('1000')).toBe(1000);
  });

  it('should handle K/M multipliers from languageConfig', () => {
    const langConfig = { multipliers: { K: 1000, M: 1000000 } };
    expect(parseCurrency('1.2M', {}, langConfig)).toBe(1200000);
    expect(parseCurrency('850K', {}, langConfig)).toBe(850000);
  });

  it('should remove currency symbols (€, $, £, ¥, zł)', () => {
    expect(parseCurrency('€1000')).toBe(1000);
    expect(parseCurrency('$500')).toBe(500);
    expect(parseCurrency('£250')).toBe(250);
  });

  it('should handle negative via parentheses', () => {
    expect(parseCurrency('(€500)')).toBe(-500);
  });

  it('should handle negative via leading minus', () => {
    expect(parseCurrency('-€500')).toBe(-500);
  });

  it('should handle negative via trailing minus', () => {
    expect(parseCurrency('€500-')).toBe(-500);
  });

  it('should handle negative via minus after symbol', () => {
    expect(parseCurrency('€-500')).toBe(-500);
  });

  it('should handle comma decimal separator (Polish style)', () => {
    const fmt = { decimalSeparator: ',' };
    expect(parseCurrency('1,2', fmt, { multipliers: { M: 1000000 } })).toBe(1.2);
  });

  it('should return null for empty / null / dash / N/A', () => {
    expect(parseCurrency('')).toBeNull();
    expect(parseCurrency(null)).toBeNull();
    expect(parseCurrency('-')).toBeNull();
    expect(parseCurrency('N/A')).toBeNull();
  });

  it('should remove NBSP (non-breaking space)', () => {
    expect(parseCurrency('1\u00A0000')).toBe(1000);
  });

  it('keeps the multiplier when the zloty sign follows the amount', () => {
    const fmt = { decimalSeparator: ',' };
    const lang = { multipliers: { K: 1000, M: 1000000 } };
    expect(parseCurrency('1,5M z\u0142', fmt, lang)).toBe(1500000);
    expect(parseCurrency('250K z\u0142', fmt, lang)).toBe(250000);
  });

  it('keeps the decimal comma when the dot groups thousands', () => {
    const fmt = { decimalSeparator: ',', thousandSeparator: '.' };
    const lang = { multipliers: { M: 1000000 } };
    expect(parseCurrency('1,5M \u20AC', fmt, lang)).toBe(1500000);
    expect(parseCurrency('1.234,5 \u20AC', fmt, lang)).toBe(1234.5);
  });
});

// Money cells of real exports, read with the shipped language configs. Every export used a dot
// for decimals and a comma for thousands.
const LANGUAGES_DIR = path.join(
  fileURLToPath(import.meta.url),
  '..',
  '..',
  '..',
  '..',
  'public',
  'config',
  'languages'
);
const EXPORT_FORMAT = { decimalSeparator: '.', thousandSeparator: ',' };
const languageConfig = (id: string): LanguageConfig => {
  const file = readFileSync(path.join(LANGUAGES_DIR, `${id}.json`), 'utf8');
  const result = validateLanguageConfig(JSON.parse(file));
  if (!result.success) throw new Error(`${id}: invalid language config`);
  return result.data;
};
const parse = (id: string, cell: string): unknown =>
  parseCurrency(cell, EXPORT_FORMAT, languageConfig(id));
const bounds = (id: string, cell: string): unknown =>
  parseCurrencyRange(cell, EXPORT_FORMAT, languageConfig(id));
const wage = (id: string, cell: string): unknown =>
  parseWage(cell, EXPORT_FORMAT, null, languageConfig(id));

describe('CurrencyParser with the language configs', () => {
  it.each([
    ['1.900kr', 1900],
    ['1.900K\u010D', 1900],
    ['250Kkr', 250_000],
    ['1,5Mkr', 1_500_000]
  ])('does not take the currency of %s for a thousand unit', (raw, expected) => {
    const context = { decimalSeparator: ',', thousandSeparator: '.' };
    expect(parseCurrency(raw, context, languageConfig('da'))).toBe(expected);
  });

  it.each([
    ['en', '1.5K \u20AC', 1500],
    ['da', '1.6K \u20AC', 1600],
    ['el', '1.5\u03C7. \u20AC', 1500],
    ['es', '1.6m \u20AC', 1600],
    ['it', '1.5m \u20AC', 1500],
    ['ja', '1.5\u5343 \u20AC', 1500],
    ['ko', '1.4\uB9CC \u20AC', 14_000],
    ['no', '1,600 \u20AC', 1600],
    ['pl', '1.6 tys. \u20AC', 1600],
    ['pt', '1.6m \u20AC', 1600],
    ['ru', '1.5\u0442\u044B\u0441. \u20AC', 1500],
    ['sv', '1.6t \u20AC', 1600],
    ['tr', '1.5B \u20AC', 1500],
    ['zh', '1.4\u4E07 \u20AC', 14_000]
  ])('reads the %s thousands unit in %s', (id, cell, value) => {
    expect(parse(id, cell)).toBe(value);
  });

  it.each([
    ['de', '1.5 Mio. \u20AC', 1_500_000],
    ['es', '250 mil \u20AC', 250_000],
    ['nl', '1.5 mln \u20AC', 1_500_000],
    ['pl', '1.5 mln \u20AC', 1_500_000],
    ['sv', '250 tn \u20AC', 250_000],
    ['ja', '10\u4E07\u5186', 100_000]
  ])('reads the %s unit word in %s', (id, cell, value) => {
    expect(parse(id, cell)).toBe(value);
  });

  it.each(['250 MXN', '250 BGN', '250 MYR', '250 KRW', '250 TRY', '250MXN'])(
    'reads no unit in the currency code of %s',
    (cell) => {
      expect(parse('en', cell)).toBe(250);
    }
  );

  it.each([
    ['en', '9K \u20AC - 35K \u20AC', 22_000],
    ['en', '500 \u20AC - 6K \u20AC', 3250],
    ['fr', '14K \u20AC - 140K \u20AC', 77_000],
    ['ja', '9\u5343 \u20AC - 3.5\u4E07 \u20AC', 22_000],
    ['ko', '0 \u20AC - 7\uB9CC \u20AC', 35_000],
    ['ko', '1500 \u20AC - 4500 \u20AC', 3000],
    ['no', '14,000 \u20AC - 140,000 \u20AC', 77_000],
    ['pl', '14 tys. \u20AC - 140 tys. \u20AC', 77_000],
    ['tr', '14B \u20AC - 140B \u20AC', 77_000]
  ])('reads a %s range %s as its midpoint', (id, cell, value) => {
    expect(parse(id, cell)).toBe(value);
  });

  it('reads a range whose dash sits between non-breaking spaces', () => {
    const nbsp = String.fromCodePoint(0xa0);
    expect(parse('en', `9K${nbsp}€${nbsp}-${nbsp}35K${nbsp}€`)).toBe(22_000);
  });

  it('gives the bounds of a range in the units of its language', () => {
    expect(bounds('es', '14m € - 140m €')).toEqual({ high: 140_000, low: 14_000 });
    expect(bounds('ko', '1.4만 € - 14만 €')).toEqual({ high: 140_000, low: 14_000 });
    expect(bounds('en', '1.5K €')).toBeNull();
    expect(bounds('en', 'Unknown')).toBeNull();
  });

  it('keeps a minus after the currency sign negative', () => {
    expect(parse('en', '\u20AC -500')).toBe(-500);
  });

  it.each([
    ['en', '1,700 \u20AC p/a', 1700],
    ['ko', '\uC5F0\uBD09 1.3\uB9CC \u20AC', 13_000],
    ['tr', '1,700 \u20AC y\u0131ll\u0131k', 1700],
    ['zh', '1.3\u4E07 \u20AC/\u5E74', 13_000]
  ])('reads the %s yearly wage %s', (id, cell, value) => {
    expect(wage(id, cell)).toBe(value);
  });
});

// ============================================================================
// StatisticParser
// ============================================================================

describe('StatisticParser', () => {
  it('removes dot thousands before reading the decimal comma', () => {
    const context = { decimalSeparator: ',', thousandSeparator: '.' };
    expect(parseStatistic('1.234,5', context)).toBe(1234.5);
    expect(parseStatistic('-1.234,5', context)).toBe(-1234.5);
  });

  it('should parse integer', () => {
    expect(parseStatistic('42')).toBe(42);
  });

  it('should parse float', () => {
    expect(parseStatistic('7.18')).toBe(7.18);
  });

  it('should handle comma decimal (Polish)', () => {
    expect(parseStatistic('7,18', { decimalSeparator: ',' })).toBe(7.18);
  });

  it('should handle negative with leading minus', () => {
    expect(parseStatistic('-3.5')).toBe(-3.5);
  });

  it('should handle negative with parentheses', () => {
    expect(parseStatistic('(5)')).toBe(-5);
  });

  it('should remove thousand separators', () => {
    expect(parseStatistic('2,580', { thousandSeparator: ',' })).toBe(2580);
  });

  it('should remove a dot thousand separator literally', () => {
    expect(parseStatistic('1.234.567', { thousandSeparator: '.' })).toBe(1234567);
  });

  it('should remove NBSP', () => {
    expect(parseStatistic('2\u00A0580')).toBe(2580);
  });

  it('should return null for empty / null / dash / N/A', () => {
    expect(parseStatistic('')).toBeNull();
    expect(parseStatistic(null)).toBeNull();
    expect(parseStatistic('-')).toBeNull();
    expect(parseStatistic('N/A')).toBeNull();
  });
});

// ============================================================================
// DateParser
// ============================================================================

describe('DateParser', () => {
  it('should parse DD.MM.YYYY format to an ISO string', () => {
    const result = parseDate('12.3.1997', { dateFormat: { format: 'DD/MM', separator: '.' } });
    expect(result).toBe('1997-03-12');
  });

  it('should parse MM/DD/YYYY format', () => {
    const result = parseDate('3/12/1997', { dateFormat: { format: 'MM/DD', separator: '/' } });
    expect(result).toBe('1997-03-12');
  });

  it('should parse YYYY-MM-DD format', () => {
    const result = parseDate('1997-03-12', {
      dateFormat: { format: 'YYYY-MM-DD', separator: '-' }
    });
    expect(result).toBe('1997-03-12');
  });

  it.each(['DD/MM', 'MM/DD', 'AMBIGUOUS'])('reads a year first date under %s', (format) => {
    const context = { dateFormat: { format, separator: '-' } };
    expect(parseDate('2000-06-25', context)).toBe('2000-06-25');
  });

  it('should accept any of the separators . / - regardless of the detected one', () => {
    const ctx = { dateFormat: { format: 'DD/MM', separator: '/' } };
    expect(parseDate('30.6.2025', ctx)).toBe('2025-06-30');
    expect(parseDate('30-6-2025', ctx)).toBe('2025-06-30');
    expect(parseDate('30/6/2025', ctx)).toBe('2025-06-30');
  });

  it('should strip a trailing parenthesised age suffix', () => {
    const ctx = { dateFormat: { format: 'DD/MM', separator: '.' } };
    expect(parseDate('16.9.1992 (31 years old)', ctx)).toBe('1992-09-16');
    expect(parseDate('25.1.2006 (18 l.)', ctx)).toBe('2006-01-25');
  });

  it('should handle 2-digit years (< 50 -> 2000s, >= 50 -> 1900s)', () => {
    const result1 = parseDate('1.1.25', { dateFormat: { format: 'DD/MM', separator: '.' } });
    expect(result1).toBe('2025-01-01');

    const result2 = parseDate('1.1.97', { dateFormat: { format: 'DD/MM', separator: '.' } });
    expect(result2).toBe('1997-01-01');
  });

  it('should default to DD/MM when no format context is given', () => {
    expect(parseDate('25/3/1997')).toBe('1997-03-25');
  });

  it('should auto-detect when format is ambiguous', () => {
    const ctx = { dateFormat: { format: 'AMBIGUOUS', separator: '/' } };
    // 25 > 12 in the first slot: DD/MM; in the second slot: MM/DD
    expect(parseDate('25/3/1997', ctx)).toBe('1997-03-25');
    expect(parseDate('3/25/1997', ctx)).toBe('1997-03-25');
    expect(parseDate('16.9.1992 (31 years old)', ctx)).toBe('1992-09-16');
    expect(parseDate('31/2/2000', ctx)).toBeNull();
  });

  it('should return null for empty / null / dash / N/A', () => {
    expect(parseDate('')).toBeNull();
    expect(parseDate(null)).toBeNull();
    expect(parseDate('-')).toBeNull();
    expect(parseDate('N/A')).toBeNull();
  });

  it('should return null for invalid date (Feb 30)', () => {
    const result = parseDate('30.2.2000', { dateFormat: { format: 'DD/MM', separator: '.' } });
    expect(result).toBeNull();
  });

  it('should return null for too few parts', () => {
    const result = parseDate('12.3', { dateFormat: { format: 'DD/MM', separator: '.' } });
    expect(result).toBeNull();
  });
});

// ============================================================================
// WageParser
// ============================================================================

describe('WageParser', () => {
  const YEARLY = { targetWageFrequency: 'yearly' } as const;

  it('should parse wage as currency value', () => {
    expect(parseWage('18000')).toBe(18000);
  });

  it('keeps the multiplier when a frequency follows the amount', () => {
    const lang = { multipliers: { K: 1000 } };
    expect(parseWage('250K zł p/tyg', { decimalSeparator: ',' }, null, lang)).toBe(250000);
    expect(parseWage('1.5K € p/w', {}, null, lang)).toBe(1500);
  });

  it('reads a dotted frequency abbreviation at the end of the value', () => {
    const lang = { multipliers: { K: 1000 } };
    expect(parseWage('250K zł tyg.', { decimalSeparator: ',' }, YEARLY, lang)).toBe(13000000);
  });

  it('should detect weekly frequency (p/w, p/tyg)', () => {
    expect(parseWage('1000 p/w', {}, YEARLY)).toBe(52000); // 1000 * 52
  });

  it('should detect monthly frequency (p/m, p/mies)', () => {
    // Polish format from fixture: "18 000 € p/m"
    expect(parseWage('18000 p/m', {}, YEARLY)).toBe(216000);
  });

  it('should detect Polish weekly format (p/tyg)', () => {
    expect(parseWage('50000 p/tyg', {}, YEARLY)).toBe(2600000);
  });

  it('should default to yearly when no frequency indicator', () => {
    expect(parseWage('100000', {}, YEARLY)).toBe(100000);
  });

  it('should return null for empty input', () => {
    expect(parseWage('')).toBeNull();
    expect(parseWage(null)).toBeNull();
    expect(parseWage('-')).toBeNull();
  });
});

// ============================================================================
// UniversalParser (routing)
// ============================================================================

describe('UniversalParser', () => {
  it('should route attribute type to AttributeParser', () => {
    expect(universalParser.parse('14', { type: 'attribute' })).toBe(14);
    expect(universalParser.parse('7-14', { type: 'attribute' })).toBe(11);
  });

  it('should route statistic type to StatisticParser', () => {
    expect(universalParser.parse('7.18', { type: 'statistic' })).toBe(7.18);
  });

  it('should route currency type to CurrencyParser', () => {
    expect(universalParser.parse('1000', { type: 'currency' })).toBe(1000);
  });

  it('should route currency with supportsFrequency to WageParser', () => {
    const result = universalParser.parse('1000', { supportsFrequency: true, type: 'currency' });
    expect(result).toBe(1000);
  });

  it('should route date type to DateParser', () => {
    const result = universalParser.parse(
      '12.3.1997',
      { type: 'date' },
      { formatContext: { dateFormat: { format: 'DD/MM', separator: '.' } } }
    );
    expect(result).toBe('1997-03-12');
  });

  it('should pass through string type', () => {
    expect(universalParser.parse('hello', { type: 'string' })).toBe('hello');
    expect(universalParser.parse('world', { type: 'string_pass_through' })).toBe('world');
  });

  it('should pass through when no schema', () => {
    expect(universalParser.parse('raw', null)).toBe('raw');
    expect(universalParser.parse('raw')).toBe('raw');
  });

  it('should parse integer type', () => {
    expect(universalParser.parse('42', { type: 'integer' })).toBe(42);
    expect(universalParser.parse('', { type: 'integer' })).toBeNull();
    expect(universalParser.parse('-', { type: 'integer' })).toBeNull();
  });

  it('should parse integer with thousand separators', () => {
    expect(
      universalParser.parse(
        '2,580',
        { type: 'integer' },
        { formatContext: { thousandSeparator: ',' } }
      )
    ).toBe(2580);
  });

  it('should parse enum with translation', () => {
    const langConfig = {
      valueTranslations: {
        foot_strength: { 'Bardzo mocna': 'Very Strong', Słaba: 'Weak' }
      }
    };
    expect(
      universalParser.parse(
        'Bardzo mocna',
        { id: 'basic_left_foot', type: 'enum' },
        { languageConfig: langConfig }
      )
    ).toBe('Very Strong');
  });

  it('should return enum value unchanged if no translation found', () => {
    expect(
      universalParser.parse(
        'Unknown',
        { id: 'basic_left_foot', type: 'enum' },
        { languageConfig: {} }
      )
    ).toBe('Unknown');
  });

  it('should handle unknown type (pass through)', () => {
    expect(universalParser.parse('test', { type: 'unknown_type' })).toBe('test');
  });
});
