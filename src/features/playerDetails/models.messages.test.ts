// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';

import { loadCatalogs } from '../../test/loadCatalogs';

import { getPlayerDetailsModel } from './models';

describe('getPlayerDetailsModel messages', () => {
  it('shows the stored suggestion and preferred foot in the interface language', async () => {
    await loadCatalogs();

    const model = getPlayerDetailsModel({
      foot: 'Prawa',
      name: 'P',
      position: 'GK',
      statScore: 0,
      totalScore: 0,
      suggestion: 'Śledź',
      uid: '1'
    });

    expect(model.suggestion).toBe('Watch');
    expect(model.footSummary.startsWith('Right (')).toBe(true);
  });
});
