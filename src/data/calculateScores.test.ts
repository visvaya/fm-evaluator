import { beforeEach, describe, expect, it, vi } from 'vitest';

import { defaultSettings } from '../config/settingsModel';
import { useSettingsStore } from '../store/useSettingsStore';

interface MockEntryParams {
  attrScore: number;
  isLow: boolean;
  name: string;
  statScore: number;
  totalStatWeight: number;
}

// ── Mock heavy dependencies ───────────────────────────────────────────────────

vi.mock('../computing/ldc', () => ({
  applyLDCToStats: vi.fn(),
  restoreOriginalStats: vi.fn()
}));

vi.mock('../config/scoreConfig', () => ({
  ATTRIBUTE_COEFFS: { FM: { GK: { Ref: 1 } } },
  POSITION_FILTERS: { GK: {} },
  STATS_CONFIG: { GK: [] }
}));

vi.mock('../config/settings', () => ({
  appSettings: {
    minMins: 0,
    adaptiveMinMins: 0,
    percentile: 50,
    normalizeAttr: false,
    normalizeStat: false,
    normalizeTotal: false
  }
}));

vi.mock('./bestRoleSelection', () => ({
  buildPlayerBestRoleDetails: vi.fn(() => new Map()),
  normalizeRoleScoresMap: vi.fn()
}));

vi.mock('./calculateMarketEfficiency', () => ({
  calculateMarketEfficiency: vi.fn(() => new Map())
}));

vi.mock('./computeAttributeScore', () => ({
  computeAttributeScore: vi.fn(() => ({
    aD: {},
    aScore: 10,
    missingAttrCount: 0,
    rangeAttrCount: 0,
    totalAttrWeight: 1
  }))
}));

vi.mock('./computeStatScore', () => ({
  computeStatScore: vi.fn(() => ({
    sD: {},
    sScore: 10,
    missingStatCount: 0,
    rangeStatCount: 0,
    totalStatWeight: 1
  }))
}));

vi.mock('./roleDistributions', () => ({
  ensureRoleDistributions: vi.fn(() => ({ statDist: {} }))
}));

vi.mock('./scorePostProcessing', () => ({
  buildCalculatedScoreEntry: vi.fn((params: MockEntryParams) => ({
    name: params.name,
    attrScore: params.attrScore,
    statScore: params.totalStatWeight > 0 ? params.statScore : undefined,
    isLow: params.isLow,
    hasManyMissing: false,
    dataCategory: 'Pełne dane',
    hasStat: params.totalStatWeight > 0,
    totalScore: params.attrScore + params.statScore
  })),
  applyBestRoleViewScores: vi.fn(),
  applySelectedRoleBestScores: vi.fn()
}));

// ── Import SUT and mocked modules after mocks ─────────────────────────────────

import { applyLDCToStats, restoreOriginalStats } from '../computing/ldc';
import { silenceConsole } from '../test/silenceConsole';

import { buildPlayerBestRoleDetails, type BestRoleDetails } from './bestRoleSelection';
import { calculateMarketEfficiency } from './calculateMarketEfficiency';
import { calculateScoresData } from './calculateScores';
import { computeStatScore } from './computeStatScore';

// ── Helpers ───────────────────────────────────────────────────────────────────

function makeParams(overrides: Partial<Parameters<typeof calculateScoresData>[0]> = {}) {
  return {
    engine: 'FM',
    position: 'GK',
    mergedData: [],
    cleanValue: (v: unknown) => (typeof v === 'number' ? v : null),
    deriveStats: vi.fn(),
    calculateScoresForAllRoles: vi.fn(() => new Map()),
    filterDistributionCache: new Map(),
    statDistributionCache: new Map(),
    isFirstCalculation: false,
    ...overrides
  };
}

function makePlayer(name: string, mins = 500) {
  return { Name: name, Mins: mins, Position: 'GK' };
}

