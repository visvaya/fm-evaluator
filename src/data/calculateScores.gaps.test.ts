import { afterEach, describe, expect, it, vi } from 'vitest';

import { defaultSettings } from '../config/settingsModel';
import { useSettingsStore } from '../store/useSettingsStore';

import { calculateScoresData } from './calculateScores';
import { calculateScoresForAllRolesData } from './calculateScoresForAllRoles';

import type { StatDistribution } from './computeStatScore';
import type { PlayerRow } from './playerRow';

const cleanValue = (value: unknown) => (typeof value === 'number' ? value : null);

const GK_ATTRIBUTES = {
  Aer: 10,
  Agi: 10,
  Com: 10,
  Dec: 10,
  Han: 10,
  Ref: 10,
  Thr: 10,
  TRO: 1
};

const GK_STATS = {
  'Pas %': 70,
  'Poss Lost/90': 8,
  'Save Efficiency': 40,
  'Sv %': 70,
  'xGP/90': 0.2
};

function statsOnly(name: string, quality = 0) {
  return {
    ...GK_STATS,
    Mins: 900,
    Name: name,
    Position: 'GK',
    UID: name,
    'Pas %': 70 + quality,
    'Save Efficiency': 40 + quality,
    'Sv %': 70 + quality
  };
}

function attrsOnly(name: string, ref: number) {
  return {
    ...GK_ATTRIBUTES,
    Mins: 900,
    Name: name,
    Position: 'GK',
    Ref: ref,
    UID: name
  };
}

function runScores(
  mergedData: PlayerRow[],
  position: string,
  settings: Partial<typeof defaultSettings> = {}
) {
  const effectiveSettings = { ...defaultSettings, minMins: 0, percentile: 50, ...settings };
  useSettingsStore.setState({ settings: effectiveSettings });
  const statDistributionCache = new Map<string, Record<string, StatDistribution>>();
  const result = calculateScoresData({
    calculateScoresForAllRoles: (engine) =>
      calculateScoresForAllRolesData({
        cleanValue,
        engine,
        mergedData,
        statDistributionCache: new Map<string, Record<string, StatDistribution>>(),
        threshold: effectiveSettings.minMins ?? effectiveSettings.adaptiveMinMins
      }),
    cleanValue,
    deriveStats: vi.fn(),
    engine: 'Default',
    filterDistributionCache: new Map(),
    isFirstCalculation: false,
    mergedData,
    position,
    statDistributionCache
  });
  return result.calculatedScores;
}

describe('calculateScoresData gaps', () => {
  afterEach(() => {
    useSettingsStore.setState({ settings: { ...defaultSettings } });
  });

  it.each([
    { normalize: false, position: 'GK' },
    { normalize: true, position: 'GK' },
    { normalize: false, position: 'BEST' },
    { normalize: true, position: 'BEST' }
  ])(
    'keeps missing attribute and statistic scores as gaps in $position view (normalize $normalize)',
    ({ normalize, position }) => {
      const empty = {
        Mins: 900,
        Name: 'empty',
        Position: 'GK',
        UID: 'empty'
      };
      const scores = runScores(
        [statsOnly('stats-only'), attrsOnly('attrs-only', 12), empty],
        position,
        {
          normalizeAttr: normalize,
          normalizeStat: normalize,
          normalizeTotal: normalize
        }
      );

      const statsOnlyRow = scores.find((row) => row.name === 'stats-only');
      const attrsOnlyRow = scores.find((row) => row.name === 'attrs-only');
      const emptyRow = scores.find((row) => row.name === 'empty');

      expect(statsOnlyRow?.attrScore).toBeUndefined();
      expect(statsOnlyRow?.statScore).toEqual(expect.any(Number));
      expect(attrsOnlyRow?.statScore).toBeUndefined();
      expect(attrsOnlyRow?.attrScore).toEqual(expect.any(Number));
      expect(emptyRow).toMatchObject({
        attrScore: undefined,
        statScore: undefined,
        totalScore: 0
      });
    }
  );

  it('keeps a real zero score as zero', () => {
    const zero = {
      Mins: 900,
      Name: 'zero',
      Position: 'GK',
      TRO: 15,
      UID: 'zero'
    };
    const [row] = runScores([zero], 'GK');

    expect(row).toMatchObject({
      attrScore: 0,
      statScore: undefined,
      totalScore: 0
    });
  });

  it('gives no Kup or Śledź suggestion on a statistics-only import', () => {
    const scores = runScores(
      [statsOnly('weak', 0), statsOnly('middle', 8), statsOnly('best', 15)],
      'GK'
    );

    expect(scores.map((row) => row.suggestion)).not.toContain('Kup');
    expect(scores.map((row) => row.suggestion)).not.toContain('Śledź');
  });

  it('keeps a missing attribute score out of the suggestion percentile pool', () => {
    const scores = runScores(
      [
        attrsOnly('attr-low', 4),
        attrsOnly('attr-high', 10),
        statsOnly('stats-only-1', 0),
        statsOnly('stats-only-2', 0)
      ],
      'GK'
    );
    const byName = new Map(scores.map((row) => [row.name, row]));

    expect(byName.get('attr-low')?.suggestion).toBe('Pomiń');
    expect(byName.get('attr-high')?.suggestion).toBe('Śledź');
    expect(byName.get('stats-only-1')?.suggestion).toBe('Scoutuj');
    expect(byName.get('stats-only-2')?.suggestion).toBe('Scoutuj');
  });

  it('makes the statistic score a gap under the minutes threshold', () => {
    const low = {
      ...attrsOnly('low', 12),
      ...GK_STATS
    };
    const [row] = runScores([low], 'GK', { minMins: 1000 });

    expect(row).toMatchObject({
      attrScore: expect.any(Number) as unknown,
      isLow: true,
      statScore: undefined
    });
    expect(row?.totalScore).toBe(row?.attrScore);
  });
});
