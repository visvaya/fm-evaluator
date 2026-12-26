// The examples of `docs/domain/importing.md`, section by section.
import { describe, expect, it } from 'vitest';

import english from '../../public/config/languages/en.json';
import spanish from '../../public/config/languages/es.json';
import { parseFeet } from '../data/parseFeet';
import { resolveAmbiguous } from '../mapping/contextResolver';
import { smartHeaderMapper } from '../mapping/smartHeaderMapper';
import { schemaRegistry } from '../schema/schemaRegistry';

import { formatInspector } from './formatInspector';
import { createNormalizationConfig } from './normalizationConfig';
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

  it.each(['name', 'n.a.m.e'])(
    'matches %s the same way when the file carries it twice',
    (header) => {
      const { ambiguousHeaders, columnMap, unmappedHeaders } = mapped([header, header]);
      expect(columnMap).toEqual({ 0: 'basic_name' });
      expect(unmappedHeaders).toEqual([]);
      expect(ambiguousHeaders).toEqual([expect.objectContaining({ duplicateOf: 0, index: 1 })]);
    }
  );

  // The score of the other column shows when the winner is already taken.
  it.each([
    {
      headers: ['Name', 'Nat', 'Age', 'Position'],
      rival: { schemaId: 'attribute_natural_fitness', score: 1 },
      winner: { schemaId: 'basic_nationality', score: 7 }
    },
    {
      headers: ['Acc', 'Agi', 'Nat', 'Pac', 'Pas'],
      rival: { schemaId: 'basic_nationality', score: 1 },
      winner: { schemaId: 'attribute_natural_fitness', score: 8 }
    }
  ])('scores both readings of Nat in $headers', ({ headers, rival, winner }) => {
    const resolve = (columnMap: Record<string, string>) =>
      resolveAmbiguous({
        allHeaders: headers,
        columnMap,
        config: english,
        header: 'Nat',
        index: headers.indexOf('Nat'),
        schemaRegistry
      });
    expect(resolve({})).toMatchObject(winner);
    expect(resolve({ 99: winner.schemaId })).toMatchObject(rival);
    expect(mapped(headers).columnMap[headers.indexOf('Nat')]).toBe(winner.schemaId);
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

  it('reads the month first where the file cannot tell and the second part is above 12', () => {
    const file = detected('date', ['25/03/2001', '03/25/2001']);
    expect(parseDate('03/25/2001', file)).toBe('2001-03-25');
  });

  it.each([
    { file: ['12/25/99'], cell: '12/25/99', read: '1999-12-25' },
    { file: ['01/02/99', '03/25/99'], cell: '01/02/99', read: '1999-01-02' },
    { file: ['01/02/99'], cell: '01/02/99', read: '1999-02-01' },
    { file: ['01/02/2000', '1/2/99'], cell: '1/2/99', read: '1999-02-01' }
  ])('reads $cell in a file of two digit years $file as $read', ({ file, cell, read }) => {
    expect(parseDate(cell, detected('date', file))).toBe(read);
  });

  it.each(['3/4/99.', '3 / 4 / 99', '3/4/1999.'])(
    'reads %s day first where the file cannot tell the order',
    (cell) => {
      expect(parseDate(cell, detected('date', ['1/2/99', cell]))).toBe('1999-04-03');
    }
  );

  it('takes no order from a two digit year in front', () => {
    const file = detected('date', ['99/1/17', '98/2/18', '4/15/1990']);
    expect(parseDate('6/11/1990', file)).toBe('1990-06-11');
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
    expect(parseCurrency('900m €', {}, spanish)).toBe(900_000);
    expect(parseCurrency('5 MXN')).toBe(5);
  });
});

describe('unit words', () => {
  it.each([
    ['5K', 5000],
    ['5 tys.', 5000],
    ['5M', 5_000_000],
    ['5 mln', 5_000_000],
    ['5bn', 5_000_000_000],
    ['5 mld', 5_000_000_000],
    ['5万', 50_000]
  ])('reads %s as %d', (cell, amount) => {
    expect(parseCurrency(cell)).toBe(amount);
  });
});

describe('wage periods', () => {
  const yearly = { targetWageFrequency: 'yearly' } as const;

  it('converts a wage to the period of the settings', () => {
    expect(parseWage('€520 p/w', ENGLISH, yearly)).toBe(27_040);
    expect(parseWage('€2,600 p/m', ENGLISH, yearly)).toBe(31_200);
    expect(parseWage('€1,300 p/m', ENGLISH, { targetWageFrequency: 'weekly' })).toBeCloseTo(300, 9);
  });

  it('converts to years where the settings name no period', () => {
    expect(createNormalizationConfig().targetWageFrequency).toBe('yearly');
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

describe('missing values', () => {
  it.each(['', '-', 'N/A', 'Unknown', 'Nieznane', 'Nieznany', 'Nieznana'])(
    'reads no money from "%s"',
    (cell) => {
      expect(parseCurrency(cell)).toBeNull();
    }
  );

  it.each(['', '-', 'N/A'])('reads no other value from "%s"', (cell) => {
    expect([parseAttribute(cell), parseDate(cell), parseStatistic(cell)]).toEqual([
      null,
      null,
      null
    ]);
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
