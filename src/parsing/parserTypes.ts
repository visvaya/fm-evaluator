/**
 * Types shared by the parser worker, its bridge and the main-thread wrapper.
 */
export interface BatchParseRequest {
  formatContext: ParseFormat;
  languageConfig?: LanguageConfig;
  normalizationConfig?: NormalizationConfig | null;
  schemaInfo: SchemaInfo;
  values: string[];
}

export interface BatchParseResult {
  duration: number;
  results: ParseResult[];
}

export interface FormatContext {
  confidence: number;
  currencySymbol: null | string;
  dateFormat: { confidence: number; format: string; separator: string };
  decimalSeparator: string;
  fileId: string;
  thousandSeparator: null | string;
  wageFrequencies: Set<string>;
}

export interface LanguageConfig {
  multipliers?: Record<string, number> | undefined;
  valueTranslations?: Record<string, Record<string, string>> | undefined;
}

/** How wages are normalised; plain data, so it crosses postMessage as it is. */
export interface NormalizationConfig {
  targetWageFrequency?: WageFrequency;
}

export type WageFrequency = 'monthly' | 'weekly' | 'yearly';

/** A cell as it reaches a value parser. */
export type RawValue = null | string | undefined;

/** A cell as a value parser leaves it. */
export type ParsedCell = number | RawValue;

/** The parts of a file's format that the value parsers read. */
export interface ParseFormat {
  dateFormat?: { confidence?: number; format?: string; separator?: string };
  decimalSeparator?: null | string;
  thousandSeparator?: null | string;
}

export interface ParseResult {
  error?: string;
  value: ParsedCell;
}

export interface SchemaInfo {
  id: string;
  supportsFrequency?: boolean | undefined;
  type:
    | 'attribute'
    | 'currency'
    | 'date'
    | 'enum'
    | 'integer'
    | 'statistic'
    | 'string'
    | 'string_pass_through';
}
