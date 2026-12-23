import { describe, expect, it, vi } from 'vitest';

import { silenceConsole } from '../test/silenceConsole';

import { calculateScoresData } from './calculateScores';
import { calculateScoresForAllRolesData } from './calculateScoresForAllRoles';

const cleanValue = (value: unknown) => (typeof value === 'number' ? value : null);

/** A goalkeeper of the given quality whose export has no 'xGP/90' column. */
function makeKeeper(name: string, quality: number) {
  return {
    Name: name,
    UID: name,
    Position: 'GK',
    Mins: 2000,
    Ref: quality,
    Han: quality,
    'Sv %': 60 + quality,
    'Save Efficiency': 40 + quality,
    'Pas %': 70 + quality,
    'Poss Lost/90': 20 - quality,
    Svh: 10
  };
}

describe('calculateScoresData suggestions', () => {
  it('advises the best player although every player lacks one key stat', () => {
    const consoleWarn = silenceConsole('warn', 'No minimum minutes threshold set.');
    const { calculatedScores } = calculateScoresData({
      calculateScoresForAllRoles: (engine) =>
        calculateScoresForAllRolesData({
          cleanValue,
          engine,
          mergedData,
          statDistributionCache: new Map(),
          threshold: null
        }),
      cleanValue,
      deriveStats: vi.fn(),
      engine: 'AsianFusion',
      filterDistributionCache: new Map(),
      isFirstCalculation: false,
      mergedData,
      position: 'GK',
      statDistributionCache: new Map()
    });

    const advised = calculatedScores.filter(({ suggestion }: { suggestion: string }) =>
      ['Kup', 'Scoutuj'].includes(suggestion)
    );
    expect(advised.map(({ name }: { name: string }) => name)).toContain('best');
    expect(consoleWarn).toHaveBeenCalledWith(
      expect.stringContaining('No minimum minutes threshold set.')
    );
  });
});

const mergedData = [makeKeeper('weak', 2), makeKeeper('middle', 8), makeKeeper('best', 15)];
