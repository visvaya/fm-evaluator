import { isSkippedStat } from './computeStatScore';

import type { BestRoleDetails } from './bestRoleSelection';
import type { ScoreEntry } from './calculateScoresForAllRoles';
import type { PlayerRow } from './playerRow';

interface PositionFilterLimit {
  max?: number;
}

interface RoleScore {
  role: string;
  score: number;
}

/** A player with the scores of the ranking being shown. */
export interface ScoredPlayer extends PlayerRow {
  attrScore: number | undefined;
  bestRole?: BestRoleDetails;
  bestRoleAttr?: RoleScore | undefined;
  bestRoleStat?: RoleScore | undefined;
  bestRoleTotal?: RoleScore | undefined;
  club: string;
  dataCategory: string;
  filters: FilterResult[];
  hasManyMissing: boolean;
  hasStat: boolean;
  isLow: boolean;
  league: string;
  name: string;
  passesFilters: boolean;
  position: string;
  scorePerValue: null | number;
  scorePerValueAtr: null | number;
  scorePerValueStat: null | number;
  scorePerWage: null | number;
  scorePerWageAtr: null | number;
  scorePerWageStat: null | number;
  statScore: number | undefined;
  suggestion?: string;
  totalScore: number;
  uid: string;
  valueRating?: null | string;
  wageRating?: null | string;
  xValue?: null | number;
  xWage?: null | number;
}

export interface FilterResult {
  limit: string;
  name: string;
  passed: boolean;
  skipped: boolean;
  val: string;
}

interface BuildFilterResultsArgs {
  cleanValue: (value: unknown) => unknown;
  filters: Record<string, number | PositionFilterLimit>;
  ignoreSkippedFailures?: boolean;
  player: Readonly<Record<string, unknown>>;
}

interface ApplyBestRoleViewScoresArgs {
  calculatedScores: Partial<ScoredPlayer>[];
  cleanValue: (value: unknown) => unknown;
  playerBestRoles: Map<unknown, BestRoleDetails>;
  positionFilters: Record<string, Record<string, number | PositionFilterLimit>>;
}

interface ApplySelectedRoleBestScoresArgs {
  actualPosition: string;
  allPlayerBestRoles: Map<unknown, BestRoleDetails>;
  allScores: Map<unknown, ScoreEntry[]>;
  calculatedScores: Partial<ScoredPlayer>[];
}

interface BuildCalculatedScoreEntryArgs {
  attrDetails: readonly object[];
  attrScore: number;
  cleanValue: (value: unknown) => unknown;
  club: string;
  coeffKeys: string[];
  filters: Record<string, number | PositionFilterLimit>;
  isLow: boolean;
  league: string;
  missingAttrCount: number;
  missingStatCount: number;
  name: string;
  player: PlayerRow;
  playerPosition: string;
  rangeAttrCount: number;
  rangeStatCount: number;
  statDetails: readonly object[];
  statScore: number;
  totalAttrWeight: number;
  totalStatWeight: number;
}

function getFilterDescriptor(limit: number | PositionFilterLimit, value: number) {
  if (typeof limit === 'object' && limit.max) {
    return {
      passed: value <= limit.max,
      text: `max ${limit.max}`
    };
  }

  if (typeof limit === 'number') {
    return {
      passed: value >= limit,
      text: `min ${limit}`
    };
  }

  return {
    passed: false,
    text: 'min 0'
  };
}

export function buildFilterResults({
  cleanValue,
  filters,
  ignoreSkippedFailures = false,
  player
}: BuildFilterResultsArgs) {
  let passesFilters = true;
  const filterResults: FilterResult[] = [];

  for (const [name, limit] of Object.entries(filters)) {
    const cleaned: unknown = cleanValue(player[name]) ?? null;
    const value = Number(cleaned) || 0;
    // A missing value is a gap, never a zero.
    const skipped = cleaned === null || isSkippedStat(name, player, cleanValue);
    const descriptor = getFilterDescriptor(limit, value);

    if (!descriptor.passed && !(ignoreSkippedFailures && skipped)) {
      passesFilters = false;
    }

    filterResults.push({
      limit: descriptor.text,
      name,
      passed: skipped ? false : descriptor.passed,
      skipped,
      val: skipped ? '-' : value.toFixed(2)
    });
  }

  return { filterResults, passesFilters };
}

