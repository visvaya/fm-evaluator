import { ALL_ROLES, ATTRIBUTE_COEFFS, STATS_CONFIG } from '../config/scoreConfig';

import { computeAttributeScore } from './computeAttributeScore';
import { computeStatScore, type StatDistribution } from './computeStatScore';
import { ensureRoleDistributions } from './roleDistributions';
import { isInRoleGroup } from './roleGroup';
import { resolveTotalScore } from './scorePostProcessing';

export interface ScoreEntry {
  attrScore: number | undefined;
  hasAttr: boolean;
  hasStat: boolean;
  role: string;
  statScore: number | undefined;
  totalScore: number;
}

function scoreOrGap(score: number, hasScore: boolean): number | undefined {
  return hasScore ? score : undefined;
}

interface CalculateScoresForAllRolesArgs {
  cleanValue: (value: unknown) => unknown;
  engine: string;
  mergedData: readonly Readonly<Record<string, unknown>>[];
  statDistributionCache: Map<string, Record<string, StatDistribution>>;
  threshold: null | number;
}

export function calculateScoresForAllRolesData({
  cleanValue,
  engine,
  mergedData,
  statDistributionCache,
  threshold
}: CalculateScoresForAllRolesArgs) {
  const allScoresMap = new Map<unknown, ScoreEntry[]>();

  for (const p of mergedData) {
    const { Mins, UID: uid } = p;
    const playerScores: ScoreEntry[] = [];

    for (const role of ALL_ROLES) {
      if (!isInRoleGroup(p, role)) {
        continue;
      }

      const keyStats = STATS_CONFIG[role] || [];
      const coeffs = ATTRIBUTE_COEFFS[engine][role] || {};

      const { aScore, totalAttrWeight } = computeAttributeScore(p, coeffs, cleanValue);
      const mins = Number(cleanValue(Mins) || 0);
      const isLow = threshold !== null && mins < threshold;
      const { statDist } =
        isLow || keyStats.length === 0
          ? { statDist: {} }
          : ensureRoleDistributions({
              cleanValue,
              keyStats,
              mergedData,
              role,
              statDistributionCache,
              threshold
            });
      const { sScore, totalStatWeight } = computeStatScore(
        p,
        keyStats,
        { isLow, position: role, statDist },
        cleanValue
      );

      const hasAttr = totalAttrWeight > 0;
      const hasStat = totalStatWeight > 0;
      const totalScore = resolveTotalScore(aScore, sScore, hasAttr, hasStat);
      playerScores.push({
        attrScore: scoreOrGap(aScore, hasAttr),
        hasAttr,
        hasStat,
        role,
        statScore: scoreOrGap(sScore, hasStat),
        totalScore
      });
    }

    allScoresMap.set(uid, playerScores);
  }

  return allScoresMap;
}
