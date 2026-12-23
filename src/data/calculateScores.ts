/* eslint-disable sonarjs/max-lines-per-function, sonarjs/cognitive-complexity, unicorn/consistent-function-scoping -- Legacy scoring pipeline extracted from DataProcessor; slated for later decomposition. */
import { applyLDCToStats, restoreOriginalStats } from '../computing/ldc';
import { ATTRIBUTE_COEFFS, POSITION_FILTERS, STATS_CONFIG } from '../config/scoreConfig';
import { useSettingsStore } from '../store/useSettingsStore';

import { buildPlayerBestRoleDetails, normalizeRoleScoresMap } from './bestRoleSelection';
import { calculateMarketEfficiency } from './calculateMarketEfficiency';
import { type CleanValueFn } from './cleanValue';
import { computeAttributeScore } from './computeAttributeScore';
import { computeStatScore, type StatDistribution } from './computeStatScore';
import { ensureRoleDistributions } from './roleDistributions';
import { isInRoleGroup } from './roleGroup';
import {
  applyBestRoleViewScores,
  applySelectedRoleBestScores,
  buildCalculatedScoreEntry
} from './scorePostProcessing';

interface CalculateScoresParams {
  calculateScoresForAllRoles: (engine: string) => any;
  cleanValue: CleanValueFn;
  deriveStats: (player: any) => void;
  engine: string;
  filterDistributionCache: Map<any, any>;
  isFirstCalculation: boolean;
  mergedData: any[];
  position: string;
  statDistributionCache: Map<any, any>;
}

interface CalculateScoresResult {
  calculatedScores: any[];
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
      const mins = cleanValue(p.Mins) as null | number;
      return mins !== null && mins > 0;
    });

    if (playersWithMins.length > 0) {
      const maxMins = Math.max(...playersWithMins.map((p) => cleanValue(p.Mins) as number));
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
    const { statDist }: { statDist: Record<string, StatDistribution> } = ensureRoleDistributions({
      cleanValue,
      filterDistributionCache,
      keyStats,
      mergedData,
      role,
      statDistributionCache,
      threshold
    });
    const coeffs = ATTRIBUTE_COEFFS[engine][role] || {};
    return { coeffs, filters: POSITION_FILTERS[role] || {}, keyStats, role, statDist };
  };

  // A ranking for one role lists only its group; the best-role view lists everyone.
  const rankedPlayers =
    position === 'BEST'
      ? mergedData
      : mergedData.filter((player: Record<string, unknown>) => isInRoleGroup(player, position));

  const ownBestRoles = new Map<unknown, string | undefined>(
    mergedData.map((player: Record<string, unknown>) => [
      player,
      playerBestRoles?.get(player.UID)?.role.split('/')[0]
    ])
  );

  const calculatedScores: any[] = rankedPlayers.map((p) => {
    const mins = (cleanValue(p.Mins) as null | number) ?? 0;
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
    const name = p.basic_name || p.Name || p.Nazwisko || p['Nazwisko i imię'] || 'Unknown';
    const club = p.basic_club || p.Club || p.Klub || '-';
    const league = p.basic_division || p.Division || p.Liga || '-';
    const playerPosition = p.basic_position || p.Position || p.Pozycja || '-';

    return buildCalculatedScoreEntry({
      attrDetails: aD,
      attrScore: aScore,
      cleanValue,
      club,
      coeffKeys: Object.keys(coeffs),
      filters,
      isLow,
      league,
      mins,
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

  const filterTotalRatio = (p: any) => !p.isLow && !p.hasManyMissing;
  const filterStatRatio = (p: any) => !p.isLow;
  const filterAttrRatio = (p: any) => !p.hasManyMissing;

  const calculateRatiosForType = (scoreKey: string, filterFn: (p: any) => boolean) => {
    const tempPlayers = calculatedScores.map((p, index) => ({ ...p, tempIndex: index }));
    tempPlayers.sort((a, b) => (a[scoreKey] || 0) - (b[scoreKey] || 0));
    const valueEfficiencyMap = calculateMarketEfficiency(
      tempPlayers,
      'Transfer Value',
      40,
      scoreKey,
      filterFn
    );
    const wageEfficiencyMap = calculateMarketEfficiency(
      tempPlayers,
      'Wage',
      40,
      scoreKey,
      filterFn
    );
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
    if (x.dataCategory !== 'Brak/niepełne statystyki') vS.push(x.statScore);
    vA.push(x.attrScore);
  }
  vS.sort((a, b) => a - b);
  vA.sort((a, b) => a - b);

  const pct = useSettingsStore.getState().settings.percentile / 100;
  const pA = vA[Math.floor(vA.length * pct)] || 0;
  const pS = vS[Math.floor(vS.length * pct)] || 0;
  for (const p of calculatedScores) {
    // No sample, or no stat score (0), cannot meet the percentile.
    const statMet = vS.length > 0 && p.statScore > 0 && p.statScore >= pS;
    if (statMet && p.attrScore >= pA) p.suggestion = 'Kup';
    else if (statMet && p.dataCategory !== 'Pełne dane') p.suggestion = 'Scoutuj';
    else if (p.attrScore >= pA) p.suggestion = 'Śledź';
    else p.suggestion = 'Pomiń';
  }

  return { calculatedScores, isFirstCalculation };
}
