import { describe, expect, it } from 'vitest';

import { COLUMNS, DEFAULT_COLUMNS, resetColumns } from './columns';

describe('resetColumns', () => {
  it('restores the default columns as a copy of its own', () => {
    COLUMNS.push({ id: 'attribute_extra', name: 'Extra', type: 'range' });

    resetColumns();

    expect(COLUMNS).toEqual(DEFAULT_COLUMNS);
    expect(COLUMNS[0]).not.toBe(DEFAULT_COLUMNS[0]);
  });
});
