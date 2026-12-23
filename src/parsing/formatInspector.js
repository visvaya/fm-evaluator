/**
 * FormatInspector - Detects data formats independently of language
 * Exports to: window.FormatInspector
 *
 * KEY PRINCIPLE: FormatContext is per-file, not global. Each file in Merge mode
 * has its own FormatContext. This is critical because a user may upload
 * Attributes.html (PL format, commas) and Stats.html (EN format, dots) -
 * each must have its own context.
 *
 * Separators, date order and wage periods are read from every row: the evidence for them may
 * first appear far down the file. Only confidence and the currency symbol use a small sample.
 */
import { stripTrailingParenthetical } from './parsers/dateParser.js';
import { splitFrequency } from './parsers/wageParser.js';

const NUMERIC_TYPES = new Set(['currency', 'integer', 'statistic']);

// A first group of 1-3 digits, a separator and exactly three digits ("1,950"; not "0.125").
const GROUPED_NUMBER = /^[1-9]\d{0,2}([.,\s])\d{3}(?!\d)/;
// One or two digits after a dot or comma, after any thousand groups ("7.5", "1.234,5").
const DECIMAL_NUMBER = /^\d+(?:[.,\s]\d{3})*([.,])\d{1,2}(?!\d)/;

// The text from its first digit on, without a leading currency symbol or sign.
function numberText(value) {
  const text = String(value);
  const start = text.search(/\d/);
  return start === -1 ? '' : text.slice(start);
}

class FormatInspector {
  constructor() {
    // Check dependencies
    if (window.SchemaRegistry === undefined) {
      throw new TypeError('SchemaRegistry must be loaded before FormatInspector');
    }
  }

  /**
   * Analyze file data and return FormatContext
   * @param fileData - Array of data rows
   * @param columnMap - Map of column index to schema ID
   * @param schemaRegistry - Schema registry instance
   * @param fileId - Unique file identifier
   * @param languageConfig - Language configuration
   * @returns FormatContext object
   */
  analyze(fileData, columnMap, schemaRegistry, fileId, languageConfig = {}) {
    const sample = this.smartSample(fileData, columnMap, schemaRegistry);
    const cells = (matches) => this.columnCells(fileData, columnMap, schemaRegistry, matches);
    const numbers = cells((schema) => NUMERIC_TYPES.has(schema.type));
    const thousandSeparator = this.detectThousandSeparator(numbers);

    const formatContext = {
      confidence: this.calculateConfidence(sample),
      currencySymbol: this.detectCurrency(sample),
      dateFormat: this.detectDateFormat(cells((schema) => schema.type === 'date')),
      decimalSeparator: this.detectDecimalSeparator(numbers, thousandSeparator),
      distanceUnits: this.detectDistanceUnits(sample),
      fileId: fileId, // Per-file identifier
      thousandSeparator,
      unknownUnits: this.scanForUnknownUnits(sample, languageConfig),
      wageFrequencies: this.detectWageFrequencies(cells((schema) => schema.supportsFrequency))
    };

    return formatContext;
  }

  /**
   * Calculate confidence score
   * @param sample - Sample data
   * @returns Confidence score (0-1)
   */
  calculateConfidence(sample) {
    if (sample.length === 0) {
      return 0;
    }

    let confidence = 0.5; // Base confidence

    // Increase confidence with more samples
    confidence += Math.min(0.3, sample.length / 30);

    // Increase confidence if we detected clear patterns
    const hasDecimal = sample.some((item) => /[.,]\d{1,2}/.test(String(item.value)));
    if (hasDecimal) confidence += 0.1;

    const hasCurrency = sample.some((item) => /[€$£¥zł]/.test(String(item.value)));
    if (hasCurrency) confidence += 0.1;

    return Math.min(1, confidence);
  }

  /**
   * Detect currency symbol
   * @param sample - Sample data
   * @returns Currency symbol or null
   */
  detectCurrency(sample) {
    const symbols = new Set();

    for (const item of sample) {
      const str = String(item.value);
      const match = str.match(/[€$£¥zł]/);
      if (match) {
        symbols.add(match[0]);
      }
    }

    if (symbols.size === 1) {
      return [...symbols][0];
    }

    return null;
  }

