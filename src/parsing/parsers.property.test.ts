// @vitest-environment jsdom
// Properties of the import parsers: a value written the way an export writes it reads back as
// itself. The seed is fixed, so a failure repeats on every run.
import {
  array,
  assert as assertProperty,
  configureGlobal,
  constant,
  constantFrom,
  date,
  integer,
  nat,
  oneof,
  pre,
  property,
  record,
  shuffledSubarray,
  tuple,
  uniqueArray
} from 'fast-check';
import { describe, expect, it } from 'vitest';

import english from '../../public/config/languages/en.json';
import { createCleanValue } from '../data/cleanValue';
import { readImportedCellText } from '../data/importedCellText';
import { mergeProcessorData } from '../data/mergeData';
import { parseFeet } from '../data/parseFeet';
import { parseNumber } from '../data/parseNumber';
import { splitRange } from '../data/splitRange';
import { smartHeaderMapper } from '../mapping/smartHeaderMapper';
import { schemaRegistry } from '../schema/schemaRegistry';

import { formatInspector } from './formatInspector';
import { wageMultiplier } from './normalizationConfig';
import { parseAttribute } from './parsers/attributeParser';
import { parseCurrency } from './parsers/currencyParser';
import { parseDate } from './parsers/dateParser';
import { parseStatistic } from './parsers/statisticParser';
import { parseWage, parseWageRange } from './parsers/wageParser';
import { universalParser } from './universalParser';

import type { PlayerRow } from '../data/playerRow';
configureGlobal({ numRuns: 100, seed: 20_260_101 });

interface Separators {
  decimalSeparator: string;
  thousandSeparator: null | string;
}

const NBSP = String.fromCodePoint(0xa0);
const INVISIBLE = [0x200b, 0xfeff, 0xa0].map((code) => String.fromCodePoint(code));
const EURO = String.fromCodePoint(0x20ac);
const POUND = String.fromCodePoint(0xa3);
// A unit with the multipliers of the language that writes it.
const MULTIPLIERS = { B: 1_000_000_000, K: 1000, M: 1_000_000, t: 1000 };
const UNITS: [unit: string, value: number][] = [
  ['', 1],
  ['K', 1000],
  ['M', 1_000_000],
  [' M', 1_000_000],
  [' tys.', 1000],
  [' mln', 1_000_000],
  [' mld', 1_000_000_000],
  ['bn', 1_000_000_000],
  [' Mio.', 1_000_000],
  [' mnkr', 1_000_000],
  [' tkr', 1000],
  [' Bin', 1000],
  [' mila', 1000],
  [' \u043C\u043B\u043D', 1_000_000]
];

const locale = constantFrom<Separators>(
  { decimalSeparator: '.', thousandSeparator: ',' },
  { decimalSeparator: ',', thousandSeparator: '.' },
  { decimalSeparator: ',', thousandSeparator: ' ' },
  { decimalSeparator: ',', thousandSeparator: NBSP },
  { decimalSeparator: '.', thousandSeparator: null }
);

// The inspector and the parsers know a non-breaking space group as a plain space.
const contextOf = ({ decimalSeparator, thousandSeparator }: Separators): Separators => ({
  decimalSeparator,
  thousandSeparator: thousandSeparator === NBSP ? ' ' : thousandSeparator
});

function groupDigits(whole: string, separator: string): string {
  const head = whole.length % 3 || 3;
  const groups = [whole.slice(0, head)];
  for (let at = head; at < whole.length; at += 3) groups.push(whole.slice(at, at + 3));
  return groups.join(separator);
}

function writeNumber(value: number, digits: number, format: Separators): string {
  const [whole = '', fraction] = Math.abs(value).toFixed(digits).split('.');
  const sign = value < 0 ? '-' : '';
  const tail = fraction ? format.decimalSeparator + fraction : '';
  return sign + groupDigits(whole, format.thousandSeparator ?? '') + tail;
}

const cents = integer({ max: 100_000_000, min: -100_000_000 }).map((value) => value / 100);

// An amount as FM shows it: a number of tenths, an optional unit, a currency before or after.
interface Amount {
  tenths: number;
  unit: [unit: string, value: number];
  wrap: (amount: string) => string;
}

const money = record<Amount>({
  // Below and above a thousand, so that both plain and grouped amounts are written.
  tenths: oneof(integer({ max: 9999, min: 1 }), integer({ max: 99_999_999, min: 10_000 })),
  unit: constantFrom(...UNITS),
  wrap: constantFrom<Amount['wrap'][]>(
    (amount) => amount,
    (amount) => `${EURO}${amount}`,
    (amount) => `${POUND}${amount}`,
    (amount) => `${amount} ${EURO}`,
    (amount) => `${amount}${NBSP}zł`,
    (amount) => `${amount}kr`,
    (amount) => `${amount} kr`,
    (amount) => `${amount} CHF`,
    (amount) => `${amount} K\u010D`,
    (amount) => `${amount} lei`,
    (amount) => `R$ ${amount}`,
    (amount) => `${amount} MXN`,
    (amount) => `${amount} BGN`,
    (amount) => `${amount} MYR`,
    (amount) => `${amount} KRW`,
    (amount) => `${amount} BRL`,
    (amount) => `${amount} TRY`
  )
});

