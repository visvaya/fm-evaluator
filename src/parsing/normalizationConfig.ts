/**
 * How wages are converted to one period.
 */
import type { NormalizationConfig, WageFrequency } from './parserTypes';

const MONTHS_PER_YEAR = 12;
const WEEKS_PER_YEAR = 52;

// Factor that converts an amount of one period (outer key) into another (inner key).
const MULTIPLIERS: Readonly<Record<WageFrequency, Readonly<Record<WageFrequency, number>>>> = {
  monthly: { monthly: 1, weekly: MONTHS_PER_YEAR / WEEKS_PER_YEAR, yearly: MONTHS_PER_YEAR },
  weekly: { monthly: WEEKS_PER_YEAR / MONTHS_PER_YEAR, weekly: 1, yearly: WEEKS_PER_YEAR },
  yearly: { monthly: 1 / MONTHS_PER_YEAR, weekly: 1 / WEEKS_PER_YEAR, yearly: 1 }
};

/** The config of the user's settings; yearly where they name no period. */
export function createNormalizationConfig(
  settings: NormalizationConfig = {}
): Required<NormalizationConfig> {
  return { targetWageFrequency: settings.targetWageFrequency || 'yearly' };
}

/** Factor that converts a wage of `from` into the target period of the config. */
export function wageMultiplier(config: NormalizationConfig, from: WageFrequency): number {
  // 1 for a period that a stored setting misspells: the wage then stays as written.
  return MULTIPLIERS[from][createNormalizationConfig(config).targetWageFrequency] ?? 1;
}
