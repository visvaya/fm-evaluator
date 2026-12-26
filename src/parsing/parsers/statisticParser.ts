/**
 * Statistic values (float, can be negative).
 */
import type { ParseFormat, RawValue } from '../parserTypes';

function splitSign(text: string): { digits: string; negative: boolean } {
  if (text.startsWith('-')) return { digits: text.slice(1), negative: true };
  if (text.startsWith('(') && text.endsWith(')')) {
    return { digits: text.slice(1, -1), negative: true };
  }
  return { digits: text, negative: false };
}

/** A statistic read with the file's separators, or null when the cell holds none. */
export function parseStatistic(value: RawValue, format: ParseFormat = {}): null | number {
  if (!value || value === '-' || value === 'N/A') return null;

  const { digits, negative } = splitSign(value.trim());
  let text = digits;

  // Thousands go first: a grouping dot would cut off a decimal comma that had become a dot
  if (format.thousandSeparator) text = text.replaceAll(format.thousandSeparator, '');
  if (format.decimalSeparator === ',') text = text.replace(',', '.');

  // Non-breaking spaces count as white space
  const number = parseFloat(text.replaceAll(/\s+/g, ''));
  if (isNaN(number)) return null;
  return negative ? -number : number;
}