export function applyBestRoleViewScores({
  calculatedScores,
  cleanValue,
  playerBestRoles,
  positionFilters
}: ApplyBestRoleViewScoresArgs) {
  for (const player of calculatedScores) {
    const bestRole = playerBestRoles.get(player.uid);

    if (!bestRole) {
      continue;
    }

    player.totalScore = bestRole.totalScore;
    // The parts are those of the role the breakdown shows, not the best of any role.
    player.statScore = bestRole.primaryRoleScore.statScore;
    player.attrScore = bestRole.primaryRoleScore.attrScore;
    player.hasStat = bestRole.primaryRoleScore.hasStat;
    player.bestRole = bestRole;

    const primaryBestRole = bestRole.role.split('/')[0];
    const bestRoleFilters = positionFilters[primaryBestRole] || {};
    const { filterResults, passesFilters } = buildFilterResults({
      cleanValue,
      filters: bestRoleFilters,
      ignoreSkippedFailures: true,
      player
    });

    player.passesFilters = passesFilters;
    player.filters = filterResults;
  }
}

function toRoleScore(role: string | undefined, score: number | undefined): RoleScore | undefined {
  return role === undefined || score === undefined ? undefined : { role, score };
}

export function applySelectedRoleBestScores({
  actualPosition,
  allPlayerBestRoles,
  allScores,
  calculatedScores
}: ApplySelectedRoleBestScoresArgs) {
  for (const player of calculatedScores) {
    const scores = allScores.get(player.uid);
    const bestRole = allPlayerBestRoles.get(player.uid);

    if (!scores || scores.length === 0 || !bestRole) {
      continue;
    }

    player.bestRoleTotal = { role: bestRole.totalRole, score: bestRole.totalScore };
    player.bestRoleStat = toRoleScore(bestRole.statRole, bestRole.statScore);
    player.bestRoleAttr = toRoleScore(bestRole.attrRole, bestRole.attrScore);

    const selectedRoleScore = scores.find((score) => score.role === actualPosition);
    if (selectedRoleScore) {
      player.totalScore = selectedRoleScore.totalScore;
      player.statScore = selectedRoleScore.statScore;
      player.attrScore = selectedRoleScore.attrScore;
    }
  }
}

function inferDataCategory({
  coeffKeys,
  hasManyMissing,
  isLow,
  missingAttrCount,
  missingStatCount,
  rangeAttrCount,
  statDetails
}: {
  coeffKeys: string[];
  hasManyMissing: boolean;
  isLow: boolean;
  missingAttrCount: number;
  missingStatCount: number;
  rangeAttrCount: number;
  statDetails: readonly object[];
}) {
  const hasAnyAttr = coeffKeys.length > 0 && missingAttrCount < coeffKeys.length;
  const hasAnyStat = !isLow && missingStatCount < statDetails.length;

  if (!hasAnyAttr && !hasAnyStat) {
    return 'Brak danych';
  }
  if (hasAnyAttr && (!hasAnyStat || missingStatCount > 0)) {
    return 'Brak/niepełne statystyki';
  }
  if (hasAnyStat && hasManyMissing) {
    return 'Brak/mało atrybutów';
  }
  if (rangeAttrCount > 0 || missingAttrCount > 0) {
    return 'Zakresy/niepełne atrybuty';
  }

  return 'Pełne dane';
}

/** The total is the mean of the parts the role can score: attributes, statistics or both. */
export function resolveTotalScore(
  attrScore: number,
  statScore: number,
  hasAttr: boolean,
  hasStat: boolean
) {
  if (hasAttr && hasStat) {
    return (attrScore + statScore) / 2;
  }
  if (hasAttr) {
    return attrScore;
  }
  if (hasStat) {
    return statScore;
  }

  return 0;
}

