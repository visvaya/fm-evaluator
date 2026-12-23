import { describe, expect, it } from 'vitest';

import { pluralPl } from './pluralPl';

describe('pluralPl', () => {
  it.each([
    [0, 'lig'],
    [1, 'liga'],
    [2, 'ligi'],
    [4, 'ligi'],
    [5, 'lig'],
    [12, 'lig'],
    [22, 'ligi']
  ])('picks the Polish form for %i', (count, expected) => {
    expect(pluralPl(count, 'liga', 'ligi', 'lig')).toBe(expected);
  });
});
