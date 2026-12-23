export interface AppSettings {
  adaptiveMinMins: null | number;
  defaultPossession: number;
  ldcFilterEnabled: boolean;
  ldcFilterMax: number;
  ldcFilterMin: number;
  maxBeeswarmPlayers: number;
  minMins: null | number;
  normalizeAttr: boolean;
  normalizeStat: boolean;
  normalizeTotal: boolean;
  pAdjEnabled: boolean;
  penaltyXGFactor: number;
  percentile: number;
}

export const defaultSettings: AppSettings = {
  adaptiveMinMins: null,
  defaultPossession: 50,
  ldcFilterEnabled: false,
  ldcFilterMax: 5,
  ldcFilterMin: 0,
  maxBeeswarmPlayers: 500,
  minMins: null,
  normalizeAttr: true,
  normalizeStat: true,
  normalizeTotal: false,
  pAdjEnabled: true,
  penaltyXGFactor: 0.76,
  percentile: 95
};

export interface RawSettingsInput {
  ldcFilterEnabled: boolean;
  ldcFilterMax: string;
  ldcFilterMin: string;
  maxBeeswarmPlayers: string;
  minMins: string;
  normalizeAttr: boolean;
  normalizeStat: boolean;
  normalizeTotal: boolean;
  pAdjEnabled: boolean;
  penaltyXGFactor: string;
  percentile: string;
}

function finiteOr(value: unknown, fallback: number): number {
  return typeof value === 'number' && Number.isFinite(value) ? value : fallback;
}

/** 99 is the highest value whose threshold index still falls inside the list of scores. */
export function toPercentile(value: unknown): number {
  return Math.min(Math.max(finiteOr(value, defaultSettings.percentile), 0), 99);
}

export function parseSettingsInput(raw: RawSettingsInput): Partial<AppSettings> {
  return {
    ldcFilterEnabled: raw.ldcFilterEnabled,
    ldcFilterMax: parseFloat(raw.ldcFilterMax) || 5,
    ldcFilterMin: parseFloat(raw.ldcFilterMin) || 0,
    maxBeeswarmPlayers: parseFloat(raw.maxBeeswarmPlayers) || 500,
    minMins: raw.minMins === '' ? null : parseFloat(raw.minMins),
    normalizeAttr: raw.normalizeAttr,
    normalizeStat: raw.normalizeStat,
    normalizeTotal: raw.normalizeTotal,
    pAdjEnabled: raw.pAdjEnabled,
    penaltyXGFactor: finiteOr(parseFloat(raw.penaltyXGFactor), defaultSettings.penaltyXGFactor),
    percentile: toPercentile(parseFloat(raw.percentile))
  };
}
