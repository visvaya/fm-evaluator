/**
 * FormatInspector - Detects data formats independently of language
 *
 * KEY PRINCIPLE: FormatContext is per-file, not global. Each file in Merge mode
 * has its own FormatContext. This is critical because a user may upload
 * Attributes.html (PL format, commas) and Stats.html (EN format, dots) -
 * each must have its own context.
 *
 * Separators, date order and wage periods are read from every row: the evidence for them may
 * first appear far down the file. Only confidence and the currency symbol use a small sample.
 */
import { unitAt } from './moneyUnits';
import { stripTrailingParenthetical } from './parsers/dateParser';
import { splitFrequency } from './parsers/wageParser';

import type { FormatContext, WageFrequency } from './parserTypes';

type Cell = null | number | string | undefined;
type DataRow = Readonly<Record<number, Cell>>;
type ColumnMap = Readonly<Record<string, null | string>>;

interface Schema {
  supportsFrequency?: boolean | undefined;
  type: string;
}

interface SchemaLookup {
  get: (schemaId: string) => null | Schema | undefined;
}

/** One cell of the sample or of a column. */
interface Item {
  value: Cell;
}

interface Column {
  index: number;
  schema: Schema;
  schemaId: string;
}

interface SeparatorCounts {
  comma: number;
  dot: number;
  space: number;
}

const SAMPLE_SIZE = 10;
const CURRENCY_SYMBOL = /[€$£¥zł]/;
// The day or the month first; the year has four digits or two.
const DAY_MONTH_DATE = /^\d{1,2}[/\-.]\d{1,2}[/\-.](?:\d{4}|\d{2})$/;

const YEAR_FIRST_DATE = /^\d{4}[/\-.]\d{1,2}[/\-.]\d{1,2}/;
const NUMERIC_TYPES = new Set(['currency', 'integer', 'statistic']);

// A first group of 1-3 digits, a separator and exactly three digits ("1,950"; not "0.125").
const GROUPED_NUMBER = /^[1-9]\d{0,2}([.,\s])\d{3}(?!\d)/;
// One or two digits after a dot or comma, after any thousand groups ("7.5", "1.234,5").
const DECIMAL_NUMBER = /^\d+(?:[.,\s]\d{3})*([.,])\d{1,2}(?!\d)/;

const decimalSeparatorOf = (text: string): string | undefined => DECIMAL_NUMBER.exec(text)?.[1];

function groupSeparatorOf(text: string): string | undefined {
  const match = GROUPED_NUMBER.exec(text);
  // A unit after the three digits ("1,125M") makes them a fraction.
  return match && unitAt(text.slice(match[0].length)) === null ? match[1] : undefined;
}

// The text from its first digit on, without a leading currency symbol or sign.
function numberText(value: Cell): string {
  const text = String(value);
  const start = text.search(/\d/);
  return start === -1 ? '' : text.slice(start);
}

// The date format of a file with no date that starts with a day or a month.
function formatWithoutDayMonthDates(items: readonly Item[]): FormatContext['dateFormat'] {
  return items.some((item) => YEAR_FIRST_DATE.test(String(item.value)))
    ? { confidence: 1, format: 'YYYY/MM/DD', separator: '-' }
    : { confidence: 0.5, format: 'DD/MM', separator: '/' };
}

function dateSeparatorOf(date: string): string {
  if (date.includes('.')) return '.';
  return date.includes('-') ? '-' : '/';
}