function writeMoney({ tenths, unit: [unit, multiplier], wrap }: Amount, format: Separators) {
  const amount = tenths / 10;
  return {
    raw: wrap(`${writeNumber(amount, 1, format)}${unit}`),
    value: amount * multiplier
  };
}

const parseMoney = (raw: string, format: Separators): null | number =>
  parseCurrency(raw, contextOf(format), { multipliers: MULTIPLIERS });

// Relative, because an amount in billions has no exact decimal places: 1 for the same amount.
const ratio = (actual: null | number, expected: number) => (actual ?? Number.NaN) / expected;

describe('number round trips', () => {
  it('reads a statistic in every separator style', async () => {
    await assertProperty(
      property(cents, locale, (value, format) => {
        const raw = writeNumber(value, 2, format);
        expect(parseStatistic(raw, contextOf(format))).toBe(value);
      })
    );
  });

  it('reads an integer in every separator style', async () => {
    await assertProperty(
      property(integer({ max: 1e9, min: 0 }), locale, (value, format) => {
        const raw = writeNumber(value, 0, format);
        expect(universalParser.parseInt(raw, contextOf(format))).toBe(value);
      })
    );
  });

  // Without a separator context, three digits after one dot or comma read as they do in English.
  it('reads English and continental numbers without a format context', async () => {
    const styles = constantFrom(
      { decimalSeparator: '.', thousandSeparator: ',' },
      { decimalSeparator: ',', thousandSeparator: '.' }
    );
    await assertProperty(
      property(integer({ max: 1e8, min: 100_000 }), styles, (hundredths, format) => {
        const value = hundredths / 100;
        expect(parseNumber(writeNumber(value, 2, format))).toBe(value);
      })
    );
  });

  it('reads heights and distances with their units', async () => {
    await assertProperty(
      property(
        integer({ max: 250, min: 100 }),
        integer({ max: 4000, min: 1 }),
        constantFrom('.', ','),
        (height, tenths, decimalSeparator) => {
          expect(parseNumber(`${height} cm`)).toBe(height);
          const distance = writeNumber(tenths / 10, 1, {
            decimalSeparator,
            thousandSeparator: null
          });
          expect(parseNumber(`${distance}km`)).toBe(tenths / 10);
        }
      )
    );
  });
});

describe('money and wage round trips', () => {
  it('reads an amount with its unit and currency', async () => {
    await assertProperty(
      property(money, locale, (amount, format) => {
        const { raw, value } = writeMoney(amount, format);
        expect(ratio(parseMoney(raw, format), value)).toBeCloseTo(1, 9);
      })
    );
  });

  it('reads the same amount without a format context', async () => {
    await assertProperty(
      property(money, locale, (amount, format) => {
        const { raw, value } = writeMoney(amount, format);
        expect(ratio(parseNumber(raw), value)).toBeCloseTo(1, 9);
      })
    );
  });

  it('keeps the bounds of a range and takes its midpoint', async () => {
    await assertProperty(
      property(money, money, locale, (first, second, format) => {
        const [low, high] = [writeMoney(first, format), writeMoney(second, format)].toSorted(
          (a, b) => a.value - b.value
        );
        pre(low !== undefined && high !== undefined);
        const raw = `${low.raw} - ${high.raw}`;
        expect(splitRange(raw)).toEqual([low.raw, high.raw]);
        const value = parseMoney(raw, format);
        expect(ratio(value, (low.value + high.value) / 2)).toBeCloseTo(1, 9);
      })
    );
  });

  it('converts a wage of any period to a year', async () => {
    const periods = constantFrom(['p/w', 52], ['p/m', 12], ['p/a', 1], ['p/tyg', 52], ['tyg.', 52]);
    const config = { targetWageFrequency: 'yearly' } as const;
    await assertProperty(
      property(money, periods, locale, (amount, [token, perYear], format) => {
        const { raw, value } = writeMoney(amount, format);
        const wage = parseWage(`${raw} ${token}`, contextOf(format), config, {
          multipliers: MULTIPLIERS
        });
        expect(ratio(wage, value * perYear)).toBeCloseTo(1, 9);
      })
    );
  });
});

