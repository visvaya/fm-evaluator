/* eslint-disable @typescript-eslint/prefer-for-of */
import { ALL_ROLES, ATTRIBUTE_COEFFS, STATS_CONFIG } from '../config/scoreConfig';

import { computeAttributeScore } from './computeAttributeScore';
import { computeStatScore } from './computeStatScore';
import { ensureRoleDistributions } from './roleDistributions';
import { resolveTotalScore } from './scorePostProcessing';

export interface ScoreEntry {
  attrScore: number;
  hasAttr: boolean;
  hasStat: boolean;
  role: string;
  statScore: number;
  totalScore: number;
}

interface CalculateScoresForAllRolesArgs {
  cleanValue: (value: unknown) => any;
  engine: string;
  mergedData: any[];
  statDistributionCache: Map<any, any>;
  threshold: null | number;
}

export function calculateScoresForAllRolesData({
  cleanValue,
  engine,
  mergedData,
  statDistributionCache,
  threshold
}: CalculateScoresForAllRolesArgs) {
  const allScoresMap = new Map<any, ScoreEntry[]>();

  for (let i = 0; i < mergedData.length; i++) {
    const p: Record<string, unknown> = mergedData[i];
    const uid = p.UID;
    const playerScores: ScoreEntry[] = [];

    for (const role of ALL_ROLES) {
      if (role === 'GK' && p.Position !== 'GK') {
        continue;
      }
      if (role !== 'GK' && p.Position === 'GK') {
        continue;
      }

      const keyStats = STATS_CONFIG[role] || [];
      const coeffs = ATTRIBUTE_COEFFS[engine][role] || {};

      const { aScore, totalAttrWeight } = computeAttributeScore(p, coeffs, cleanValue);
      const mins = cleanValue(p.Mins) || 0;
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
        attrScore: aScore,
        hasAttr,
        hasStat,
        role,
        statScore: sScore,
        totalScore
      });
    }

    allScoresMap.set(uid, playerScores);
  }

  return allScoresMap;
}
