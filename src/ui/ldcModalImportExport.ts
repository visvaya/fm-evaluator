/* eslint-disable @typescript-eslint/no-floating-promises, sonarjs/cognitive-complexity -- Legacy import/export flow mutates the shared LDC settings singleton by design. */

import { formatLdcValidationError, parseLdcSettingsPayload } from '@/features/ldc/ldcValidation';
import { t } from '@/i18n';
import { errorText } from '@/utils/errorText';

import {
  loadDefaultLDCData,
  loadLeagueMappings,
  normalizeLeagueMappings,
  parseLDCCSV,
  parseLDCHTML,
  saveLeagueMappings
} from '../computing/ldc';
import { createLeagueIdentityKey } from '../computing/ldcMappings';
import { canonicalizeNation } from '../computing/ldcNations';
import { ldcSettings } from '../config/ldcConfig';

import { showAlertModal, showChoiceModal, showConfirmModal } from './ldcModalHelpers';
import { mergeMappingsImpl, validateMappingsJSONImpl } from './ldcModalMappings';
import { saveLDCSettings, updateLDCUI } from './ldcSettings';

import type { LDCSettings, LeagueData, LegacyLeagueMappings } from '../config/ldcConfig';

interface BindImportExportListenersOptions {
  calculateLDC: () => void;
  onMappingsChanged: () => void;
  onSettingsChanged: () => void;
}

function clickInputById(id: string): void {
  document.querySelector<HTMLElement>(id)?.click();
}

// League identity is name+nation; comparing by name alone would treat a
// same-named league from another country as already present.
function leagueKey(league: { name: string; nation?: string }): string {
  return createLeagueIdentityKey(league.name, league.nation ?? '');
}

export function openLdcImportFilePicker(): void {
  clickInputById('#ldc-import-file');
}

export function openLdcImportMappingsFilePicker(): void {
  clickInputById('#ldc-import-mappings-file');
}