function bestRole(role: string): BestRoleDetails {
  const score = 10;
  return {
    attrRole: role,
    attrScore: score,
    primaryRoleScore: {
      attrScore: score,
      hasAttr: true,
      hasStat: true,
      role,
      statScore: score,
      totalScore: score
    },
    role,
    statRole: role,
    statScore: score,
    totalRole: role,
    totalScore: score
  };
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('calculateScoresData', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('advises no purchase or scouting when nobody has a stat score', () => {
    const consoleWarn = silenceConsole('warn', 'No minimum minutes threshold set.');
    const noStats = {
      missingStatCount: 1,
      rangeStatCount: 0,
      sD: [],
      sScore: 0,
      totalStatWeight: 0
    };
    vi.mocked(computeStatScore).mockReturnValueOnce(noStats).mockReturnValueOnce(noStats);

    const { calculatedScores } = calculateScoresData(
      makeParams({ mergedData: [makePlayer('a'), makePlayer('b')] })
    );

    expect(calculatedScores).toMatchObject([{ suggestion: 'Śledź' }, { suggestion: 'Śledź' }]);
    expect(consoleWarn).toHaveBeenCalledWith(
      expect.stringContaining('No minimum minutes threshold set.')
    );
  });

  it('ranks only goalkeepers for the goalkeeper role', () => {
    const consoleWarn = silenceConsole('warn', 'No minimum minutes threshold set.');
    const { calculatedScores } = calculateScoresData(
      makeParams({
        mergedData: [makePlayer('keeper'), { ...makePlayer('striker'), Position: 'ST' }]
      })
    );

    expect(calculatedScores).toMatchObject([{ name: 'keeper' }]);
    expect(consoleWarn).toHaveBeenCalledWith(
      expect.stringContaining('No minimum minutes threshold set.')
    );
  });

  it('describes each player by their own best role in the best-role view', () => {
    const consoleWarn = silenceConsole('warn', 'No minimum minutes threshold set.');
    vi.mocked(buildPlayerBestRoleDetails).mockReturnValueOnce(
      new Map([
        ['1', bestRole('DC')],
        ['2', bestRole('GK/MC')]
      ])
    );

    calculateScoresData(
      makeParams({
        position: 'BEST',
        mergedData: [
          { ...makePlayer('a'), UID: '1' },
          { ...makePlayer('b'), UID: '2' }
        ]
      })
    );

    const roles = vi.mocked(computeStatScore).mock.calls.map((call) => call[2].position);
    expect(roles).toEqual(['DC', 'GK']);
    expect(consoleWarn).toHaveBeenCalledWith(
      expect.stringContaining('No minimum minutes threshold set.')
    );
  });

  it('leaves the user threshold empty when it computes the adaptive one', () => {
    useSettingsStore.setState({ settings: { ...defaultSettings } });

    calculateScoresData(
      makeParams({ isFirstCalculation: true, mergedData: [makePlayer('a', 500)] })
    );

    const { adaptiveMinMins, minMins } = useSettingsStore.getState().settings;
    useSettingsStore.setState({ settings: { ...defaultSettings } });
    expect(adaptiveMinMins).toBe(150);
    expect(minMins).toBeNull();
  });

  it('drops distributions cached by an earlier run', () => {
    const consoleWarn = silenceConsole('warn', 'No minimum minutes threshold set.');
    const statDistributionCache = new Map([['GK', {}]]);
    const filterDistributionCache = new Map([['GK', {}]]);

    calculateScoresData(makeParams({ filterDistributionCache, statDistributionCache }));

    expect(statDistributionCache.size).toBe(0);
    expect(filterDistributionCache.size).toBe(0);
    expect(consoleWarn).toHaveBeenCalledWith(
      expect.stringContaining('No minimum minutes threshold set.')
    );
  });

  // ── guard: empty position ─────────────────────────────────────────────────

  it('returns empty calculatedScores for empty position', () => {
    const { calculatedScores } = calculateScoresData(makeParams({ position: '' }));
    expect(calculatedScores).toHaveLength(0);
  });

  it('preserves isFirstCalculation when position is empty', () => {
    const { isFirstCalculation } = calculateScoresData(
      makeParams({ position: '', isFirstCalculation: true })
    );
    expect(isFirstCalculation).toBe(true);
  });

  // ── isFirstCalculation flip ───────────────────────────────────────────────

  it('flips isFirstCalculation to false after first run with players', () => {
    const { isFirstCalculation } = calculateScoresData(
      makeParams({
        isFirstCalculation: true,
        mergedData: [makePlayer('A', 1000)],
        cleanValue: (v: unknown) => (typeof v === 'number' ? v : null)
      })
    );
    expect(isFirstCalculation).toBe(false);
  });

  it('does not flip isFirstCalculation when mergedData is empty', () => {
    const { isFirstCalculation } = calculateScoresData(
      makeParams({ isFirstCalculation: true, mergedData: [] })
    );
    // No players with Mins > 0, so adaptive threshold branch is skipped
    expect(isFirstCalculation).toBe(false);
  });

  it('keeps the minimum-minutes setting automatic on the first calculation', () => {
    useSettingsStore.setState({ settings: { ...defaultSettings } });

    calculateScoresData(
      makeParams({
        isFirstCalculation: true,
        mergedData: [makePlayer('A', 1000)],
        cleanValue: (v: unknown) => (typeof v === 'number' ? v : null)
      })
    );

    expect(useSettingsStore.getState().settings.adaptiveMinMins).toBe(300);
    expect(useSettingsStore.getState().settings.minMins).toBeNull();
  });

  // ── output shape ──────────────────────────────────────────────────────────

  it('returns one entry per player', () => {
    const { calculatedScores } = calculateScoresData(
      makeParams({ mergedData: [makePlayer('A'), makePlayer('B'), makePlayer('C')] })
    );
    expect(calculatedScores).toHaveLength(3);
  });

  it('calls deriveStats once per player', () => {
    const deriveStats = vi.fn();
    calculateScoresData(
      makeParams({ mergedData: [makePlayer('A'), makePlayer('B')], deriveStats })
    );
    expect(deriveStats).toHaveBeenCalledTimes(2);
  });

  it('restores original stats before deriving and applying LDC for each player', () => {
    const calls: string[] = [];
    vi.mocked(restoreOriginalStats).mockImplementation(() => calls.push('restore'));
    vi.mocked(applyLDCToStats).mockImplementation(() => calls.push('apply'));
    const deriveStats = vi.fn(() => calls.push('derive'));

    calculateScoresData(
      makeParams({ mergedData: [makePlayer('A'), makePlayer('B')], deriveStats })
    );

    expect(calls).toEqual(['restore', 'derive', 'apply', 'restore', 'derive', 'apply']);
  });

  // ── suggestion logic (percentile-based) ──────────────────────────────────

  it('assigns suggestion field to every player', () => {
    const { calculatedScores } = calculateScoresData(
      makeParams({ mergedData: [makePlayer('A'), makePlayer('B')] })
    );
    for (const p of calculatedScores) {
      expect(['Kup', 'Scoutuj', 'Śledź', 'Pomiń']).toContain(p.suggestion);
    }
  });

  it('assigns Kup when both attrScore and statScore are above percentile', () => {
    // computeAttributeScore → attrScore 10, computeStatScore → statScore 10
    // All players equal → 50th percentile = first element → threshold = 10
    // 10 >= 10 and 10 >= 10 → Kup
    const { calculatedScores } = calculateScoresData(makeParams({ mergedData: [makePlayer('A')] }));
    expect(calculatedScores[0]?.suggestion).toBe('Kup');
  });

  // ── valueRating thresholds ────────────────────────────────────────────────

  it('assigns null valueRating when scorePerValue is null', () => {
    // calculateMarketEfficiency returns empty Map → scorePerValue = null
    const { calculatedScores } = calculateScoresData(makeParams({ mergedData: [makePlayer('A')] }));
    expect(calculatedScores[0]?.valueRating).toBeNull();
  });

  it('assigns null wageRating when scorePerWage is null', () => {
    const { calculatedScores } = calculateScoresData(makeParams({ mergedData: [makePlayer('A')] }));
    expect(calculatedScores[0]?.wageRating).toBeNull();
  });

  // ── scorePerValue/Wage rating boundaries (direct unit tests on logic) ─────

  it.each([
    [1.5, 'niedoceniony'],
    [2, 'niedoceniony'],
    [1, 'fair'],
    [0.61, 'fair'],
    [0.6, 'przeceniony'],
    [0.1, 'przeceniony']
  ])('scorePerValue %f → valueRating "%s"', (ratio, expected) => {
    vi.mocked(calculateMarketEfficiency).mockReturnValueOnce(
      new Map([[0, { expected: 1_000_000, ratio }]])
    );
    const { calculatedScores } = calculateScoresData(makeParams({ mergedData: [makePlayer('A')] }));
    expect(calculatedScores[0]?.valueRating).toBe(expected);
  });

  // ── BEST position ─────────────────────────────────────────────────────────

  it('calls calculateScoresForAllRoles once for BEST position', () => {
    const calculateScoresForAllRoles = vi.fn(() => new Map());
    calculateScoresData(
      makeParams({ position: 'BEST', calculateScoresForAllRoles, mergedData: [makePlayer('A')] })
    );
    // Called once for BEST branch, not the non-BEST branch
    expect(calculateScoresForAllRoles).toHaveBeenCalledTimes(1);
  });

  it('calls calculateScoresForAllRoles once for non-BEST position', () => {
    const calculateScoresForAllRoles = vi.fn(() => new Map());
    calculateScoresData(
      makeParams({ position: 'GK', calculateScoresForAllRoles, mergedData: [makePlayer('A')] })
    );
    expect(calculateScoresForAllRoles).toHaveBeenCalledTimes(1);
  });
});
