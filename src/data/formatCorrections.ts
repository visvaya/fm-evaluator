// What "apply to all files" carries from one file of a batch to the others: only what the user
// changed in the format dialog. Everything else is detected in each file on its own.

import type { FormatContext, WageFrequency } from '../parsing/parserTypes';

export interface FormatSettings {
  dateFormat?: { format?: string };
  decimalSeparator?: string;
  targetWageFrequency?: WageFrequency;
  thousandSeparator?: null | string;
}

/** The detected formats of a file, with the settings the user corrected. */
export type ParsedFormatContext = FormatSettings & Omit<FormatContext, 'dateFormat'>;

const DIALOG_DATE_FORMATS = new Set(['DD/MM', 'MM/DD', 'YYYY/MM/DD']);

// The date option the dialog preselects, which is its first one for a format it does not list.
function shownDateFormat(format: string | undefined): string {
  return format !== undefined && DIALOG_DATE_FORMATS.has(format) ? format : 'DD/MM';
}

/** The choices that differ from what the dialog showed for the file it asked about. */
export function formatCorrections(
  detected: FormatSettings,
  chosen: FormatSettings
): FormatSettings {
  const { dateFormat, decimalSeparator, targetWageFrequency, thousandSeparator } = chosen;
  return {
    ...(dateFormat && dateFormat.format !== shownDateFormat(detected.dateFormat?.format)
      ? { dateFormat }
      : {}),
    ...(decimalSeparator !== undefined && decimalSeparator !== detected.decimalSeparator
      ? { decimalSeparator }
      : {}),
    ...(thousandSeparator !== undefined &&
    thousandSeparator !== (detected.thousandSeparator ?? null)
      ? { thousandSeparator }
      : {}),
    ...(targetWageFrequency === undefined ? {} : { targetWageFrequency })
  };
}

/** A file's detected formats with the user's corrections; one character cannot be both separators. */
export function applyFormatCorrections<T extends FormatSettings>(
  detected: T,
  corrections: FormatSettings
): FormatSettings & T {
  const merged = { ...detected, ...corrections };
  if (merged.thousandSeparator !== merged.decimalSeparator) return merged;
  return corrections.decimalSeparator === undefined
    ? { ...merged, decimalSeparator: merged.thousandSeparator === '.' ? ',' : '.' }
    : { ...merged, thousandSeparator: null };
}
