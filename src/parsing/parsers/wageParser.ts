/**
 * Parses wage values with frequency normalization
 */
import { wageMultiplier } from '../normalizationConfig';

import { parseCurrency, parseCurrencyRange, type MoneyRange } from './currencyParser';

import type {
  LanguageConfig,
  NormalizationConfig,
  ParseFormat,
  RawValue,
  WageFrequency
} from '../parserTypes';

// Checked in this order. A token ends where no word
// character follows, so a dotted abbreviation also matches at the end ("tyg.").
const FREQUENCY_PATTERNS: readonly (readonly [WageFrequency, RegExp])[] = [
  ['weekly', /\b(?:p\/w|p\/tyg|tyg\.|weekly|semanal|semaine|woche)(?!\w)/i],
  ['monthly', /\b(?:p\/m|p\/mies|mies\.|monthly|mensual|mensuel|monat)(?!\w)/i],
  ['yearly', /\b(?:p\/a|p\/rok|rok\.|yearly|anual|annuel|jahr)(?!\w)/i]
];

/**
 * Splits a raw wage into its frequency and the amount without the frequency token, so that a
 * multiplier suffix stays at the end of the amount ("250K zł p/tyg" -> "250K zł", weekly).
 * The frequency is null when the text names none.
 */
export function splitFrequency<Value>(value: Value): {
  amount: string | Value;
  frequency: null | WageFrequency;
} {
  if (typeof value !== 'string') return { amount: value, frequency: null };
  for (const [frequency, pattern] of FREQUENCY_PATTERNS) {
    const match = pattern.exec(value);
    if (match) {
      const amount = value.slice(0, match.index) + value.slice(match.index + match[0].length);
      return { amount, frequency };
    }
  }
  return { amount: value, frequency: null };
}

// A wage that names no period is a yearly one.
const periodFactor = (
  frequency: null | WageFrequency,
  config: NormalizationConfig | null
): number => (config ? wageMultiplier(config, frequency ?? 'yearly') : 1);

/** A wage converted to the period of the config; as written without one. */
export function parseWage(
  value: RawValue,
  format: ParseFormat = {},
  config: NormalizationConfig | null = null,
  languageConfig: LanguageConfig = {}
): null | number {
  const { amount, frequency } = splitFrequency(value);
  const currencyValue = parseCurrency(amount, format, languageConfig);

  return currencyValue === null ? null : currencyValue * periodFactor(frequency, config);
}

/**
 * Bounds of a money range, converted to the same period as `parseWage` converts its midpoint.
 * Without a normalization config they stay as written; null when the text is not a range.
 */
export function parseWageRange(
  value: unknown,
  format: ParseFormat = {},
  config: NormalizationConfig | null = null,
  languageConfig: LanguageConfig = {}
): MoneyRange | null {
  const { amount, frequency } = splitFrequency(value);
  const bounds = parseCurrencyRange(amount, format, languageConfig);
  if (bounds === null) return null;
  const factor = periodFactor(frequency, config);
  return { high: bounds.high * factor, low: bounds.low * factor };
}
