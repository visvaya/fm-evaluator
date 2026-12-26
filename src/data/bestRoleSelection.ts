import { resolveTotalScore } from './scorePostProcessing';

import type { ScoreEntry } from './calculateScoresForAllRoles';

const SCORE_EPSILON = 0.001;

type ScoreKey = 'attrScore' | 'statScore' | 'totalScore';

export interface BestRoleDetails {
  attrRole: string | undefined;
  attrScore: number | undefined;
  /** All scores of the first role in `role`, the one the player is described by. */
  primaryRoleScore: ScoreEntry;
  role: string;
  statRole: string | undefined;
  statScore: number | undefined;
  totalRole: string;
  totalScore: number;
}

interface NormalizeRoleScoresMapArgs {
  normalizeAttr: boolean;
  normalizeStat: boolean;
  normalizeTotal: boolean;
  roleScoresMap: Map<unknown, ScoreEntry[]>;
}

interface GlobalScoreEntry extends ScoreEntry {
  uid: unknown;
}

interface ScoreBounds {
  attr: { max: number; min: number };
  stat: { max: number; min: number };
  total: { max: number; min: number };
}

interface BoundSelector {
  key: keyof ScoreBounds;
  select: (score: GlobalScoreEntry) => number | undefined;
}

function sortRoleNames(roles: string[]) {
  return roles.toSorted((left, right) => left.localeCompare(right)).join('/');
}

function collectTiedRoles(scores: ScoreEntry[], scoreKey: ScoreKey) {
  let bestValue: number | undefined;

  for (const score of scores) {
    const value = score[scoreKey];
    if (value !== undefined && (bestValue === undefined || value > bestValue)) {
      bestValue = value;
    }
  }

  if (bestValue === undefined) {
    return { roleNames: undefined, score: undefined };
  }

  const tiedRoles: string[] = [];
  for (const score of scores) {
    const value = score[scoreKey];
    if (value !== undefined && Math.abs(value - bestValue) < SCORE_EPSILON) {
      tiedRoles.push(score.role);
    }
  }

  return { roleNames: sortRoleNames(tiedRoles), score: bestValue };
}

function collectGlobalScoreEntries(roleScoresMap: Map<unknown, ScoreEntry[]>) {
  const allScoresArray: GlobalScoreEntry[] = [];

  for (const [uid, scores] of roleScoresMap.entries()) {
    for (const score of scores) {
      allScoresArray.push({ ...score, uid });
    }
  }

  return allScoresArray;
}

function collectScoreBounds({
  allScoresArray,
  normalizeAttr,
  normalizeStat,
  normalizeTotal
}: {
  allScoresArray: GlobalScoreEntry[];
  normalizeAttr: boolean;
  normalizeStat: boolean;
  normalizeTotal: boolean;
}) {
  const bounds: ScoreBounds = {
    attr: { max: -Infinity, min: Infinity },
    stat: { max: -Infinity, min: Infinity },
    total: { max: -Infinity, min: Infinity }
  };
  const selectors: BoundSelector[] = [
    normalizeTotal ? { key: 'total', select: (score: GlobalScoreEntry) => score.totalScore } : null,
    normalizeStat ? { key: 'stat', select: (score: GlobalScoreEntry) => score.statScore } : null,
    normalizeAttr ? { key: 'attr', select: (score: GlobalScoreEntry) => score.attrScore } : null
  ].filter((selector): selector is BoundSelector => selector !== null);

  for (const score of allScoresArray) {
    for (const selector of selectors) {
      const value = selector.select(score);
      if (value === undefined) {
        continue;
      }
      bounds[selector.key] = {
        max: Math.max(bounds[selector.key].max, value),
        min: Math.min(bounds[selector.key].min, value)
      };
    }
  }

  return bounds;
}

function normalizeValue(value: number, min: number, max: number) {
  if (max > min) {
    return ((value - min) / (max - min)) * 20;
  }

  if (max === min) {
    return max > 0 ? 20 : 0;
  }

  return value;
}

