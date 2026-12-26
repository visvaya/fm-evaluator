import {
  canonicalizeLeagueKey,
  createLeagueIdentityKey,
  getEffectiveMappings,
  loadLeagueMappings,
  parseLeagueIdentityKey,
  resolveMappingTargetLeague
} from '@/computing/ldcMappings';
import { buildLeagueNameIndex, formatLdcRaw, validateLeague } from '@/computing/ldcUtils';
import { t } from '@/i18n';

import type { BasketProblem, LDCSettings, LeagueData, OrderProblem } from '@/config/ldcConfig';

export type LdcIssueKind =
  | 'configuration'
  | 'consistency-conflict'
  | 'duplicate-ldc'
  | 'order-conflict'
  | 'tiering-conflict';

export interface TieringProblem {
  higherLeagueId: string;
  higherLeagueName: string;
  higherLeagueRank: number;
  higherLeagueStars: number;
  lowerLeagueId: string;
  lowerLeagueName: string;
  lowerLeagueRank: number;
  lowerLeagueStars: number;
}

interface BaseLdcIssue {
  affectedLeagueIds: string[];
  id: string;
  kind: LdcIssueKind;
  summary: string;
  title: string;
}

export interface DuplicateLdcIssue extends BaseLdcIssue {
  kind: 'duplicate-ldc';
  problem: BasketProblem;
}

export interface OrderConflictIssue extends BaseLdcIssue {
  kind: 'order-conflict';
  problem: OrderProblem;
}

export interface TieringConflictIssue extends BaseLdcIssue {
  kind: 'tiering-conflict';
  problem: TieringProblem;
}

export interface ConsistencyConflictIssue extends BaseLdcIssue {
  duplicateProblem: BasketProblem | null;
  kind: 'consistency-conflict';
  orderProblem: null | OrderProblem;
  tieringProblem: null | TieringProblem;
}

export interface ConfigurationIssue extends BaseLdcIssue {
  kind: 'configuration';
}

export type LdcIssue =
  | ConfigurationIssue
  | ConsistencyConflictIssue
  | DuplicateLdcIssue
  | OrderConflictIssue
  | TieringConflictIssue;

export interface LdcIssueGroup {
  id: LdcIssueKind;
  issues: LdcIssue[];
  label: string;
}

function getLeagueIdByIndex(leagues: LeagueData[], leagueIndex: number, fallbackName: string) {
  return leagues[leagueIndex]?.id ?? `${fallbackName}-${leagueIndex}`;
}

function buildConfigurationIssues(settings: LDCSettings): ConfigurationIssue[] {
  const issues: ConfigurationIssue[] = [];
  const baseLeague = resolveMappingTargetLeague(
    { name: settings.baseLeague, nation: settings.baseLeagueNation ?? '' },
    settings.leagues
  );

  if (baseLeague === null) {
    issues.push({
      affectedLeagueIds: [],
      id: 'configuration-base-league',
      kind: 'configuration',
      summary: t('ldc_issue_base_summary', 'ui', { baseLeague: settings.baseLeague }),
      title: t('ldc_apply_invalid_base_title')
    });
  }

  const nameIndex = buildLeagueNameIndex(settings.leagues);
  settings.leagues.forEach((league, index) => {
    const validationErrors = [
      ...validateLeague(league, index, nameIndex),
      ...(settings.model === 'basket' && league.stars === null
        ? [t('ldc_issue_missing_stars')]
        : [])
    ];
    if (validationErrors.length === 0) {
      return;
    }

    issues.push({
      affectedLeagueIds: [league.id ?? `${league.name}-${index}`],
      id: `configuration-league-${league.id ?? index}`,
      kind: 'configuration',
      summary: validationErrors.join('; '),
      title: t('ldc_issue_league_title', 'ui', {
        league: league.name || t('ldc_issue_unnamed_league')
      })
    });
  });

  return [...issues, ...buildLostMappingIssues(settings.leagues)];
}

function formatLeagueLabel(name: string, nation: string) {
  return nation ? `${name} (${nation})` : name;
}

/** Mappings to a removed league whose source is not listed: a listed one reports its own. */
function buildLostMappingIssues(leagues: LeagueData[]): ConfigurationIssue[] {
  const listed = new Set(
    leagues.map((league) => createLeagueIdentityKey(league.name, league.nation))
  );

  return Object.entries(getEffectiveMappings(loadLeagueMappings()))
    .filter(
      ([source, target]) =>
        !listed.has(canonicalizeLeagueKey(source)) && !resolveMappingTargetLeague(target, leagues)
    )
    .map(([source, target]) => {
      const { name, nation = '' } = parseLeagueIdentityKey(source);
      return {
        affectedLeagueIds: [],
        id: `configuration-mapping-${source}`,
        kind: 'configuration',
        summary: t('ldc_issue_lost_mapping_summary', 'ui', {
          target: formatLeagueLabel(target.name, target.nation)
        }),
        title: t('ldc_issue_lost_mapping_title', 'ui', {
          source: formatLeagueLabel(name, nation)
        })
      };
    });
}