export function exportLdcSettingsAction(): void {
  const data = {
    alphaBasket: ldcSettings.alphaBasket,
    alphaSimple: ldcSettings.alphaSimple,
    baseLeague: ldcSettings.baseLeague,
    baseLeagueNation: ldcSettings.baseLeagueNation,
    enabled: ldcSettings.enabled,
    leagues: ldcSettings.leagues,
    mappings: loadLeagueMappings(),
    model: ldcSettings.model
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'ldc-settings.json';
  a.click();
  URL.revokeObjectURL(url);
}

export function exportLdcMappingsAction(): void {
  const data = {
    mappings: loadLeagueMappings()
  };
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'ldc-mappings.json';
  a.click();
  URL.revokeObjectURL(url);
}

function applyMappingsImport(
  { added, errors, mappings, updated }: ReturnType<typeof mergeMappingsImpl>,
  options: BindImportExportListenersOptions
) {
  saveLeagueMappings(mappings);
  showAlertModal(
    t('ldc_import_done_title'),
    t('ldc_import_done_msg', 'ui', { added, errors, updated })
  );
  options.onMappingsChanged();
}

export async function importLdcMappingsFileAction(
  file: File,
  options: BindImportExportListenersOptions
) {
  try {
    const text = await file.text();
    const data: unknown = JSON.parse(text);

    if (!validateMappingsJSONImpl(data)) {
      showAlertModal(t('ldc_import_error_title'), t('ldc_import_mappings_format_msg'));
      return;
    }

    const newMappings = normalizeLeagueMappings(data.mappings);
    const result = mergeMappingsImpl(newMappings, true);

    if (result.updated > 0) {
      showConfirmModal(
        t('ldc_import_conflicts_title'),
        t('ldc_import_conflicts_msg', 'ui', { count: result.updated }),
        () => applyMappingsImport(result, options)
      );
      return;
    }

    applyMappingsImport(result, options);
  } catch (error) {
    showAlertModal(
      t('ldc_import_error_title'),
      t('ldc_import_error_msg', 'ui', { error: errorText(error) })
    );
  }
}

function applyImportedLeagues(
  leagues: LeagueData[],
  settings: Partial<LDCSettings>,
  mappings: LegacyLeagueMappings | null,
  options: BindImportExportListenersOptions
) {
  Object.assign(ldcSettings, settings);
  ldcSettings.leagues = leagues;
  ldcSettings.leagues.forEach((league, index) => (league.rank = index + 1));
  options.calculateLDC();
  updateLDCUI();
  saveLDCSettings();

  if (mappings) {
    saveLeagueMappings(mappings);
  }

  options.onSettingsChanged();
}

export async function importLdcSettingsFileAction(
  file: File,
  options: BindImportExportListenersOptions
) {
  const text = await file.text();
  const fileName = file.name.toLowerCase();
  const isHTML = fileName.endsWith('.html');
  const isJSON = fileName.endsWith('.json');

  let leagues: LeagueData[] = [];
  let settings: Partial<LDCSettings> = {};
  let mappings: LegacyLeagueMappings | null = null;

  if (isJSON) {
    try {
      const result = parseLdcSettingsPayload(JSON.parse(text));
      if (!result.success) {
        showAlertModal(
          t('ldc_import_settings_invalid_title'),
          formatLdcValidationError(result.error)
        );
        return;
      }

      const data = result.data;
      // Canonicalize nations from JSON payloads (may carry raw FM codes from
      // exports made before this fix, or hand-edited files) so identity keys
      // and country comparisons stay consistent with the rest of LDC.
      leagues = data.leagues.map((league) => ({
        ...league,
        nation: canonicalizeNation(league.nation),
        stars: league.stars ?? null
      }));
      mappings = data.mappings ?? null;
      const { alphaBasket, alphaSimple, baseLeague, baseLeagueNation, enabled, model } = data;
      settings = {
        ...(enabled !== undefined && { enabled }),
        ...(model !== undefined && { model }),
        ...(alphaBasket !== undefined && { alphaBasket }),
        ...(alphaSimple !== undefined && { alphaSimple }),
        ...(baseLeague !== undefined && { baseLeague }),
        ...(baseLeagueNation !== undefined && {
          baseLeagueNation: canonicalizeNation(baseLeagueNation)
        })
      };
    } catch (error) {
      showAlertModal(
        t('ldc_import_error_title'),
        t('ldc_import_json_error_msg', 'ui', { error: errorText(error) })
      );
      return;
    }
  } else {
    leagues = isHTML ? parseLDCHTML(text) : parseLDCCSV(text);
  }

  if (leagues.length === 0) {
    showAlertModal(t('ldc_import_no_leagues_title'), t('ldc_import_no_leagues_msg'));
    return;
  }

  const defaultLeagues = await loadDefaultLDCData();
  const defaultLeagueKeys = new Set(defaultLeagues.map((league) => leagueKey(league)));
  const hasCustomLeagues = ldcSettings.leagues.some(
    (league) => !defaultLeagueKeys.has(leagueKey(league))
  );

  if (!hasCustomLeagues) {
    applyImportedLeagues(leagues, settings, mappings, options);
    return;
  }

  const merge = () => {
    const existingLeagueKeys = new Set(ldcSettings.leagues.map((league) => leagueKey(league)));
    const newLeagues = leagues.filter((league) => !existingLeagueKeys.has(leagueKey(league)));

    // Settings (switch, model, alpha, base league) come from the file only on "replace".
    applyImportedLeagues(
      [...ldcSettings.leagues, ...newLeagues],
      {},
      mappings && mergeMappingsImpl(mappings, true).mappings,
      options
    );
  };

  showChoiceModal(t('ldc_import_custom_title'), t('ldc_import_custom_msg'), [
    { id: 'modal-cancel-btn', label: t('ldc_import_cancel') },
    {
      id: 'modal-replace-btn',
      label: t('ldc_import_replace'),
      onSelect: () => applyImportedLeagues(leagues, settings, mappings, options)
    },
    { id: 'modal-merge-btn', isPrimary: true, label: t('ldc_import_merge'), onSelect: merge }
  ]);
}