describe('dates, attributes and detected separators', () => {
  it('reads a date in the order of its file', async () => {
    await assertProperty(
      property(
        date({ max: new Date('2099-12-31'), min: new Date('1950-01-01'), noInvalidDate: true }),
        constantFrom('DD/MM', 'MM/DD', 'YYYY/MM/DD'),
        constantFrom('/', '.', '-'),
        constantFrom('', ' (18 years old)'),
        (born, order, separator, suffix) => {
          const iso = born.toISOString().slice(0, 10);
          const [year, month, day] = iso.split('-');
          const orders = new Map([
            ['DD/MM', [day, month, year]],
            ['MM/DD', [month, day, year]]
          ]);
          const written = orders.get(order) ?? [year, month, day];
          const raw = `${written.join(separator)}${suffix}`;
          expect(parseDate(raw, { dateFormat: { format: order } })).toBe(iso);
        }
      )
    );
  });

  it('keeps every attribute and attribute range between 1 and 20', async () => {
    const attribute = integer({ max: 20, min: 1 });
    await assertProperty(
      property(attribute, attribute, (low, high) => {
        expect(parseAttribute(String(low))).toBe(low);
        expect(parseAttribute(`${low}-${high}`)).toBe(Math.round((low + high) / 2));
      })
    );
  });

  it('detects the separators that read a money column back', async () => {
    const amounts = array(integer({ max: 1e7, min: 1000 }), { maxLength: 8, minLength: 1 });
    const suffix = constantFrom('', ` ${EURO}`, 'kr', `${NBSP}zł`);
    const grouping = locale.filter(({ thousandSeparator }) => thousandSeparator !== null);
    await assertProperty(
      property(amounts, suffix, grouping, (values, currency, format) => {
        const rows = values.map((value) => [`${writeNumber(value, 0, format)}${currency}`]);
        const registry = { get: () => ({ type: 'currency' }) };
        const detected = formatInspector.analyze(rows, { 0: 'money' }, registry, 'f');
        expect(rows.map(([raw = '']) => parseMoney(raw, detected))).toEqual(values);
      })
    );
  });
});

function sprinkle(clean: string, insertions: [number, string][]): string {
  let text = clean;
  for (const [position, character] of insertions) {
    const at = position % (text.length + 1);
    // A space inside a range or before a unit is a real separator: only edges get an NBSP.
    const index = character === NBSP && at > 0 ? text.length : at;
    text = text.slice(0, index) + character + text.slice(index);
  }
  return text;
}

function readCell(text: string): string {
  const cell = document.createElement('td');
  cell.textContent = text;
  return readImportedCellText(cell).text;
}

describe('invisible characters', () => {
  const sprinkled = tuple(
    constantFrom('1234', '-12.5', `${EURO}1.5M`, '9K - 35K', '12/05/2001', '14'),
    array(tuple(nat(), constantFrom(...INVISIBLE)), { maxLength: 6 })
  ).map(([clean, insertions]) => ({
    clean,
    dirty: sprinkle(clean, insertions)
  }));

  it('cleans a cell once and for all', async () => {
    await assertProperty(
      property(sprinkled, ({ clean, dirty }) => {
        expect(readCell(dirty)).toBe(clean);
        expect(readCell(readCell(dirty))).toBe(clean);
      })
    );
  });
});

const shuffled = <T>(items: T[]) =>
  shuffledSubarray(items, { maxLength: items.length, minLength: items.length });

interface Row extends PlayerRow {
  Gls: number;
  Mins: number;
  UID: string;
}

// A set, because the order of the merged rows is not part of the result.
function merged(older: Row[], newer: Row[], combine: boolean): Set<unknown> {
  const result: unknown[] = mergeProcessorData(
    {
      attributes: [],
      cleanValue: createCleanValue(new Map()),
      fileStack: [
        { parsedData: newer, type: 'stats' },
        { parsedData: older, type: 'stats' }
      ],
      parseFeet: () => ({ left: 3, right: 4 }),
      parsePositions: () => [],
      schemaRegistry,
      stats: [...newer, ...older]
    },
    combine
  );
  return new Set(result);
}

describe('row order', () => {
  const rows = uniqueArray(
    record({
      Gls: nat(40),
      Mins: integer({ max: 4000, min: 1 }),
      UID: integer({ max: 30, min: 1 }).map(String)
    }),
    { maxLength: 8, minLength: 2, selector: (row) => row.UID }
  );

  const files = tuple(rows, rows).chain(([older, newer]) =>
    tuple(constant(older), constant(newer), shuffled(older), shuffled(newer))
  );

  it.each([false, true])('does not change the merge (combine: %s)', async (combine) => {
    await assertProperty(
      property(files, ([older, newer, olderShuffled, newerShuffled]) => {
        expect(merged(olderShuffled, newerShuffled, combine)).toEqual(
          merged(older, newer, combine)
        );
      })
    );
  });
});