export function detectTieringConflicts(leagues: LeagueData[]): TieringProblem[] {
  const sortedLeagues = leagues.toSorted((left, right) => left.rank - right.rank);
  const problems: TieringProblem[] = [];

  for (let index = 0; index < sortedLeagues.length - 1; index += 1) {
    const higherLeague = sortedLeagues[index];
    const lowerLeague = sortedLeagues[index + 1];

    if (
      higherLeague.stars === null ||
      lowerLeague.stars === null ||
      lowerLeague.stars <= higherLeague.stars ||
      typeof higherLeague.id !== 'string' ||
      typeof lowerLeague.id !== 'string'
    ) {
      continue;
    }

    problems.push({
      higherLeagueId: higherLeague.id,
      higherLeagueName: higherLeague.name,
      higherLeagueRank: higherLeague.rank,
      higherLeagueStars: higherLeague.stars,
      lowerLeagueId: lowerLeague.id,
      lowerLeagueName: lowerLeague.name,
      lowerLeagueRank: lowerLeague.rank,
      lowerLeagueStars: lowerLeague.stars
    });
  }

  return problems;
}

function orderSummary({ league1, league2 }: OrderProblem) {
  return t('ldc_issue_order_summary', 'ui', { first: league1, second: league2 });
}

function tieringSummary({ higherLeagueName, lowerLeagueName, lowerLeagueStars }: TieringProblem) {
  return t('ldc_issue_tiering_summary', 'ui', {
    higher: higherLeagueName,
    lower: lowerLeagueName,
    stars: lowerLeagueStars.toFixed(1)
  });
}

function tieringTitle(key: string, { higherLeagueRank, lowerLeagueRank }: TieringProblem) {
  return t(key, 'ui', { higher: higherLeagueRank, lower: lowerLeagueRank });
}

function orderTitle(key: string, { league1Rank, league2Rank }: OrderProblem) {
  return t(key, 'ui', { first: league1Rank, second: league2Rank });
}

function buildDuplicateLdcIssues(basketProblems: BasketProblem[]): DuplicateLdcIssue[] {
  return basketProblems.map((problem, index) => ({
    affectedLeagueIds: problem.leagues.map((league) => league.id ?? league.name),
    id: `duplicate-ldc-${index}-${problem.ldcRaw.toFixed(8)}`,
    kind: 'duplicate-ldc',
    problem,
    summary: problem.leagues.map((league) => league.name).join(', '),
    title: t('ldc_issue_duplicate_title', 'ui', {
      count: problem.leagues.length,
      value: formatLdcRaw(problem.ldcRaw, 3)
    })
  }));
}

function buildOrderConflictIssues(
  settings: LDCSettings,
  orderProblems: OrderProblem[]
): OrderConflictIssue[] {
  return orderProblems.map((problem, index) => ({
    affectedLeagueIds: [
      getLeagueIdByIndex(settings.leagues, problem.league1Index, problem.league1),
      getLeagueIdByIndex(settings.leagues, problem.league2Index, problem.league2)
    ],
    id: `order-conflict-${index}-${problem.league1Index}-${problem.league2Index}`,
    kind: 'order-conflict',
    problem,
    summary: orderSummary(problem),
    title: orderTitle('ldc_issue_order_title', problem)
  }));
}

function buildTieringConflictIssues(tieringProblems: TieringProblem[]): TieringConflictIssue[] {
  return tieringProblems.map((problem, index) => ({
    affectedLeagueIds: [problem.higherLeagueId, problem.lowerLeagueId],
    id: `tiering-conflict-${index}-${problem.higherLeagueId}-${problem.lowerLeagueId}`,
    kind: 'tiering-conflict',
    problem,
    summary: tieringSummary(problem),
    title: tieringTitle('ldc_issue_tiering_title', problem)
  }));
}

