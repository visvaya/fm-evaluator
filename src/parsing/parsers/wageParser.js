/**
 * WageParser - Parses wage values with frequency normalization
 */
import { CurrencyParser } from './currencyParser.js';

// Checked in this order. A token ends where no word
// character follows, so a dotted abbreviation also matches at the end ("tyg.").
const FREQUENCY_PATTERNS = [
  ['weekly', /\b(?:p\/w|p\/tyg|tyg\.|weekly|semanal|semaine|woche)(?!\w)/i],
  ['monthly', /\b(?:p\/m|p\/mies|mies\.|monthly|mensual|mensuel|monat)(?!\w)/i],
  ['yearly', /\b(?:p\/a|p\/rok|rok\.|yearly|anual|annuel|jahr)(?!\w)/i]
];

/**
 * Splits a raw wage into its frequency and the amount without the frequency token, so that a
 * multiplier suffix stays at the end of the amount ("250K zł p/tyg" -> "250K zł", weekly).
 * The frequency is null when the text names none.
 */
export function splitFrequency(value) {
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
const periodFactor = (frequency, normalizationConfig) =>
  normalizationConfig ? normalizationConfig.getWageMultiplier(frequency ?? 'yearly') : 1;

export class WageParser {
  constructor() {
    this.currencyParser = new CurrencyParser();
  }

  /**
   * Parse wage value with frequency normalization
   * @param value - Raw wage string
   * @param formatContext - Format context
   * @param {{ getWageMultiplier: (frequency: string) => number } | null} normalizationConfig -
   *   Normalization configuration
   * @param languageConfig - Language configuration
   * @returns Normalized wage value or null
   */
  parse(value, formatContext = {}, normalizationConfig = null, languageConfig = {}) {
    const { amount, frequency } = splitFrequency(value);
    const currencyValue = this.currencyParser.parseCurrency(amount, formatContext, languageConfig);

    return currencyValue === null
      ? null
      : currencyValue * periodFactor(frequency, normalizationConfig);
  }

  /**
   * Bounds of a money range, converted to the same period as `parse` converts its midpoint.
   * Without a normalization config they stay as written.
   * @param {unknown} value - Raw cell
   * @param {*} [formatContext] - Format context
   * @param {{ getWageMultiplier: (frequency: string) => number } | null} [normalizationConfig] -
   *   Normalization configuration
   * @param {*} [languageConfig] - Language configuration
   * @returns {{ high: number, low: number } | null} null when the text is not a range
   */
  parseRangeBounds(value, formatContext = {}, normalizationConfig = null, languageConfig = {}) {
    const { amount, frequency } = splitFrequency(value);
    const bounds = this.currencyParser.parseRangeBounds(amount, formatContext, languageConfig);
    if (bounds === null) return null;
    const factor = periodFactor(frequency, normalizationConfig);
    return { high: bounds.high * factor, low: bounds.low * factor };
  }
}