const foldHeader = (header: string) => header.toLowerCase().replaceAll(/[\s.]/g, '');

// Headers that one column alone lists, also when case, spaces and dots are ignored.
function plainHeaders(): [schemaId: string, header: string][] {
  const listed = Object.entries(english.headers).flatMap(([schemaId, headers]) =>
    [headers].flat().map((header): [string, string] => [schemaId, header])
  );
  return listed.filter(
    ([schemaId, header]) =>
      schemaRegistry.has(schemaId) &&
      listed.every(([other, name]) => other === schemaId || foldHeader(name) !== foldHeader(header))
  );
}

describe('headers', () => {
  const rewrite = constantFrom<((header: string) => string)[]>(
    (header) => header.toUpperCase(),
    (header) => header.toLowerCase(),
    (header) => ` ${header} `,
    (header) => `${header}.`,
    (header) => header.split('').join('.')
  );

  it('maps a header whatever its case, spaces and dots', async () => {
    await assertProperty(
      property(constantFrom(...plainHeaders()), rewrite, ([schemaId, header], write) => {
        const { columnMap } = smartHeaderMapper.mapHeaders(
          [write(header)],
          english,
          schemaRegistry
        );
        expect(columnMap).toEqual({ 0: schemaId });
      })
    );
  });
});

const period = constantFrom('weekly', 'monthly', 'yearly');

describe('wage periods and ranges', () => {
  it('converts back to the same wage', async () => {
    await assertProperty(
      property(period, period, (from, to) => {
        const there = wageMultiplier({ targetWageFrequency: to }, from);
        const back = wageMultiplier({ targetWageFrequency: from }, to);
        expect(there * back).toBeCloseTo(1, 9);
      })
    );
  });

  it('keeps a wage between the bounds of its range in every period', async () => {
    const thousands = integer({ max: 999, min: 1 });
    await assertProperty(
      property(thousands, thousands, period, (first, second, target) => {
        const [low, high] = [Math.min(first, second), Math.max(first, second)];
        const raw = `${low}K ${EURO} - ${high}K ${EURO} p/w`;
        const config = { targetWageFrequency: target };
        const bounds = parseWageRange(raw, {}, config);
        const wage = parseWage(raw, {}, config);
        expect(wage).toBeCloseTo(((bounds?.low ?? 0) + (bounds?.high ?? 0)) / 2, 6);
        expect(wage).toBeGreaterThanOrEqual(bounds?.low ?? Infinity);
        expect(wage).toBeLessThanOrEqual(bounds?.high ?? -Infinity);
      })
    );
  });
});

describe('attributes, percentages, missing values and feet', () => {
  it('never reads a larger attribute as a smaller one', async () => {
    const written = integer({ max: 1000, min: 0 });
    await assertProperty(
      property(written, written, (first, second) => {
        const [low, high] = [Math.min(first, second), Math.max(first, second)];
        const [read, larger] = [parseAttribute(String(low)), parseAttribute(String(high))];
        expect(read).toBeGreaterThanOrEqual(1);
        expect(larger).toBeGreaterThanOrEqual(read ?? Infinity);
        expect(larger).toBeLessThanOrEqual(20);
      })
    );
  });

  it('reads a percentage as its number', async () => {
    await assertProperty(
      property(cents, locale, (value, format) => {
        const raw = `${writeNumber(value, 2, format)}%`;
        expect(parseStatistic(raw, contextOf(format))).toBe(value);
      })
    );
  });

  it('reads no value from a missing one in any column', async () => {
    await assertProperty(
      property(constantFrom('', '-', 'N/A'), locale, (cell, format) => {
        const context = contextOf(format);
        expect([
          parseAttribute(cell),
          parseCurrency(cell, context),
          parseDate(cell, context),
          parseStatistic(cell, context),
          parseWage(cell, context)
        ]).toEqual([null, null, null, null, null]);
      })
    );
  });

  it('keeps foot strengths from 0 to 5 and prefers them to the preferred foot', async () => {
    const label = constantFrom('Either', 'Left', 'Right Only', 'Strong', 'Weak', 'Prawa', '', 'x');
    await assertProperty(
      property(label, label, label, (leftFoot, rightFoot, preferred) => {
        const strengths = { 'Left Foot': leftFoot, 'Right Foot': rightFoot };
        const feet = parseFeet(strengths);
        const both = parseFeet({ ...strengths, 'Preferred Foot': preferred });
        for (const strength of [both.left, both.right]) {
          expect(strength).toBeGreaterThanOrEqual(0);
          expect(strength).toBeLessThanOrEqual(5);
        }
        const named = feet.left > 0 || feet.right > 0;
        expect(both).toEqual(named ? feet : parseFeet({ 'Preferred Foot': preferred }));
      })
    );
  });
});
