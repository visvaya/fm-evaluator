import { loadLeagueMappings } from '@/computing/ldcMappings';
import { canonicalizeNation } from '@/computing/ldcNations';
import { DEFAULT_LDC_SETTINGS, ldcSettings } from '@/config/ldcConfig';
import { t } from '@/i18n';
import {
  loadSettings as loadLdcStoredSettings,
  saveSettings as saveLdcStoredSettings
} from '@/ldcStorage';
import { showAlertModal } from '@/ui/ldcModalHelpers';

import { formatLdcValidationError, parseLdcSettingsPayload } from './ldcValidation';

import type { LDCModel, LdcSortColumn, LeagueData, LegacyLeagueMappings } from '@/config/ldcConfig';

export interface PersistedLdcSettingsPayload {
  alphaBasket: number;
  alphaSimple: number;
  baseLeague: string;
  baseLeagueNation?: string;
  enabled: boolean;
  leagues: LeagueData[];
  mappings: LegacyLeagueMappings;
  model: LDCModel;
  sortColumn?: LdcSortColumn;
  sortDirection?: 'asc' | 'desc';
}

const UNREADABLE_LDC_STORAGE_KEY = 'fm-evaluator-ldc-unreadable';

function formatPersistenceError(error: unknown) {
  if (error instanceof Error) {
    return error.message;
  }

  if (typeof error === 'string') {
    return error;
  }

  try {
    return JSON.stringify(error);
  } catch {
    return 'unknown error';
  }
}

function auditPersistenceError(type: 'load' | 'save', error: unknown) {
  if ((window as any).addAudit) {
    (window as any).addAudit(
      `ldc_${type}_error`,
      { error: formatPersistenceError(error), target: 'localStorage' },
      'warn'
    );
  }
}

// The next save overwrites what could not be read, so a copy stays behind.
function keepUnreadableCopy(payload: unknown) {
  try {
    const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
    localStorage.setItem(UNREADABLE_LDC_STORAGE_KEY, text);
  } catch (error) {
    auditPersistenceError('save', error);
  }
}

function validatePersistedPayload(
  payload: unknown,
  onUnreadable?: () => void
): null | PersistedLdcSettingsPayload {
  const result = parseLdcSettingsPayload(payload);
  if (!result.success) {
    auditPersistenceError('load', formatLdcValidationError(result.error));
    keepUnreadableCopy(payload);
    onUnreadable?.();
    return null;
  }

  return {
    alphaBasket: result.data.alphaBasket ?? DEFAULT_LDC_SETTINGS.alphaBasket,
    alphaSimple: result.data.alphaSimple ?? DEFAULT_LDC_SETTINGS.alphaSimple,
    baseLeague: result.data.baseLeague ?? DEFAULT_LDC_SETTINGS.baseLeague,
    // Canonicalize on load so data persisted before this fix (or synced from
    // another device/session) does not carry raw FM codes forever.
    baseLeagueNation: canonicalizeNation(result.data.baseLeagueNation ?? ''),
    enabled: result.data.enabled ?? DEFAULT_LDC_SETTINGS.enabled,
    leagues: result.data.leagues.map((league) => ({
      ...league,
      nation: canonicalizeNation(league.nation),
      stars: league.stars ?? null
    })),
    mappings: result.data.mappings ?? {},
    model: result.data.model ?? DEFAULT_LDC_SETTINGS.model,
    sortColumn: result.data.sortColumn,
    sortDirection: result.data.sortDirection
  };
}

export async function loadPersistedLdcSettings(
  onUnreadable?: () => void
): Promise<null | PersistedLdcSettingsPayload> {
  const stored = await loadLdcStoredSettings();
  return stored ? validatePersistedPayload(stored, onUnreadable) : null;
}

export function buildPersistedLdcSettingsPayload(): PersistedLdcSettingsPayload {
  return {
    alphaBasket: ldcSettings.alphaBasket,
    alphaSimple: ldcSettings.alphaSimple,
    baseLeague: ldcSettings.baseLeague,
    baseLeagueNation: ldcSettings.baseLeagueNation,
    enabled: ldcSettings.enabled,
    leagues: ldcSettings.leagues,
    mappings: loadLeagueMappings(),
    model: ldcSettings.model,
    sortColumn: ldcSettings.sortColumn,
    sortDirection: ldcSettings.sortDirection
  };
}

export async function savePersistedLdcSettings(
  payload: PersistedLdcSettingsPayload = buildPersistedLdcSettingsPayload()
): Promise<void> {
  if (!(await saveLdcStoredSettings(payload))) {
    showAlertModal(t('ldc_save_failed_title'), t('ldc_save_failed_msg'));
  }
}
