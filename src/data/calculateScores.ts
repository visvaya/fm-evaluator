/* eslint-disable sonarjs/max-lines-per-function, sonarjs/cognitive-complexity, unicorn/consistent-function-scoping -- Legacy scoring pipeline extracted from DataProcessor; slated for later decomposition. */
import { applyLDCToStats, restoreOriginalStats } from '../computing/ldc';
import { ATTRIBUTE_COEFFS, POSITION_FILTERS, STATS_CONFIG } from '../config/scoreConfig';
import { useSettingsStore } from '../store/useSettingsStore';

import { buildPlayerBestRoleDetails, normalizeRoleScoresMap } from './bestRoleSelection';
import { calculateMarketEfficiency } from './calculateMarketEfficiency';
import { type CleanValueFn } from './cleanValue';
import { computeAttributeScore } from './computeAttributeScore';
import { computeStatScore, type StatDistribution } from './computeStatScore';
import { ensureRoleDistributions, type FilterDistribution } from './roleDistributions';
import { isInRoleGroup } from './roleGroup';
import {
  applyBestRoleViewScores,
  applySelectedRoleBestScores,
  buildCalculatedScoreEntry,
  type ScoredPlayer
} from './scorePostProcessing';

import type { ScoreEntry } from './calculateScoresForAllRoles';
import type { PlayerRow } from './playerRow';

interface CalculateScoresParams {
  calculateScoresForAllRoles: (engine: string) => Map<unknown, ScoreEntry[]>;
  cleanValue: CleanValueFn;
  deriveStats: (player: PlayerRow) => void;
  engine: string;
  filterDistributionCache: Map<string, Record<string, FilterDistribution>>;
  isFirstCalculation: boolean;
  mergedData: PlayerRow[];
  position: string;
  statDistributionCache: Map<string, Record<string, StatDistribution>>;
}

interface CalculateScoresResult {
  calculatedScores: ScoredPlayer[];
  isFirstCalculation: boolean;
}

