import { formatPlayerValue } from './helpers';

describe('formatPlayerValue', () => {
  it('returns a dash for null, undefined and a dash', () => {
    expect(formatPlayerValue(null)).toBe('-');
    expect(formatPlayerValue(undefined)).toBe('-');
    expect(formatPlayerValue('-')).toBe('-');
  });

  it('leaves already formatted strings unchanged', () => {
    expect(formatPlayerValue('1–2')).toBe('1–2');
    expect(formatPlayerValue('1-2')).toBe('1-2');
    const emDashRange = `1${String.fromCodePoint(0x2014)}2`;
    expect(formatPlayerValue(emDashRange)).toBe(emDashRange);
    expect(formatPlayerValue('2.5K')).toBe('2.5K');
    expect(formatPlayerValue('2.5k')).toBe('2.5k');
    expect(formatPlayerValue('2.50M')).toBe('2.50M');
    expect(formatPlayerValue('€2.5M')).toBe('€2.5M');
    expect(formatPlayerValue('$2.5M')).toBe('$2.5M');
  });

  it('returns non-numeric strings as themselves', () => {
    expect(formatPlayerValue('abc')).toBe('abc');
  });

  it('returns numbers below 1000 unchanged', () => {
    expect(formatPlayerValue(0)).toBe('0');
    expect(formatPlayerValue(500)).toBe('500');
    expect(formatPlayerValue(999)).toBe('999');
  });

  it('formats thousands with one decimal and a K', () => {
    expect(formatPlayerValue(1000)).toBe('1.0K');
    expect(formatPlayerValue(2500)).toBe('2.5K');
    expect(formatPlayerValue(999949)).toBe('999.9K');
    expect(formatPlayerValue(999949.99)).toBe('999.9K');
  });

  it('switches to M when thousands would round up to 1000.0K', () => {
    expect(formatPlayerValue(999950)).toBe('1.00M');
    expect(formatPlayerValue(999999)).toBe('1.00M');
  });

  it('formats millions with two decimals and an M', () => {
    expect(formatPlayerValue(1000000)).toBe('1.00M');
    expect(formatPlayerValue(2500000)).toBe('2.50M');
  });

  it('switches to B when millions would round up to 1000.00M', () => {
    expect(formatPlayerValue(999_994_999)).toBe('999.99M');
    expect(formatPlayerValue(999_995_000)).toBe('1.00B');
    expect(formatPlayerValue(1_200_000_000)).toBe('1.20B');
  });

  it('returns a dash for an empty cell and an endless amount', () => {
    expect(formatPlayerValue('')).toBe('-');
    expect(formatPlayerValue('  ')).toBe('-');
    expect(formatPlayerValue(Number.POSITIVE_INFINITY)).toBe('-');
  });

  it('formats numeric strings like numbers', () => {
    expect(formatPlayerValue('2500')).toBe('2.5K');
    expect(formatPlayerValue('2500000')).toBe('2.50M');
  });
});
