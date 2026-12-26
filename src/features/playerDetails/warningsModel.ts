import { t } from '@/lib/i18nBridge';

import type { PlayerMetricBreakdownRow } from './modelTypes';
import type { Player } from '@/ui/types';

export function getAttrWarnings(attrRows: PlayerMetricBreakdownRow[]): string[] {
  return [
    attrRows.some((row) => row.isMissing) ? t('player_warning_attr_unknown', 'ui') : null,
    attrRows.some((row) => row.isRange) ? t('player_warning_attr_range', 'ui') : null
  ].filter((warning): warning is string => warning !== null);
}

export function getStatWarnings(player: Player, statRows: PlayerMetricBreakdownRow[]): string[] {
  return [
    player.isLow ? t('player_warning_few_minutes', 'ui') : null,
    statRows.some((row) => row.isMissing && !row.isLow)
      ? t('player_warning_stat_missing', 'ui')
      : null
  ].filter((warning): warning is string => warning !== null);
}
