/* eslint-disable fp/no-mutation -- the legacy table store is a shared mutable object */

import { processor } from '@/data/dataProcessor';
import { createPlayerDetailsComparisonRuntimeFromProcessor } from '@/features/playerDetails/comparisonRuntime';
import { showImportedRows } from '@/lib/importedRows';
import { setPlayerRuntimeRows } from '@/lib/playerRuntimeCache';
import { markFiltersDirty, store as legacyTableStore } from '@/store/tableStore';
import { getEffectiveMinMins } from '@/store/useSettingsStore';
import { useTableStore } from '@/store/useTableStore';

import type { ScoredPlayer } from '@/data/scorePostProcessing';

export function runAnalysis(selectedEngine?: string, selectedPosition?: string): ScoredPlayer[] {
  const state = useTableStore.getState();
  const engine = selectedEngine || state.currentEngine || 'Default';
  const position = selectedPosition || state.currentPosition || '';

  if (!position) {
    return [];
  }

  state.setEngine(engine as typeof state.currentEngine);
  state.setPosition(position);
  state.setAnalyzing(true);

  try {
    processor.calculateScores(engine, position);
    const results = processor.calculatedScores || [];
    markFiltersDirty();
    legacyTableStore.filteredDataCache = [];
    legacyTableStore.lastSortedRows = [];
    // A role that ranks nobody leaves the import on screen, so another role can be chosen.
    if (results.length === 0) {
      showImportedRows(processor.mergedData);
      return results;
    }

    state.setData(results);
    state.setFilteredData(results);
    state.setAnalysisReady(true);
    state.setComparisonRuntime(
      createPlayerDetailsComparisonRuntimeFromProcessor(getEffectiveMinMins())
    );
    setPlayerRuntimeRows(processor.mergedData);
    return results;
  } finally {
    state.setAnalyzing(false);
  }
}
