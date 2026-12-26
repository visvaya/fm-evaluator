import { describe, expect, it } from 'vitest';

import { getNumericValue } from './getNumericValue';
import { parseNumber } from './parseNumber';

describe('parseNumber', () => {
  it('reads values with units, currencies and wage periods', () => {
    expect(parseNumber('12 km')).toBe(12);
    expect(parseNumber('180 cm')).toBe(180);
    expect(parseNumber('12 mm')).toBe(12);
    expect(parseNumber('1,5 M')).toBe(1_500_000);
    expect(parseNumber('700 p/a')).toBe(700);
    expect(parseNumber('1,5 mln €')).toBe(1_500_000);
    expect(parseNumber('25K € p/w')).toBe(25_000);
    expect(parseNumber('3 km km')).toBe(3);
    expect(parseNumber('-')).toBeNull();
  });

  it.each([
    ['250 kr', 250],
    ['1.234 kr.', 1.234],
    ['250 K\u010D', 250],
    ['250 DKK', 250],
    ['12 MXN', 12],
    ['250Kkr', 250_000],
    ['1,5 mln kr', 1_500_000],
    ['1,5 mln PLN', 1_500_000],
    ['1,5Mz\u0142', 1_500_000],
    ['1,5 tys. z\u0142', 1500],
    ['1,6 tys.', 1600]
  ])('takes a suffix in %s only when it is a word of its own', (text, value) => {
    expect(parseNumber(text)).toBe(value);
  });

  it('stays linear on long whitespace runs that made the former patterns quadratic', () => {
    const text = `1${' '.repeat(20_000)}1-`;
    const started = performance.now();
    expect(parseNumber(text)).toBe(11);
    expect(getNumericValue(text, true)).toBe(11);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
