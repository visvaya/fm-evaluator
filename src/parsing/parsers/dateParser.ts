/**
 * DateParser - Parses date values according to detected format
 *
 * Returns ISO calendar dates (`YYYY-MM-DD` strings), never `Date` objects.
 *
 * Supports formats (any of the separators /, . or - is accepted):
 * - DD/MM/YYYY
 * - MM/DD/YYYY
 * - YYYY/MM/DD
 *
 * A trailing parenthesised suffix, as FM appends to DoB (`16.9.1992 (31 years old)`,
 * `25.1.2006 (18 l.)`), is stripped before matching.
 */

import type { ParseFormat, RawValue } from '../parserTypes';

/** A date with the day or the month first; its year has four digits or two. */
export const DAY_MONTH_DATE = /^(\d{1,2})[/\-.](\d{1,2})[/\-.](\d{4}|\d{2})$/;
const DATE_SEPARATORS = /[/\-.]/;
const DAY_FIRST = new Set(['DD-MM', 'DD.MM', 'DD/MM']);
const MONTH_FIRST = new Set(['MM-DD', 'MM.DD', 'MM/DD']);
const YEAR_FIRST = new Set(['YYYY-MM-DD', 'YYYY.MM.DD', 'YYYY/MM/DD']);

/**
 * Remove a trailing `(...)` suffix, e.g. the age FM appends to a date of birth.
 * Implemented without a regex to keep it linear on arbitrary input.
 * @param str - Raw input
 * @returns Input without the suffix, trimmed
 */
export function stripTrailingParenthetical(str: string): string {
  const text = str.trim();
  if (!text.endsWith(')')) return text;
  const open = text.lastIndexOf('(');
  if (open <= 0) return text;
  return text.slice(0, open).trim();
}

/**
 * Expand a 2-digit year (< 50 -> 2000s, >= 50 -> 1900s).
 * @param year - Year as written
 * @returns Full year
 */
function expandTwoDigitYear(year: number): number {
  if (year >= 100) return year;
  return year < 50 ? year + 2000 : year + 1900;
}

/**
 * Build an ISO date string after validating the calendar fields.
 * @param year - Full or 2-digit year
 * @param month - 1-based month
 * @param day - Day of month
 * @returns `YYYY-MM-DD` or null if invalid
 */
function toIsoDate(year: number, month: number, day: number): null | string {
  if (isNaN(day) || isNaN(month) || isNaN(year)) {
    return null;
  }

  const fullYear = expandTwoDigitYear(year);

  const date = new Date(Date.UTC(fullYear, month - 1, day));
  if (
    date.getUTCFullYear() !== fullYear ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    return null;
  }

  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  return `${String(fullYear).padStart(4, '0')}-${mm}-${dd}`;
}

// A four digit year in front leaves only one reading, whatever format the file or user chose.
function formatFor(firstPart: number, format: ParseFormat): string {
  if (firstPart >= 1000) return 'YYYY/MM/DD';
  // A date format without an order is read by auto-detection
  return format.dateFormat ? (format.dateFormat.format ?? '') : 'DD/MM';
}

// DD/MM/YYYY is also the reading of an ambiguous date; MM/DD only where the second part is no month.
function detectAndParse(text: string): null | string {
  const match = DAY_MONTH_DATE.exec(text);
  if (!match) return null;

  const [, first = NaN, second = NaN, year = NaN] = match.map(Number);
  if (first <= 12 && second > 12) return toIsoDate(year, first, second);
  return toIsoDate(year, second, first);
}

/** The calendar date of a cell as `YYYY-MM-DD`, or null when it holds none. */
export function parseDate(value: RawValue, format: ParseFormat = {}): null | string {
  if (!value || value === '-' || value === 'N/A') return null;

  const text = stripTrailingParenthetical(value);
  if (text === '' || text === '-' || text === 'N/A') return null;

  const parts = text.split(DATE_SEPARATORS).map((part) => parseInt(part, 10));
  if (parts.length < 3) return null;
  const [first = NaN, second = NaN, third = NaN] = parts;

  const order = formatFor(first, format);
  if (DAY_FIRST.has(order)) return toIsoDate(third, second, first);
  if (MONTH_FIRST.has(order)) return toIsoDate(third, first, second);
  if (YEAR_FIRST.has(order)) return toIsoDate(first, second, third);
  return detectAndParse(text);
}
