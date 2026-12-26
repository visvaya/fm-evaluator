import { loadLeagueMappings } from '@/computing/ldcMappings';
import { canonicalizeNation } from '@/computing/ldcNations';
import { DEFAULT_LDC_SETTINGS, ldcSettings } from '@/config/ldcConfig';
import { t } from '@/i18n';
import {
  loadSettings as loadLdcStoredSettings,
  saveSettings as saveLdcStoredSettings
} from '@/ldcStorage';
import { showAlertModal } from '@/ui/ldcModalHelpers';

import {
  formatLdcValidationError,
  normalizeLdcStars,
  parseLdcSettingsPayload,
  salvageLdcSettingsPayload
} from './ldcValidation';

import type { LDCModel, LdcSortColumn, LeagueData, LegacyLeagueMappings } from '@/config/ldcConfig';

export interface PersistedLdcSettingsPayload {
  alphaBasket: number;
  alphaSimple: number;
  baseLeague: string;
  baseLeagueNation?: string;
  enabled: boolean;
  leagues: LeagueData[];
  mappings?: LegacyLeagueMappings;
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
function keepUnreadableCopy(payload: unknown): boolean {
  try {
    const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
    localStorage.setItem(UNREADABLE_LDC_STORAGE_KEY, text);
    return true;
  } catch (error) {
    auditPersistenceError('save', error);
    return false;
  }
}

// Stars off the half step were once accepted; they must not reject all the settings.
function repairStars(payload: unknown): unknown {
  if (
    !payload ||
    typeof payload !== 'object' ||
    !('leagues' in payload) ||
    !Array.isArray(payload.leagues)
  ) {
    return payload;
  }

  return {
    ...payload,
    leagues: payload.leagues.map((league: unknown) =>
      !!league &&
      typeof league === 'object' &&
      'stars' in league &&
      typeof league.stars === 'number'
        ? { ...league, stars: normalizeLdcStars(league.stars) }
        : league
    )
  };
}

/** What happens to stored data that does not validate; `isCopied` says whether a copy was kept. */
interface UnreadableSettingsHandlers {
  onRepaired?: (isCopied: boolean) => void;
  onUnreadable?: (isCopied: boolean) => void;
}

function parsePersistedPayload(
  payload: unknown,
  { onRepaired, onUnreadable }: UnreadableSettingsHandlers
) {
  const repaired = repairStars(payload);
  const result = parseLdcSettingsPayload(repaired);
  if (result.success) return result.data;

  auditPersistenceError('load', formatLdcValidationError(result.error));
  const salvaged = parseLdcSettingsPayload(salvageLdcSettingsPayload(repaired));
  const isCopied = keepUnreadableCopy(payload);
  if (!salvaged.success) {
    onUnreadable?.(isCopied);
    return null;
  }

  onRepaired?.(isCopied);
  return salvaged.data;
}

function validatePersistedPayload(
  payload: unknown,
  handlers: UnreadableSettingsHandlers
): null | PersistedLdcSettingsPayload {
  const data = parsePersistedPayload(payload, handlers);
  if (!data) return null;
  // The default base league comes with its own country, whatever was stored beside it.
  const storedNation = data.baseLeague
    ? data.baseLeagueNation
    : DEFAULT_LDC_SETTINGS.baseLeagueNation;

  return {
    alphaBasket: data.alphaBasket ?? DEFAULT_LDC_SETTINGS.alphaBasket,
    alphaSimple: data.alphaSimple ?? DEFAULT_LDC_SETTINGS.alphaSimple,
    baseLeague: data.baseLeague ?? DEFAULT_LDC_SETTINGS.baseLeague,
    // Canonicalize on load so data persisted before this fix (or synced from
    // another device/session) does not carry raw FM codes forever.
    baseLeagueNation: canonicalizeNation(storedNation ?? ''),
    enabled: data.enabled ?? DEFAULT_LDC_SETTINGS.enabled,
    leagues: data.leagues.map((league) => ({
      ...league,
      nation: canonicalizeNation(league.nation),
      stars: league.stars ?? null
    })),
    // Left out when not stored here: an empty list would overwrite the mappings store.
    ...(data.mappings && { mappings: data.mappings }),
    model: data.model ?? DEFAULT_LDC_SETTINGS.model,
    sortColumn: data.sortColumn,
    sortDirection: data.sortDirection
  };
}

export async function loadPersistedLdcSettings(
  handlers: UnreadableSettingsHandlers = {}
): Promise<null | PersistedLdcSettingsPayload> {
  const stored = await loadLdcStoredSettings();
  return stored ? validatePersistedPayload(stored, handlers) : null;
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
