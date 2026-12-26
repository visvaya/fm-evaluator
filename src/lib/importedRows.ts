import { createCleanValue } from '@/data/cleanValue';
import { resolvePlayerColumns } from '@/data/scorePostProcessing';
import { setPlayerRuntimeRows } from '@/lib/playerRuntimeCache';
import { useTableStore } from '@/store/useTableStore';

import type { PlayerRow } from '@/data/playerRow';
import type { Player } from '@/ui/types';

const cleanValue = createCleanValue(new Map());

/** The first of the row's columns that has a value, as text. */
function firstText(row: PlayerRow, keys: readonly string[], fallback = ''): string {
  const value = keys.map((key) => row[key]).find((cell) => cell !== undefined && cell !== null);
  return typeof value === 'string' || typeof value === 'number' ? String(value) : fallback;
}

function normalizePlayer(row: PlayerRow): Player {
  return {
    ...row,
    ...resolvePlayerColumns(row, cleanValue),
    club: firstText(row, ['club', 'basic_club', 'Club', 'Klub']),
    league: firstText(row, ['league', 'basic_league', 'Division', 'Liga', 'League']),
    name: firstText(row, ['name', 'basic_name', 'Name', 'Nazwisko', 'Nazwisko i imię'], 'Unknown'),
    position: firstText(row, ['basic_position', 'Position', 'Pozycja']) || undefined,
    uid: firstText(row, ['uid', 'UID', 'basic_uid'])
  };
}

/** Puts the imported players, not a ranking, in the table. */
export function showImportedRows(mergedData: readonly PlayerRow[]): Player[] {
  const rows = mergedData.map(normalizePlayer);
  const state = useTableStore.getState();
  state.setData(rows);
  state.setFilteredData(rows);
  state.setAnalysisReady(false);
  state.setComparisonRuntime(null);
  setPlayerRuntimeRows(rows);
  return rows;
}
