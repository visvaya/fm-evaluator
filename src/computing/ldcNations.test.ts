// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import '../../embedded-data.js';
import { COUNTRY_CODE_MAP } from '../config/constants';

import { loadDefaultLDCData } from './ldcLoading';
import { canonicalizeNation } from './ldcNations';

describe('canonicalizeNation', () => {
  it('maps FM country codes to Polish exonyms', () => {
    expect(canonicalizeNation('ENG')).toBe('Anglia');
  });

  it('maps full English country names to Polish exonyms', () => {
    expect(canonicalizeNation('England')).toBe('Anglia');
    expect(canonicalizeNation('Germany')).toBe('Niemcy');
  });

  it('reaches every nation of the built-in league list from a code', async () => {
    const reachable = new Set(
      Object.keys(COUNTRY_CODE_MAP).map((code) => canonicalizeNation(code))
    );
    const listed = await loadDefaultLDCData();

    expect(listed.length).toBeGreaterThan(0);
    expect(listed.filter((league) => !reachable.has(league.nation))).toEqual([]);
  });

  it.each(['AIA', 'ASA', 'ERI', 'GUM', 'MRI', 'PAK', 'SEY', 'TAH', 'TGA'])(
    'knows the FIFA code %s',
    (code) => {
      expect(canonicalizeNation(code)).not.toBe(code);
    }
  );

  it('accepts both spellings of Hong Kong', () => {
    expect(canonicalizeNation('Hongkong')).toBe('Hongkong (ChRL)');
    expect(canonicalizeNation('Hong Kong')).toBe('Hongkong (ChRL)');
  });

  it('keeps Polish exonyms unchanged', () => {
    expect(canonicalizeNation('Anglia')).toBe('Anglia');
  });

  it('keeps unknown values unchanged and normalizes empties', () => {
    expect(canonicalizeNation('Narnia')).toBe('Narnia');
    expect(canonicalizeNation('')).toBe('');
    expect(canonicalizeNation(null)).toBe('');
    expect(canonicalizeNation('  England  ')).toBe('Anglia');
  });
});
