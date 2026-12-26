// @vitest-environment jsdom
import { beforeAll, describe, expect, it } from 'vitest';

import { t } from '@/i18n';
import { loadCatalogs } from '@/test/loadCatalogs';

import { translateCount } from './translateCount';

describe('translateCount in Polish', () => {
  beforeAll(() => loadCatalogs('pl'));

  it.each([
    [0, '0 lig'],
    [1, '1 liga'],
    [2, '2 ligi'],
    [4, '4 ligi'],
    [5, '5 lig'],
    [12, '12 lig'],
    [22, '22 ligi']
  ])('picks the form for %i', (count, expected) => {
    expect(translateCount(t, 'ldc_count_leagues', count)).toBe(expected);
  });
});

describe('translateCount in English', () => {
  beforeAll(() => loadCatalogs('en'));

  it.each([
    [1, '1 league'],
    [2, '2 leagues'],
    [5, '5 leagues']
  ])('picks the form for %i', (count, expected) => {
    expect(translateCount(t, 'ldc_count_leagues', count)).toBe(expected);
  });
});