export function calculateScoresData(params: CalculateScoresParams): CalculateScoresResult {
  const {
    engine,
    position,
    mergedData,
    cleanValue,
    deriveStats,
    calculateScoresForAllRoles,
    filterDistributionCache,
    statDistributionCache
  } = params;
  let isFirstCalculation = params.isFirstCalculation;

  if (!position) return { calculatedScores: [], isFirstCalculation };

  if (isFirstCalculation) {
    const playersWithMins = mergedData.filter((p) => {
      return Number(cleanValue(p.Mins) ?? 0) > 0;
    });

    if (playersWithMins.length > 0) {
      const maxMins = Math.max(...playersWithMins.map((p) => Number(cleanValue(p.Mins))));
      const baseThreshold = maxMins * 0.3;
      const computedThreshold = Math.max(135, Math.min(540, baseThreshold));
      // minMins stays null until the user types a value, so the next import recomputes.
      useSettingsStore.getState().applySettings({ adaptiveMinMins: computedThreshold });
    }

    isFirstCalculation = false;
  }

  const { adaptiveMinMins, minMins } = useSettingsStore.getState().settings;
  const threshold = minMins === null ? adaptiveMinMins || null : minMins;

  if (threshold === null) {
    console.warn(
      'No minimum minutes threshold set. Please set a threshold or load data to calculate adaptive threshold.'
    );
  }

  for (const mergedDatum of mergedData) {
    // Restore raw values first so derivations never read LDC-adjusted
    // inputs and stale *_original fields cannot cause double adjustment.
    restoreOriginalStats(mergedDatum);
    deriveStats(mergedDatum);
    applyLDCToStats(mergedDatum);
  }

  // Settings, LDC or possession may have changed the values behind the distributions.
  statDistributionCache.clear();
  filterDistributionCache.clear();

  let playerBestRoles: null | ReturnType<typeof buildPlayerBestRoleDetails> = null;
  if (position === 'BEST') {
    const bestRoleMap = calculateScoresForAllRoles(engine);
    normalizeRoleScoresMap({
      normalizeAttr: useSettingsStore.getState().settings.normalizeAttr,
      normalizeStat: useSettingsStore.getState().settings.normalizeStat,
      normalizeTotal: useSettingsStore.getState().settings.normalizeTotal,
      roleScoresMap: bestRoleMap
    });
    playerBestRoles = buildPlayerBestRoleDetails(bestRoleMap);
  }

  const resolveRole = (role: string) => {
    const keyStats = STATS_CONFIG[role] || [];
    const { statDist } = ensureRoleDistributions({
      cleanValue,
      filterDistributionCache,
      keyStats,
      mergedData,
      role,
      statDistributionCache,
      threshold
    });
    const coeffs = ATTRIBUTE_COEFFS[engine]?.[role] ?? {};
    return { coeffs, filters: POSITION_FILTERS[role] || {}, keyStats, role, statDist };
  };

  // A ranking for one role lists only its group; the best-role view lists everyone.
  const rankedPlayers =
    position === 'BEST'
      ? mergedData
      : mergedData.filter((player) => isInRoleGroup(player, position));

  const ownBestRoles = new Map<PlayerRow, string | undefined>(
    mergedData.map((player) => [player, playerBestRoles?.get(player.UID)?.role.split('/')[0]])
  );

  const calculatedScores = rankedPlayers.map((p) => {
    const mins = Number(cleanValue(p.Mins) ?? 0);
    // In the best-role view every player is described by their own best role.
    const { coeffs, filters, keyStats, role, statDist } = resolveRole(
      ownBestRoles.get(p) ?? position
    );
    const {
      aD,
      aScore,
      missingAttrCount,
      rangeAttrCount,
      totalAttrWeight: aW
    } = computeAttributeScore(p, coeffs, cleanValue);
    const isLow = threshold !== null && mins < threshold;
    const {
      sD,
      sScore,
      missingStatCount,
      rangeStatCount,
      totalStatWeight: sW
    } = computeStatScore(p, keyStats, { isLow, position: role, statDist }, cleanValue);
    const named = p.basic_name || p.Name || p.Nazwisko || p['Nazwisko i imię'];
    // A column of an export holds a cell; only derived columns hold objects.
    const name = typeof named === 'object' ? 'Unknown' : String(named || 'Unknown');
    const club = String(p.basic_club || p.Club || p.Klub || '-');
    const league = String(p.basic_division || p.Division || p.Liga || '-');
    const playerPosition = String(p.basic_position || p.Position || p.Pozycja || '-');

    return buildCalculatedScoreEntry({
      attrDetails: aD,
      attrScore: aScore,
      cleanValue,
      club,
      coeffKeys: Object.keys(coeffs),
      filters,
      isLow,
      league,
      missingAttrCount,
      missingStatCount,
      name,
      player: p,
      playerPosition,
      rangeAttrCount,
      rangeStatCount,
      statDetails: sD,
      statScore: sScore,
      totalAttrWeight: aW,
      totalStatWeight: sW
    });
  });

  if (playerBestRoles) {
    applyBestRoleViewScores({
      calculatedScores,
      cleanValue,
      playerBestRoles,
      positionFilters: POSITION_FILTERS
    });
  } else {
    const allScores = calculateScoresForAllRoles(engine);
    normalizeRoleScoresMap({
      normalizeAttr: useSettingsStore.getState().settings.normalizeAttr,
      normalizeStat: useSettingsStore.getState().settings.normalizeStat,
      normalizeTotal: useSettingsStore.getState().settings.normalizeTotal,
      roleScoresMap: allScores
    });
    const allPlayerBestRoles = buildPlayerBestRoleDetails(allScores);
    applySelectedRoleBestScores({
      actualPosition: position,
      allPlayerBestRoles,
      allScores,
      calculatedScores
    });
  }

  const filterTotalRatio = (p: ScoredPlayer) => !p.isLow && !p.hasManyMissing;
  const filterStatRatio = (p: ScoredPlayer) => !p.isLow && p.statScore !== undefined;
  const filterAttrRatio = (p: ScoredPlayer) => !p.hasManyMissing && p.attrScore !== undefined;

  const calculateRatiosForType = (
    scoreKey: 'attrScore' | 'statScore' | 'totalScore',
    filterFn: (p: ScoredPlayer) => boolean
  ) => {
    const tempPlayers = calculatedScores.map((p, index) => ({ ...p, tempIndex: index }));
    const sorted = tempPlayers.toSorted((a, b) => (a[scoreKey] || 0) - (b[scoreKey] || 0));
    const valueEfficiencyMap = calculateMarketEfficiency(
      sorted,
      'Transfer Value',
      40,
      scoreKey,
      filterFn
    );
    const wageEfficiencyMap = calculateMarketEfficiency(sorted, 'Wage', 40, scoreKey, filterFn);
    return { valueMap: valueEfficiencyMap, wageMap: wageEfficiencyMap };
  };

  const totalRatios = calculateRatiosForType('totalScore', filterTotalRatio);
  const statRatios = calculateRatiosForType('statScore', filterStatRatio);
  const atrRatios = calculateRatiosForType('attrScore', filterAttrRatio);

  for (const [i, p] of calculatedScores.entries()) {
    const vDataTotal = totalRatios.valueMap.get(i);
    const wDataTotal = totalRatios.wageMap.get(i);
    p.scorePerValue = vDataTotal ? vDataTotal.ratio : null;
    p.scorePerWage = wDataTotal ? wDataTotal.ratio : null;
    p.xValue = vDataTotal ? Math.max(0, vDataTotal.expected) : null;
    p.xWage = wDataTotal ? Math.max(0, wDataTotal.expected) : null;

    const vDataStat = statRatios.valueMap.get(i);
    const wDataStat = statRatios.wageMap.get(i);
    p.scorePerValueStat = vDataStat ? vDataStat.ratio : null;
    p.scorePerWageStat = wDataStat ? wDataStat.ratio : null;

    const vDataAtr = atrRatios.valueMap.get(i);
    const wDataAtr = atrRatios.wageMap.get(i);
    p.scorePerValueAtr = vDataAtr ? vDataAtr.ratio : null;
    p.scorePerWageAtr = wDataAtr ? wDataAtr.ratio : null;

    if (p.scorePerValue === null) {
      p.valueRating = null;
    } else {
      if (p.scorePerValue >= 1.5) p.valueRating = 'niedoceniony';
      else if (p.scorePerValue <= 0.6) p.valueRating = 'przeceniony';
      else p.valueRating = 'fair';
    }

    if (p.scorePerWage === null) {
      p.wageRating = null;
    } else {
      if (p.scorePerWage >= 1.5) p.wageRating = 'niedoceniony';
      else if (p.scorePerWage <= 0.6) p.wageRating = 'przeceniony';
      else p.wageRating = 'fair';
    }
  }

  const vA: number[] = [];
  const vS: number[] = [];
  for (const x of calculatedScores) {
    if (x.statScore !== undefined) vS.push(x.statScore);
    if (x.attrScore !== undefined) vA.push(x.attrScore);
  }
  vS.sort((a, b) => a - b);
  vA.sort((a, b) => a - b);

  const pct = useSettingsStore.getState().settings.percentile / 100;
  const pA = vA[Math.floor(vA.length * pct)] || 0;
  const pS = vS[Math.floor(vS.length * pct)] || 0;
  for (const p of calculatedScores) {
    // A player without a stat or attribute score cannot meet its percentile.
    const statMet = p.statScore !== undefined && p.statScore >= pS;
    const attrMet = p.attrScore !== undefined && p.attrScore >= pA;
    if (statMet && attrMet) p.suggestion = 'Kup';
    else if (statMet && p.dataCategory !== 'Pełne dane') p.suggestion = 'Scoutuj';
    else if (attrMet) p.suggestion = 'Śledź';
    else p.suggestion = 'Pomiń';
  }

  return { calculatedScores, isFirstCalculation };
}