  /**
   * Detect date format
   * @param sample - Sample data (should contain date values)
   * @returns Date format object with format, separator, and confidence
   */
  detectDateFormat(sample) {
    const dateValues = sample
      .map((item) => stripTrailingParenthetical(String(item.value)))
      .filter((v) => /^\d{1,2}[/\-.]\d{1,2}[/\-.]\d{4}$/.test(v));

    if (dateValues.length === 0) {
      return { confidence: 0.5, format: 'DD/MM', separator: '/' };
    }

    let ddmmCount = 0;
    let mmddCount = 0;
    let separator = '/';

    for (const value of dateValues) {
      const parts = value.split(/[/\-.]/);
      if (parts.length >= 3) {
        // Detect separator
        if (value.includes('.')) separator = '.';
        else if (value.includes('-')) separator = '-';
        else separator = '/';

        const first = parseInt(parts[0], 10);
        const second = parseInt(parts[1], 10);

        if (first > 12) {
          ddmmCount++; // Definitely DD/MM
        } else if (second > 12) {
          mmddCount++; // Definitely MM/DD
        }
      }
    }

    // Values with both parts up to 12 say nothing about the order, however many there are
    if (ddmmCount > mmddCount) {
      return { confidence: ddmmCount / dateValues.length, format: 'DD/MM', separator };
    }
    if (mmddCount > ddmmCount) {
      return { confidence: mmddCount / dateValues.length, format: 'MM/DD', separator };
    }
    return { confidence: 0.5, format: 'AMBIGUOUS', separator };
  }

  /**
   * Detect decimal separator
   * @param items - Numeric cells
   * @param thousandSeparator - Detected thousands separator, which the decimal one cannot equal
   * @returns Decimal separator ('.' or ',')
   */
  detectDecimalSeparator(items, thousandSeparator = null) {
    let dotCount = 0;
    let commaCount = 0;

    for (const item of items) {
      const separator = DECIMAL_NUMBER.exec(numberText(item.value))?.[1];
      if (separator === '.') dotCount++;
      if (separator === ',') commaCount++;
    }

    if (dotCount === commaCount) return thousandSeparator === '.' ? ',' : '.';
    return commaCount > dotCount ? ',' : '.';
  }

  /**
   * Detect distance units in sample
   * @param sample - Sample data
   * @returns Set of detected units
   */
  detectDistanceUnits(sample) {
    const units = new Set();

    for (const item of sample) {
      const str = String(item.value).toLowerCase();
      if (/\b(km|kilometer|kilometr|kilomètre)\b/i.test(str)) {
        units.add('km');
      }
      if (/\b(m\b|meter|metr|mètre)\b/i.test(str) && !/\b(km|mi|yd)\b/i.test(str)) {
        units.add('m');
      }
      if (/\b(mi|mile|mila|mille)\b/i.test(str)) {
        units.add('mi');
      }
      if (/\b(yd|yard|jard)\b/i.test(str)) {
        units.add('yd');
      }
    }

    return units;
  }

  /**
   * Detect thousand separator
   * @param items - Numeric cells
   * @returns Thousand separator or null
   */
  detectThousandSeparator(items) {
    let dotCount = 0;
    let commaCount = 0;
    let spaceCount = 0;

    for (const item of items) {
      const separator = GROUPED_NUMBER.exec(numberText(item.value))?.[1];
      if (separator === '.') dotCount++;
      else if (separator === ',') commaCount++;
      else if (separator) spaceCount++; // Any space, non-breaking included
    }

    if (spaceCount > dotCount && spaceCount > commaCount) {
      return ' ';
    }
    if (commaCount > dotCount) {
      return ',';
    }
    if (dotCount > 0) {
      return '.';
    }

    return null;
  }

  /**
   * Detect wage frequencies
   * @param items - Wage cells
   * @returns Set of detected frequencies
   */
  detectWageFrequencies(items) {
    const frequencies = new Set();

    for (const item of items) {
      const { frequency } = splitFrequency(item.value);
      if (frequency) frequencies.add(frequency);
    }

    return frequencies;
  }

  /**
   * Check if value is empty or zero
   * @param value - Value to check
   * @returns True if empty or zero
   */
  isEmptyOrZero(value) {
    if (!value || value === '-' || value === '' || value === 'N/A') return true;
    const num = parseFloat(
      String(value)
        .replace(',', '.')
        .replaceAll(/[^\d.-]/g, '')
    );
    return isNaN(num) || num === 0;
  }

  /**
   * Check if value is valid attribute (1-20)
   * @param value - Value to check
   * @returns True if valid attribute
   */
  isValidAttributeValue(value) {
    if (!value || value === '' || value === '-') return false;
    const num = parseInt(String(value), 10);
    return !isNaN(num) && num >= 1 && num <= 20;
  }

  /**
   * Check if value is valid currency
   * @param value - Value to check
   * @returns True if valid currency
   */
  isValidCurrencyValue(value) {
    if (!value || value === '' || value === '-') return false;
    const str = String(value);
    // Check for currency symbols or numeric content
    return /[€$£¥zł]/.test(str) || /[\d.,\s-]/.test(str);
  }