/** The order of day and month, told by the dates where one part is over 12. */
function detectDateFormat(sample: readonly Item[]): FormatContext['dateFormat'] {
  const dates = sample
    .map((item) => stripTrailingParenthetical(String(item.value)))
    .filter((value) => DAY_MONTH_DATE.test(value));
  const last = dates.at(-1);
  if (last === undefined) return formatWithoutDayMonthDates(sample);

  const parts = dates.map((date) => date.split(/[/\-.]/).map((part) => parseInt(part, 10)));
  const dayFirst = parts.filter(([first = 0]) => first > 12 && first <= 31).length;
  const monthFirst = parts.filter(([first = 0, second = 0]) => first <= 12 && second > 12).length;
  const separator = dateSeparatorOf(last);

  // Values with both parts up to 12 say nothing about the order, however many there are
  if (dayFirst > monthFirst) {
    return { confidence: dayFirst / dates.length, format: 'DD/MM', separator };
  }
  if (monthFirst > dayFirst) {
    return { confidence: monthFirst / dates.length, format: 'MM/DD', separator };
  }
  return { confidence: 0.5, format: 'AMBIGUOUS', separator };
}

// How many numeric cells hold each separator, as `separatorOf` reads it from one number.
function countSeparators(
  items: readonly Item[],
  separatorOf: (text: string) => string | undefined
): SeparatorCounts {
  const counts = { comma: 0, dot: 0, space: 0 };

  for (const item of items) {
    const separator = separatorOf(numberText(item.value));
    if (separator === '.') counts.dot++;
    else if (separator === ',') counts.comma++;
    else if (separator) counts.space++; // Any space, non-breaking included
  }

  return counts;
}

/** '.' or ','; never the character that separates thousands. */
function detectDecimalSeparator(
  items: readonly Item[],
  thousandSeparator: null | string = null
): string {
  if (thousandSeparator === '.') return ',';
  if (thousandSeparator === ',') return '.';

  const { comma, dot } = countSeparators(items, decimalSeparatorOf);
  return comma > dot ? ',' : '.';
}

function detectThousandSeparator(items: readonly Item[]): null | string {
  const grouped = countSeparators(items, groupSeparatorOf);
  const decimals = countSeparators(items, decimalSeparatorOf);
  // A separator seen at least as often before one or two digits marks decimals, not groups
  const dot = grouped.dot > decimals.dot ? grouped.dot : 0;
  const comma = grouped.comma > decimals.comma ? grouped.comma : 0;

  if (grouped.space > dot && grouped.space > comma) return ' ';
  if (comma > dot) return ',';
  return dot > 0 ? '.' : null;
}

function detectWageFrequencies(items: readonly Item[]): Set<WageFrequency> {
  const frequencies = new Set<WageFrequency>();

  for (const item of items) {
    const { frequency } = splitFrequency(item.value);
    if (frequency) frequencies.add(frequency);
  }

  return frequencies;
}

const numberOfCell = (value: Cell): number =>
  parseFloat(
    String(value)
      .replace(',', '.')
      .replaceAll(/[^\d.-]/g, '')
  );

function isEmptyOrZero(value: Cell): boolean {
  if (!value || value === '-' || value === 'N/A') return true;
  const num = numberOfCell(value);
  return isNaN(num) || num === 0;
}

function isValidAttributeValue(value: Cell): boolean {
  if (!value || value === '-') return false;
  const num = typeof value === 'number' ? Math.trunc(value) : parseInt(value, 10);
  return !isNaN(num) && num >= 1 && num <= 20;
}

function isValidCurrencyValue(value: Cell): boolean {
  if (!value || value === '-') return false;
  const str = String(value);
  // A currency symbol or numeric content
  return CURRENCY_SYMBOL.test(str) || /[\d.,\s-]/.test(str);
}

function isValidFloatValue(value: Cell): boolean {
  if (!value || value === '-') return false;
  return !isNaN(numberOfCell(value));
}

/** The confidence of the detected formats, 0-1, from what the sample shows. */
function calculateConfidence(sample: readonly Item[]): number {
  if (sample.length === 0) return 0;

  let confidence = 0.5; // Base confidence

  // More samples, more confidence
  confidence += Math.min(0.3, sample.length / 30);

  // And clear patterns
  if (sample.some((item) => /[.,]\d{1,2}/.test(String(item.value)))) confidence += 0.1;
  if (sample.some((item) => CURRENCY_SYMBOL.test(String(item.value)))) confidence += 0.1;

  return Math.min(1, confidence);
}

