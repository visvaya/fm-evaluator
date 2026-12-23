/**
 * StatisticParser - Parses statistic values (float, can be negative)
 */
export class StatisticParser {
  /**
   * Parse statistic value
   * @param value - Raw value string
   * @param formatContext - Format context with decimal separator
   * @returns Parsed float value or null if invalid
   */
  parse(value, formatContext = {}) {
    if (!value || value === '' || value === '-' || value === 'N/A') {
      return null;
    }

    let str = String(value).trim();

    // Handle negative values
    let isNegative = false;
    if (str.startsWith('-')) {
      isNegative = true;
      str = str.slice(1);
    } else if (str.startsWith('(') && str.endsWith(')')) {
      isNegative = true;
      str = str.slice(1, -1);
    }

    // Thousands go first: a grouping dot would cut off a decimal comma that had become a dot
    const thousandSep = formatContext.thousandSeparator;
    if (thousandSep) {
      str = str.replaceAll(thousandSep, '');
    }

    // Normalize decimal separator
    const decimalSep = formatContext.decimalSeparator || '.';
    if (decimalSep === ',') {
      str = str.replace(',', '.');
    }

    // Remove non-breaking spaces
    str = str.replaceAll('\u00A0', ' ').replaceAll(/\s+/g, '');

    const num = parseFloat(str);

    if (isNaN(num)) {
      return null;
    }

    return isNegative ? -num : num;
  }
}
