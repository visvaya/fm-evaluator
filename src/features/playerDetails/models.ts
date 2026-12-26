import { translateStoredValue, translateValue } from '@/i18n/translate';
import { formatPlayerValue, getFeetStars } from '@/utils/helpers';

import { formatBreakdownRows } from './formatBreakdownRows';
import { getBestRoleSummary, getRatioCards } from './marketValueModel';
import { getPositionSummary } from './positionSummary';
import { formatRoleRequirements } from './roleRequirementsModel';
import { getAttrWarnings, getStatWarnings } from './warningsModel';

import type { PlayerDetailsModel } from './modelTypes';
import type { Player } from '@/ui/types';

export type {
  PlayerDetailsModel,
  PlayerMetricBreakdownRow,
  PlayerRatioCardModel,
  RoleRequirementItem
} from './modelTypes';

/** A score the player does not have stays missing: the drawer shows a gap, not a zero. */
function scoreOrMissing(value: unknown): null | number {
  return typeof value === 'number' ? value : null;
}

export function getPlayerDetailsModel(player: Player): PlayerDetailsModel {
  const position = getPositionSummary(player);
  const foot = String(player.foot || player.basic_preferred_foot || '–');
  const leftStars = getFeetStars(player.leftFootValue);
  const rightStars = getFeetStars(player.rightFootValue);
  const attrRows = formatBreakdownRows(player.attrDetails);
  const statRows = formatBreakdownRows(player.statDetails);
  const attrWarnings = getAttrWarnings(attrRows);
  const statWarnings = getStatWarnings(player, statRows);
  const ratioCards = getRatioCards(player);
  const bestRoleSummary = getBestRoleSummary(player);

  return {
    age: String(player.age ?? '–'),
    attrRows,
    attrScore: scoreOrMissing(player.attrScore),
    attrWarnings,
    bestRoleSummary,
    club: String(player.club ?? '–'),
    footSummary: `${translateStoredValue(foot) ?? translateValue(foot, 'Preferred Foot')} (L: ${leftStars} / R: ${rightStars})`,
    league: String(player.league ?? '–'),
    mins: String(player.mins ?? '–'),
    name: String(player.name ?? '–'),
    positionSummary: position.primary,
    ratioCards,
    roleRequirements: formatRoleRequirements(player),
    secondaryPositionSummary: position.secondary,
    statRows,
    statScore: scoreOrMissing(player.statScore),
    statWarnings,
    suggestion: translateStoredValue(player.suggestion) ?? String(player.suggestion ?? '–'),
    totalScore: scoreOrMissing(player.totalScore),
    uid: String(player.uid ?? '–'),
    value: formatPlayerValue(player.value),
    wage: formatPlayerValue(player.wage)
  };
}
