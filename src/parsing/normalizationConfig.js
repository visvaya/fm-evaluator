/**
 * NormalizationConfig - Configuration for normalizing wages
 */
export class NormalizationConfig {
  targetWageFrequency = 'yearly';

  /**
   * Create from user settings
   * @param settings - User settings object
   * @returns New instance
   */
  static fromSettings(settings = {}) {
    const config = new NormalizationConfig();

    if (settings.targetWageFrequency) {
      config.targetWageFrequency = settings.targetWageFrequency;
    }

    return config;
  }

  /**
   * Get wage frequency multiplier
   * @param fromFrequency - Source frequency (yearly, monthly, weekly)
   * @returns Multiplier to convert to target frequency
   */
  getWageMultiplier(fromFrequency) {
    const multipliers = {
      monthly: { monthly: 1, weekly: 12 / 52, yearly: 12 },
      weekly: { monthly: 52 / 12, weekly: 1, yearly: 52 },
      yearly: { monthly: 1 / 12, weekly: 1 / 52, yearly: 1 }
    };

    const from = multipliers[fromFrequency] || multipliers.yearly;
    return from[this.targetWageFrequency] || 1;
  }
}