function resolveDisplayValue(player: PlayerRow) {
  return (
    player.basic_transfer_value_display ||
    player['Transfer Value'] ||
    player['Wartość'] ||
    player.basic_transfer_value
  );
}

function resolveDisplayWage(player: PlayerRow) {
  return player.basic_wage_display || player.Wage || player['Płaca'] || player.basic_wage;
}

function textOrNumber(cell: unknown): number | string | undefined {
  return typeof cell === 'number' || typeof cell === 'string' ? cell : undefined;
}

/** The cells a ranked and an imported player show under one name; an absent one stays missing. */
export function resolvePlayerColumns(player: PlayerRow, cleanValue: (value: unknown) => unknown) {
  const mins = cleanValue(player.Mins);
  const foot = player.basic_preferred_foot || player['Preferred Foot'];
  return {
    age: textOrNumber(player.basic_age || player.Age || player.Wiek || undefined),
    foot: typeof foot === 'string' ? foot : undefined,
    mins: mins === null ? undefined : Number(mins),
    value: textOrNumber(resolveDisplayValue(player)),
    wage: textOrNumber(resolveDisplayWage(player))
  };
}

export function buildCalculatedScoreEntry({
  attrDetails,
  attrScore,
  cleanValue,
  club,
  coeffKeys,
  filters,
  isLow,
  league,
  missingAttrCount,
  missingStatCount,
  name,
  player,
  playerPosition,
  rangeAttrCount,
  rangeStatCount,
  statDetails,
  statScore,
  totalAttrWeight,
  totalStatWeight
}: BuildCalculatedScoreEntryArgs): ScoredPlayer {
  const hasManyMissing = coeffKeys.length > 0 && missingAttrCount / coeffKeys.length >= 0.5;
  const dataCategory = inferDataCategory({
    coeffKeys,
    hasManyMissing,
    isLow,
    missingAttrCount,
    missingStatCount,
    rangeAttrCount,
    statDetails
  });
  const hasRangeAttrs = rangeAttrCount > 0;
  const hasMissingAttrs = missingAttrCount > 0;
  const hasRangeStats = rangeStatCount > 0;
  const hasMissingStats = missingStatCount > 0;
  const hasAnyRange = hasRangeAttrs || hasRangeStats;
  const shouldItalicizeAttrScore = hasRangeAttrs || hasMissingAttrs;
  const shouldItalicizeStatScore = hasRangeStats || hasMissingStats;
  const { filterResults, passesFilters } = buildFilterResults({ cleanValue, filters, player });
  const hasAttr = totalAttrWeight > 0;
  const hasStat = totalStatWeight > 0;
  const totalScore = resolveTotalScore(attrScore, statScore, hasAttr, hasStat);

  return {
    ...player,
    ...resolvePlayerColumns(player, cleanValue),
    attrDetails,
    attrScore: hasAttr ? attrScore : undefined,
    club,
    dataCategory,
    filters: filterResults,
    hasAnyRange,
    hasManyMissing,
    hasMissingAttrs,
    hasMissingStats,
    hasRangeAttrs,
    hasRangeStats,
    hasStat,
    isLow,
    league,
    name,
    passesFilters,
    pos2: player['Sec. Position'],
    pos2Array: player.pos2Array || [],
    position: playerPosition,
    positionArray: player.positionArray || [],
    scorePerValue: null,
    scorePerValueAtr: null,
    scorePerValueStat: null,
    scorePerWage: null,
    scorePerWageAtr: null,
    scorePerWageStat: null,
    shouldItalicizeAttrScore,
    shouldItalicizeStatScore,
    statDetails,
    statScore: hasStat ? statScore : undefined,
    totalScore,
    uid: String(player.UID || player.basic_uid || '')
  };
}
