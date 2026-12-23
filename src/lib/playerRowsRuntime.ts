import { getPlayerRuntimeRows } from '@/lib/playerRuntimeCache';
import { useTableStore } from '@/store/useTableStore';

export function hasActivePlayerRows(): boolean {
  return getPlayerRuntimeRows().length > 0 || useTableStore.getState().data.length > 0;
}

export function hasAnalyzedPlayerRows(): boolean {
  const state = useTableStore.getState();
  return state.analysisReady && state.data.length > 0;
}
