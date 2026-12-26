/**
 * Attribute values (1-20, ranges included).
 */
import type { RawValue } from '../parserTypes';

const clampAttribute = (value: number): number => Math.max(1, Math.min(20, Math.round(value)));

// "12-15", a scouted range, counts as its mean; null when the text is not two integers.
function rangeMean(text: string): null | number {
  const parts = text.split('-');
  if (parts.length !== 2) return null;
  const [first = NaN, second = NaN] = parts.map((part) => parseInt(part.trim(), 10));
  return isNaN(first) || isNaN(second) ? null : Math.round((first + second) / 2);
}

/** An attribute of 1-20, or null when the cell holds none. */
export function parseAttribute(value: RawValue): null | number {
  if (!value || value === '-' || value === 'N/A') return null;

  const text = value.trim();
  const number = rangeMean(text) ?? parseInt(text, 10);
  return isNaN(number) ? null : clampAttribute(number);
}