/** The one currency symbol of the sample, or null when it shows none or several. */
function detectCurrency(sample: readonly Item[]): null | string {
  const symbols = new Set(
    sample
      .map((item) => CURRENCY_SYMBOL.exec(String(item.value))?.[0])
      .filter((symbol) => symbol !== undefined)
  );
  const [symbol] = symbols;
  return symbols.size === 1 ? (symbol ?? null) : null;
}

function mappedColumns(columnMap: ColumnMap, schemaRegistry: SchemaLookup): Column[] {
  return Object.entries(columnMap).flatMap(([index, schemaId]) => {
    const schema = schemaId ? schemaRegistry.get(schemaId) : null;
    return schemaId && schema ? [{ index: Number(index), schema, schemaId }] : [];
  });
}

/** Every cell of the columns whose schema matches. */
function columnCells(
  fileData: readonly DataRow[],
  columns: readonly Column[],
  matches: (schema: Schema) => boolean | undefined
): Item[] {
  const wanted = columns.filter((column) => matches(column.schema));
  return fileData.flatMap((row) => wanted.map(({ index }) => ({ value: row[index] ?? '' })));
}

// What the sample takes from a row, in this order. Empty values, zeros and invalid ones say nothing.
const SAMPLED: readonly {
  accepts: (value: Cell) => boolean;
  matches: (schema: Schema) => boolean;
}[] = [
  {
    accepts: (value) => isValidFloatValue(value) && !isEmptyOrZero(value),
    matches: (schema) => schema.type === 'statistic'
  },
  { accepts: isValidAttributeValue, matches: (schema) => schema.type === 'attribute' },
  {
    accepts: isValidCurrencyValue,
    matches: (schema) => schema.type === 'currency' || schema.supportsFrequency === true
  }
];

/** The first valid values of the file, row by row. */
function smartSample(fileData: readonly DataRow[], columns: readonly Column[]): Item[] {
  const sample: Item[] = [];

  for (const row of fileData) {
    if (sample.length >= SAMPLE_SIZE) break;

    const values = SAMPLED.flatMap(({ accepts, matches }) =>
      columns
        .filter((column) => matches(column.schema))
        .map(({ index }) => ({ value: row[index] }))
        .filter(({ value }) => accepts(value))
    );
    sample.push(...values.slice(0, SAMPLE_SIZE - sample.length));
  }

  return sample;
}

/** The formats of one file, per file because each file of a merge can have its own. */
function analyze(
  fileData: readonly DataRow[],
  columnMap: ColumnMap,
  schemaRegistry: SchemaLookup,
  fileId: string
): FormatContext {
  const columns = mappedColumns(columnMap, schemaRegistry);
  const sample = smartSample(fileData, columns);
  const cells = (matches: (schema: Schema) => boolean | undefined) =>
    columnCells(fileData, columns, matches);
  const numbers = cells((schema) => NUMERIC_TYPES.has(schema.type));
  const thousandSeparator = detectThousandSeparator(numbers);

  return {
    confidence: calculateConfidence(sample),
    currencySymbol: detectCurrency(sample),
    dateFormat: detectDateFormat(cells((schema) => schema.type === 'date')),
    decimalSeparator: detectDecimalSeparator(numbers, thousandSeparator),
    fileId,
    thousandSeparator,
    wageFrequencies: detectWageFrequencies(cells((schema) => schema.supportsFrequency))
  };
}

export const formatInspector = {
  analyze,
  calculateConfidence,
  detectCurrency,
  detectDateFormat,
  detectDecimalSeparator,
  detectThousandSeparator,
  detectWageFrequencies,
  isEmptyOrZero,
  isValidAttributeValue,
  isValidCurrencyValue,
  isValidFloatValue
};
