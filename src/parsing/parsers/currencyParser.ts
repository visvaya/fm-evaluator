/**
 * CurrencyParser - Parses currency values with support for all negative formats
 *
 * Supports negative formats:
 * - (€1,000) - parentheses
 * - -€1,000 - minus at start
 * - €-1,000 - minus after symbol
 * - €1,000- - minus at end (if not thousand separator)
 * - And more...
 */
import { splitUnit } from '../moneyUnits';

import type { LanguageConfig, ParseFormat, RawValue } from '../parserTypes';

export interface MoneyRange {
  high: number;
  low: number;
}

const NBSP = '\u00A0';
const RANGE_SEPARATORS = [' - ', ' – '];
const DIGIT = /\d/;
const UNKNOWN_AMOUNTS = new Set(['-', 'N/A', 'Nieznane', 'Nieznany', 'Nieznana', 'Unknown']);

// "9K € - 35K €" -> ["9K €", "35K €"]; null unless both sides hold a digit.
function splitRange(text: string): [string, string] | null {
  for (const separator of RANGE_SEPARATORS) {
    const at = text.indexOf(separator);
    if (at === -1) continue;
    const low = text.slice(0, at);
    const high = text.slice(at + separator.length);
    if (DIGIT.test(low) && DIGIT.test(high)) return [low, high];
  }
  return null;
}

/** Bounds of a money range such as "9K € - 35K €", read with the export language's units. */
export function parseCurrencyRange(
  rawValue: unknown,
  format: ParseFormat = {},
  languageConfig: LanguageConfig = {}
): MoneyRange | null {
  if (typeof rawValue !== 'string') return null;
  const range = splitRange(rawValue.trim().replaceAll(NBSP, ' '));
  if (!range) return null;
  const low = parseCurrency(range[0], format, languageConfig);
  const high = parseCurrency(range[1], format, languageConfig);
  return low === null || high === null ? null : { high, low };
}

// Takes the minus of any negative notation off the amount.
function splitSign(text: string, format: ParseFormat): { amount: string; negative: boolean } {
  // Parentheses: (1,000€)
  if (text.startsWith('(') && text.endsWith(')')) {
    return { amount: text.slice(1, -1), negative: true };
  }
  // Minus at start: -€1,000
  if (text.startsWith('-')) return { amount: text.slice(1), negative: true };
  // Minus at end: €1,000- (but only if it is not the thousand separator)
  if (text.endsWith('-') && format.thousandSeparator !== '-') {
    return { amount: text.slice(0, -1), negative: true };
  }
  // Minus after the currency symbol: €-1,000. A hyphen between digits belongs to a range.
  if (!/\d\s*[-–\u2014]\s*\d/.test(text) && /[€$£¥]\s*-\s*\d/.test(text)) {
    return { amount: text.replace(/[€$£¥]\s*-\s*/, ''), negative: true };
  }
  return { amount: text, negative: false };
}

// The number of an amount without its sign, with the unit of the export language applied.
function parseAmount(
  amount: string,
  format: ParseFormat,
  languageConfig: LanguageConfig
): null | number {
  // The unit right after the last digit ("1.5K", "1.6 tys.", "1.3万/年"). What follows it goes,
  // and so do the spaces that may group the digits.
  const { multiplier, number } = splitUnit(amount, languageConfig.multipliers);
  let text = number.replaceAll(/\s+/g, '');

  // Remove thousand separators first, so a dot that groups thousands cannot swallow the decimal
  // comma after it has become a dot ("1.234,5" -> "1234,5" -> "1234.5")
  if (format.thousandSeparator) text = text.replaceAll(format.thousandSeparator, '');
  if (format.decimalSeparator === ',') text = text.replace(',', '.');

  const value = parseFloat(text.replaceAll(/[^\d.]/g, ''));
  return isNaN(value) ? null : value * multiplier;
}

/** A money amount in the units of the file, or null when the cell holds none. */
export function parseCurrency(
  rawValue: RawValue,
  format: ParseFormat = {},
  languageConfig: LanguageConfig = {}
): null | number {
  if (!rawValue || UNKNOWN_AMOUNTS.has(rawValue)) return null;

  // A range may be separated by non-breaking spaces, which the range split does not see.
  const spaced = rawValue.trim().replaceAll(NBSP, ' ');

  // FM shows a scouted value as a range, "9K € - 35K €"; it counts as its midpoint, as an
  // attribute range counts as its mean.
  if (splitRange(spaced)) {
    const bounds = parseCurrencyRange(spaced, format, languageConfig);
    return bounds === null ? null : (bounds.low + bounds.high) / 2;
  }

  const { amount, negative } = splitSign(spaced, format);
  const value = parseAmount(amount, format, languageConfig);
  if (value === null) return null;
  return negative ? -value : value;
}
