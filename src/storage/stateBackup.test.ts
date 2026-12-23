// @vitest-environment jsdom
import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';

import { loadMappings, loadSettings } from '../ldcStorage';

import {
  createDbBackup,
  loadLdcMappingTemplatesDb,
  restoreDbBackup,
  saveLdcMappingsDb,
  saveLdcMappingTemplatesDb,
  saveLdcSettingsDb,
  saveUIStateDb
} from './db';
import { createStateBackup, loadUIState, restoreState } from './state';

async function loadEffective() {
  const loaded: unknown[] = await Promise.all([loadMappings(), loadSettings(), loadUIState()]);
  const [mappings, settings, ui] = loaded;
  return { mappings, settings, ui };
}

describe('createStateBackup', () => {
  it('keeps values that only web storage holds, so that a restore can be undone', async () => {
    const empty = await createDbBackup();
    await saveLdcMappingsDb({ league: 'older' });
    await saveLdcSettingsDb({ model: 'older' });
    await saveUIStateDb({ rowsPerPage: 25 });
    const older = await createDbBackup();
    await restoreDbBackup(empty);
    // Templates share the mappings table, so it is not empty while the mappings row is missing.
    await saveLdcMappingTemplatesDb({ kept: {} });
    // What a save leaves behind when the database refuses it.
    localStorage.setItem('fm24-evaluator-ldc-mappings-v1', '{"league":"local"}');
    localStorage.setItem('fm24-evaluator-ldc-v1', '{"model":"local"}');
    localStorage.setItem('fm24-evaluator-state-v1', '{"rowsPerPage":100}');
    const before = await loadEffective();

    const safety = await createStateBackup('before restore');
    await restoreState(older);
    await expect(loadEffective()).resolves.toEqual({
      mappings: { league: 'older' },
      settings: { model: 'older' },
      ui: { rowsPerPage: 25 }
    });
    await restoreState(safety);

    await expect(loadEffective()).resolves.toEqual(before);
    await expect(loadLdcMappingTemplatesDb()).resolves.toEqual({ kept: {} });
  });
});