  /**
   * Check if value is valid float
   * @param value - Value to check
   * @returns True if valid float
   */
  isValidFloatValue(value) {
    if (!value || value === '' || value === '-') return false;
    const num = parseFloat(
      String(value)
        .replace(',', '.')
        .replaceAll(/[^\d.-]/g, '')
    );
    return !isNaN(num);
  }

  /**
   * Scan for unknown units
   * @param sample - Sample data
   * @param languageConfig - Language configuration
   * @returns Array of unknown unit objects
   */
  scanForUnknownUnits(sample, languageConfig) {
    const knownUnits = new Set();
    const multipliers = languageConfig.multipliers || {};

    // Add known multipliers
    for (const key of Object.keys(multipliers)) {
      knownUnits.add(key.toLowerCase());
    }

    // Add known distance units
    knownUnits.add('km');
    knownUnits.add('m');
    knownUnits.add('mi');
    knownUnits.add('yd');

    // Add known frequency units
    knownUnits.add('p/w');
    knownUnits.add('p/m');
    knownUnits.add('p/a');
    knownUnits.add('weekly');
    knownUnits.add('monthly');
    knownUnits.add('yearly');

    const unknownUnits = new Map();

    for (const item of sample) {
      const str = String(item.value);
      // Extract potential unit tokens (short, < 5 chars, alphanumeric)
      const tokens = str.match(/\b[a-z]{1,4}\b/gi);

      if (tokens) {
        for (const token of tokens) {
          const lowerToken = token.toLowerCase();
          if (!knownUnits.has(lowerToken) && !unknownUnits.has(lowerToken)) {
            unknownUnits.set(lowerToken, {
              count: 1,
              example: str,
              unit: lowerToken
            });
          } else if (unknownUnits.has(lowerToken)) {
            unknownUnits.get(lowerToken).count++;
          }
        }
      }
    }

    return [...unknownUnits.values()];
  }

  /**
   * Every cell of the columns whose schema matches
   * @param fileData - Array of data rows
   * @param columnMap - Map of column index to schema ID
   * @param schemaRegistry - Schema registry instance
   * @param matches - Predicate on the column schema
   * @returns Cells as sample items
   */
  columnCells(fileData, columnMap, schemaRegistry, matches) {
    const columns = Object.entries(columnMap)
      .filter(([, schemaId]) => {
        const schema = schemaRegistry.get(schemaId);
        return schema && matches(schema);
      })
      .map(([colIndex]) => colIndex);

    return fileData.flatMap((row) => columns.map((colIndex) => ({ value: row[colIndex] ?? '' })));
  }

  /**
   * Smart sampling: scan until N valid values
   * KEY PRINCIPLE: Skip empty values, zeros, and invalid values
   * @param fileData - Array of data rows
   * @param columnMap - Map of column index to schema ID
   * @param schemaRegistry - Schema registry instance
   * @returns Sample array with valid values
   */
  smartSample(fileData, columnMap, schemaRegistry) {
    const sample = [];
    const targetSampleSize = 10;

    for (const row of fileData) {
      if (sample.length >= targetSampleSize) break;

      // Look for values in float columns (xG, xA)
      for (const [colIndex, schemaId] of Object.entries(columnMap)) {
        const schema = schemaRegistry.get(schemaId);
        if (schema && schema.type === 'statistic') {
          const value = row[colIndex];
          // Skip empty values, zeros, and invalid values
          if (this.isValidFloatValue(value) && !this.isEmptyOrZero(value)) {
            sample.push({ column: schemaId, rowIndex: row.index || 0, value });
            if (sample.length >= targetSampleSize) break;
          }
        }
      }

      // Also sample from attribute columns (1-20 range)
      for (const [colIndex, schemaId] of Object.entries(columnMap)) {
        if (sample.length >= targetSampleSize) break;

        const schema = schemaRegistry.get(schemaId);
        if (schema && schema.type === 'attribute') {
          const value = row[colIndex];
          if (this.isValidAttributeValue(value)) {
            sample.push({ column: schemaId, rowIndex: row.index || 0, value });
            if (sample.length >= targetSampleSize) break;
          }
        }
      }

      // Also sample from currency columns
      for (const [colIndex, schemaId] of Object.entries(columnMap)) {
        if (sample.length >= targetSampleSize) break;

        const schema = schemaRegistry.get(schemaId);
        if (schema && (schema.type === 'currency' || schema.supportsFrequency)) {
          const value = row[colIndex];
          if (this.isValidCurrencyValue(value)) {
            sample.push({ column: schemaId, rowIndex: row.index || 0, value });
            if (sample.length >= targetSampleSize) break;
          }
        }
      }
    }

    return sample;
  }
}

// Export to global scope
window.FormatInspector = FormatInspector;
