/**
 * Routes a cell to the parser of its column type.
 */
import { parseAttribute } from './parsers/attributeParser';
import { parseCurrency } from './parsers/currencyParser';
import { parseDate } from './parsers/dateParser';
import { parseStatistic } from './parsers/statisticParser';
import { parseWage } from './parsers/wageParser';

import type {
  LanguageConfig,
  NormalizationConfig,
  ParsedCell,
  ParseFormat,
  RawValue
} from './parserTypes';

/** How the file and the user's settings read a cell. */
export interface ParseContext {
  formatContext?: ParseFormat;
  languageConfig?: LanguageConfig;
  normalizationConfig?: NormalizationConfig | null;
}

/** The parts of a column's schema that choose its parser; a schema of an unknown type passes on. */
export interface ColumnType {
  id?: string;
  supportsFrequency?: boolean | undefined;
  type?: string;
}

// Columns that share one set of value translations.
const SHARED_TRANSLATIONS: Readonly<Record<string, string>> = {
  basic_left_foot: 'foot_strength',
  basic_position: 'position',
  basic_right_foot: 'foot_strength',
  basic_sec_position: 'position'
};

/** The value in the app's vocabulary, where the export language translates it. */
function parseEnum(
  value: RawValue,
  schemaInfo: ColumnType,
  languageConfig: LanguageConfig
): RawValue {
  const { valueTranslations } = languageConfig;
  if (!value || !valueTranslations) return value;

  // Translations of the column itself first, then the ones it shares
  const id = schemaInfo.id ?? '';
  const translations = valueTranslations[id] ?? valueTranslations[SHARED_TRANSLATIONS[id] ?? ''];

  return translations?.[value] || value;
}

/** A whole number written with the file's thousands separator, or null. */
function parseInteger(value: RawValue, format: ParseFormat = {}): null | number {
  if (!value || value === '-') return null;

  let text = value.trim();
  if (format.thousandSeparator) text = text.replaceAll(format.thousandSeparator, '');

  // Non-breaking spaces count as white space
  const number = parseInt(text.replaceAll(/\s+/g, ''), 10);
  return isNaN(number) ? null : number;
}

/** The parsed value of a cell; a cell without a schema, or of a text column, passes through. */
function parse(
  value: RawValue,
  schemaInfo?: ColumnType | null,
  context: ParseContext = {}
): ParsedCell {
  const { formatContext: format = {}, languageConfig = {}, normalizationConfig = null } = context;
  if (!schemaInfo) return value;

  switch (schemaInfo.type) {
    case 'attribute': {
      return parseAttribute(value);
    }

    case 'currency': {
      // A column with a payment frequency holds wages
      return schemaInfo.supportsFrequency
        ? parseWage(value, format, normalizationConfig, languageConfig)
        : parseCurrency(value, format, languageConfig);
    }

    case 'date': {
      return parseDate(value, format);
    }

    case 'enum': {
      return parseEnum(value, schemaInfo, languageConfig);
    }

    case 'integer': {
      return parseInteger(value, format);
    }

    case 'statistic': {
      return parseStatistic(value, format);
    }

    default: {
      return value;
    }
  }
}

export const universalParser = { parse, parseEnum, parseInt: parseInteger };
