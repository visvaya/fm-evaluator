// What the import shows in its two dialogs, and how it reads their answers and the choices stored
// after them. Both are outside data: the schemas read them before anything else does.
import * as z from 'zod';

import type { AmbiguousHeader } from '../mapping/smartHeaderMapper';
import type { ParsedFormatContext } from './formatCorrections';

/** A column the header dialog asks about, with what the mapper knows of it. */
export type HeaderMappingRow = Partial<AmbiguousHeader> & {
  header: string;
  index: number;
  isAmbiguous: boolean;
  isAutoMapped: boolean;
};

// The dialogs are legacy classes; these are the arguments their `show` takes, in order.
type HeaderMappingArguments = [
  rows: HeaderMappingRow[],
  schemaRegistry: unknown,
  headers: string[],
  languageConfig: unknown,
  columnMap?: Readonly<Record<number, string>>,
  fileName?: string
];

type FormatArguments = [
  formatContext: ParsedFormatContext,
  sampleRows: readonly object[],
  fileQueueLength: number,
  fileName: string,
  optional: boolean
];

interface HeaderMappingModal {
  show: (...args: HeaderMappingArguments) => Promise<unknown>;
}

interface FormatModal {
  show: (...args: FormatArguments) => Promise<unknown>;
}

export type HeaderMappingDialog = new () => HeaderMappingModal;
export type FormatDialog = new () => FormatModal;

/** Column index to schema ID, or null to drop the column. A cancelled dialog answers null. */
export const headerAnswerSchema = z.record(z.string(), z.string().nullable()).nullable();

export const formatSettingsSchema = z.looseObject({
  dateFormat: z.looseObject({ format: z.string().exactOptional() }).exactOptional(),
  decimalSeparator: z.string().exactOptional(),
  targetWageFrequency: z.enum(['monthly', 'weekly', 'yearly']).exactOptional(),
  thousandSeparator: z.string().nullable().exactOptional()
});

/** "Skip" answers null. */
export const formatAnswerSchema = z
  .looseObject({
    ...formatSettingsSchema.shape,
    applyToAll: z.boolean().exactOptional(),
    cancelAll: z.boolean().exactOptional(),
    cancelled: z.boolean().exactOptional()
  })
  .nullable();

/** The entry saved for the columns of one export. */
export const savedFormatSchema = z.looseObject({
  formatCorrections: formatSettingsSchema.exactOptional()
});