function normalizeScore(
  value: number | undefined,
  shouldNormalize: boolean,
  min: number,
  max: number
): number | undefined {
  if (value === undefined) {
    return undefined;
  }
  return shouldNormalize ? normalizeValue(value, min, max) : value;
}

function applyNormalizedScores({
  bounds,
  normalizeAttr,
  normalizeStat,
  normalizeTotal,
  roleScoresMap,
  score
}: {
  bounds: ScoreBounds;
  normalizeAttr: boolean;
  normalizeStat: boolean;
  normalizeTotal: boolean;
  roleScoresMap: Map<unknown, ScoreEntry[]>;
  score: GlobalScoreEntry;
}) {
  const nextAttrScore = normalizeScore(
    score.attrScore,
    normalizeAttr,
    bounds.attr.min,
    bounds.attr.max
  );
  const nextStatScore = normalizeScore(
    score.statScore,
    normalizeStat,
    bounds.stat.min,
    bounds.stat.max
  );
  let nextTotalScore = score.totalScore;

  if (normalizeTotal) {
    nextTotalScore = normalizeValue(score.totalScore, bounds.total.min, bounds.total.max);
  } else if (normalizeStat || normalizeAttr) {
    nextTotalScore = resolveTotalScore(
      nextAttrScore ?? 0,
      nextStatScore ?? 0,
      nextAttrScore !== undefined,
      nextStatScore !== undefined
    );
  }

  const playerScores = roleScoresMap.get(score.uid);
  if (!playerScores) {
    return;
  }

  const roleScore = playerScores.find((playerScore) => playerScore.role === score.role);
  if (roleScore) {
    roleScore.totalScore = nextTotalScore;
    roleScore.statScore = nextStatScore;
    roleScore.attrScore = nextAttrScore;
  }
}

export function normalizeRoleScoresMap({
  normalizeAttr,
  normalizeStat,
  normalizeTotal,
  roleScoresMap
}: NormalizeRoleScoresMapArgs) {
  if (!normalizeAttr && !normalizeStat && !normalizeTotal) {
    return roleScoresMap;
  }

  // Group by role so each role is normalized independently – the best player
  // in each role reaches 20.0 rather than being penalized by a different role's max.
  const scoresByRole = Map.groupBy(collectGlobalScoreEntries(roleScoresMap), (entry) => entry.role);

  for (const roleScores of scoresByRole.values()) {
    const bounds = collectScoreBounds({
      allScoresArray: roleScores,
      normalizeAttr,
      normalizeStat,
      normalizeTotal
    });
    for (const score of roleScores) {
      applyNormalizedScores({
        bounds,
        normalizeAttr,
        normalizeStat,
        normalizeTotal,
        roleScoresMap,
        score
      });
    }
  }

  return roleScoresMap;
}

export function buildPlayerBestRoleDetails(roleScoresMap: Map<unknown, ScoreEntry[]>) {
  const playerBestRoles = new Map<unknown, BestRoleDetails>();

  for (const [uid, scores] of roleScoresMap.entries()) {
    if (scores.length === 0) {
      continue;
    }

    const bestTotal = collectTiedRoles(scores, 'totalScore');
    const totalRole = bestTotal.roleNames;
    const totalScore = bestTotal.score;
    if (totalRole === undefined || totalScore === undefined) {
      continue;
    }
    const primaryRole = totalRole.split('/')[0] ?? totalRole;
    const primaryRoleScore = scores.find((score) => score.role === primaryRole);
    // Always found: the name comes from these scores.
    if (!primaryRoleScore) continue;
    const bestStat = collectTiedRoles(scores, 'statScore');
    const bestAttr = collectTiedRoles(scores, 'attrScore');

    playerBestRoles.set(uid, {
      attrRole: bestAttr.roleNames,
      attrScore: bestAttr.score,
      primaryRoleScore,
      role: totalRole,
      statRole: bestStat.roleNames,
      statScore: bestStat.score,
      totalRole,
      totalScore
    });
  }

  return playerBestRoles;
}