function buildConsistencyConflictIssues(
  settings: LDCSettings,
  basketProblems: BasketProblem[],
  orderProblems: OrderProblem[],
  tieringProblems: TieringProblem[]
): ConsistencyConflictIssue[] {
  const issueMap = new Map<string, ConsistencyConflictIssue>();

  orderProblems.forEach((problem, index) => {
    const firstLeagueId = getLeagueIdByIndex(
      settings.leagues,
      problem.league1Index,
      problem.league1
    );
    const secondLeagueId = getLeagueIdByIndex(
      settings.leagues,
      problem.league2Index,
      problem.league2
    );
    const pairIds = [firstLeagueId, secondLeagueId].toSorted((left, right) =>
      left.localeCompare(right)
    );
    const key = pairIds.join('::');

    issueMap.set(key, {
      affectedLeagueIds: pairIds,
      duplicateProblem: null,
      id: `consistency-conflict-order-${index}-${pairIds.join('-')}`,
      kind: 'consistency-conflict',
      orderProblem: problem,
      summary: orderSummary(problem),
      tieringProblem: null,
      title: orderTitle('ldc_issue_ranking_title', problem)
    });
  });

  tieringProblems.forEach((problem, index) => {
    const pairIds = [problem.higherLeagueId, problem.lowerLeagueId].toSorted((left, right) =>
      left.localeCompare(right)
    );
    const key = pairIds.join('::');
    const existingIssue = issueMap.get(key);

    if (existingIssue) {
      existingIssue.id = `consistency-conflict-combined-${index}-${pairIds.join('-')}`;
      existingIssue.summary = `${existingIssue.summary}. ${tieringSummary(problem)}`;
      existingIssue.tieringProblem = problem;
      existingIssue.title = tieringTitle('ldc_issue_ranking_tiering_title', problem);
      return;
    }

    issueMap.set(key, {
      affectedLeagueIds: pairIds,
      duplicateProblem: null,
      id: `consistency-conflict-tiering-${index}-${pairIds.join('-')}`,
      kind: 'consistency-conflict',
      orderProblem: null,
      summary: tieringSummary(problem),
      tieringProblem: problem,
      title: tieringTitle('ldc_issue_tiering_title', problem)
    });
  });

  basketProblems.forEach((problem) => {
    const pairIds = problem.leagues
      .map((league) => league.id ?? league.name)
      .toSorted((left, right) => left.localeCompare(right));
    const key = pairIds.join('::');
    const existingIssue = issueMap.get(key);
    if (!existingIssue) {
      return;
    }

    existingIssue.duplicateProblem = problem;
    existingIssue.summary = `${existingIssue.summary}. ${t('ldc_issue_same_ldc_note')}`;
  });

  return [...issueMap.values()];
}

export function buildLdcIssueGroups(
  settings: LDCSettings,
  basketProblems: BasketProblem[],
  orderProblems: OrderProblem[]
): LdcIssueGroup[] {
  const tieringProblems = detectTieringConflicts(settings.leagues);
  const consistencyIssues = buildConsistencyConflictIssues(
    settings,
    basketProblems,
    orderProblems,
    tieringProblems
  );
  const consistencyPairKeys = new Set(
    consistencyIssues.map((issue) =>
      issue.affectedLeagueIds.toSorted((left, right) => left.localeCompare(right)).join('::')
    )
  );
  const duplicateIssues = buildDuplicateLdcIssues(basketProblems);
  const orderIssues = buildOrderConflictIssues(settings, orderProblems);
  const tieringIssues = buildTieringConflictIssues(tieringProblems);

  const groups: LdcIssueGroup[] = [
    {
      id: 'configuration',
      issues: buildConfigurationIssues(settings),
      label: t('ldc_group_configuration')
    },
    {
      id: 'consistency-conflict',
      issues: consistencyIssues,
      label: t('ldc_group_consistency')
    },
    {
      id: 'duplicate-ldc',
      issues: duplicateIssues,
      label: t('ldc_group_duplicate')
    },
    {
      id: 'order-conflict',
      issues: orderIssues,
      label: t('ldc_group_order')
    },
    {
      id: 'tiering-conflict',
      issues: tieringIssues,
      label: t('ldc_group_tiering')
    }
  ];

  return groups
    .map((group) =>
      group.id === 'order-conflict' || group.id === 'tiering-conflict'
        ? {
            ...group,
            issues: group.issues.filter(
              (issue) =>
                !consistencyPairKeys.has(
                  issue.affectedLeagueIds
                    .toSorted((left, right) => left.localeCompare(right))
                    .join('::')
                )
            )
          }
        : group
    )
    .map((group) =>
      group.id === 'duplicate-ldc'
        ? {
            ...group,
            issues: group.issues.filter(
              (issue) =>
                !consistencyPairKeys.has(
                  issue.affectedLeagueIds
                    .toSorted((left, right) => left.localeCompare(right))
                    .join('::')
                )
            )
          }
        : group
    )
    .filter((group) => group.issues.length > 0);
}
