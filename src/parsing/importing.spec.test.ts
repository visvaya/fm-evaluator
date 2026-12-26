// The examples of `docs/domain/importing.md`, section by section.
import { describe, expect, it } from 'vitest';

import english from '../../public/config/languages/en.json';
import { parseFeet } from '../data/parseFeet';
import { smartHeaderMapper } from '../mapping/smartHeaderMapper';
import { schemaRegistry } from '../schema/schemaRegistry';

import { formatInspector } from './formatInspector';
import { parseAttribute } from './parsers/attributeParser';
import { parseCurrency, parseCurrencyRange } from './parsers/currencyParser';
import { parseDate } from './parsers/dateParser';
import { parseStatistic } from './parsers/statisticParser';
import { parseWage, parseWageRange } from './parsers/wageParser';

const ENGLISH = { decimalSeparator: '.', thousandSeparator: ',' };
const CONTINENTAL = { decimalSeparator: ',', thousandSeparator: '.' };

const mapped = (headers: string[]) =>
  smartHeaderMapper.mapHeaders(headers, english, schemaRegistry);

function detected(type: string, values: string[]) {
  const rows = values.map((value) => [value]);
  return formatInspector.analyze(rows, { 0: 'column' }, { get: () => ({ type }) }, 'file');
}

describe('headers', () => {
  it('matches a listed header, ignoring only case, spaces and dots', () => {
    const { columnMap, unmappedHeaders } = mapped(['Name', 'Nam']);
    expect(columnMap).toEqual({ 0: 'basic_name' });
    expect(unmappedHeaders).toEqual([{ header: 'Nam', index: 1 }]);
    expect(mapped(['n.a.m.e']).columnMap).toEqual({ 0: 'basic_name' });
  });

  it.each([
    { headers: ['Name', 'Nat', 'Age', 'Position'], schemaId: 'basic_nationality' },
    { headers: ['Acc', 'Agi', 'Nat', 'Pac', 'Pas'], schemaId: 'attribute_natural_fitness' }
  ])('reads Nat of $headers as $schemaId', ({ headers, schemaId }) => {
    const { ambiguousHeaders, columnMap } = mapped(headers);
    expect(columnMap[headers.indexOf('Nat')]).toBe(schemaId);
    expect(ambiguousHeaders).toEqual([]);
  });
});

describe('separators', () => {
  it.each([
    { values: ['€1.250', '€12.500'], ...CONTINENTAL },
    { values: ['1,950', '7.25'], ...ENGLISH }
  ])('detects them from $values', ({ values, decimalSeparator, thousandSeparator }) => {
    expect(detected('currency', values)).toMatchObject({ decimalSeparator, thousandSeparator });
  });
});

describe('dates', () => {
  it.each([
    { file: ['01/02/2000', '25/03/2001'], read: '2000-02-01' },
    { file: ['01/02/2000', '03/25/2001'], read: '2000-01-02' }
  ])('reads 01/02/2000 in a file of $file as $read', ({ file, read }) => {
    expect(parseDate('01/02/2000', detected('date', file))).toBe(read);
  });

  it.each([
    ['25.1.2006 (18 l.)', '2006-01-25'],
    ['31/02/2000', null],
    ['1/2/99', '1999-02-01']
  ])('reads %s as %s', (cell, date) => {
    expect(parseDate(cell)).toBe(date);
  });
});

describe('units', () => {
  it('reads the unit after the number', () => {
    expect(parseCurrency('€1.5M', ENGLISH)).toBe(1_500_000);
    expect(parseCurrency('1,6 tys. zł', CONTINENTAL)).toBe(1600);
    expect(parseCurrency('2万')).toBe(20_000);
    expect(parseCurrency('900m €', {}, { multipliers: { m: 1000 } })).toBe(900_000);
    expect(parseCurrency('5 MXN')).toBe(5);
  });
});

describe('wage periods', () => {
  const yearly = { targetWageFrequency: 'yearly' } as const;

  it('converts a wage to the period of the settings', () => {
    expect(parseWage('€520 p/w', ENGLISH, yearly)).toBe(27_040);
    expect(parseWage('€2,600 p/m', ENGLISH, yearly)).toBe(31_200);
    expect(parseWage('€1,300 p/m', ENGLISH, { targetWageFrequency: 'weekly' })).toBeCloseTo(300, 9);
  });

  it('counts a wage without a period as a yearly one', () => {
    expect(parseWage('€52,000', ENGLISH, { targetWageFrequency: 'weekly' })).toBeCloseTo(1000, 9);
  });
});

describe('ranges', () => {
  it('takes the rounded mean of an attribute range', () => {
    expect(parseAttribute('12-15')).toBe(14);
  });

  it('keeps the bounds of a money range and takes its midpoint', () => {
    expect(parseCurrency('9K € - 35K €')).toBe(22_000);
    expect(parseCurrencyRange('9K € - 35K €')).toEqual({ high: 35_000, low: 9000 });
  });

  it('converts the bounds of a wage range like the wage', () => {
    const yearly = { targetWageFrequency: 'yearly' } as const;
    expect(parseWage('1K € - 2K € p/w', {}, yearly)).toBe(78_000);
    expect(parseWageRange('1K € - 2K € p/w', {}, yearly)).toEqual({ high: 104_000, low: 52_000 });
  });
});

describe('feet', () => {
  it.each([
    ['Either', 5, 5],
    ['Left', 5, 1],
    ['Left Only', 5, 0],
    ['Right', 1, 5],
    ['Right Only', 0, 5]
  ])('reads the preferred foot %s', (preferred, left, right) => {
    expect(parseFeet({ 'Preferred Foot': preferred })).toEqual({ left, right });
  });

  it('reads the strengths before the preferred foot', () => {
    const player = { 'Left Foot': 'Strong', 'Preferred Foot': 'Right', 'Right Foot': 'Słaba' };
    expect(parseFeet(player)).toEqual({ left: 4, right: 1 });
    expect(parseFeet({})).toEqual({ left: 0, right: 0 });
  });
});

describe('percentages', () => {
  it('keeps the number of a percentage', () => {
    expect(parseStatistic('85%', ENGLISH)).toBe(85);
    expect(parseStatistic('85,5%', CONTINENTAL)).toBe(85.5);
  });
});
