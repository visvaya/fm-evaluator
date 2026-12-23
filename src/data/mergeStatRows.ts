/** Combine mode: how each column of one player's statistics rows becomes one value. */

/**
 * Totals add up and rates are averaged by minutes; statistics rows own both. Money is averaged too,
 * but attribute rows keep priority. Everything else is copied from the newest file that has it.
 */
export type ColumnKind = 'average' | 'copy' | 'rate' | 'sum';

export const isStatisticKind = (kind: ColumnKind): boolean => kind === 'rate' || kind === 'sum';

export interface ColumnSchema {
  get: (schemaId: string) => null | undefined | { type: string };
  getAllIds: () => string[];
  getLegacyHeaderName: (schemaId: string) => null | string;
}

export interface ColumnSource {
  columnMap?: Record<number, null | string>;
  headers?: readonly string[];
}

type Row = Record<string, unknown>;
type CleanValue = (value: unknown) => unknown;

const RATE_SCHEMA_ID = /_per_90$|^statistic_average_rating$/;

// Rates that FM files and older rows carry under a name the schema does not know.
const PER90_FROM_SUM: Record<string, string> = {
  'CCC/90': 'CCC',
  'Dist/90': 'Distance',
  'Gls/90': 'Gls',
  'OP-KP/90': 'OP-KP',
  'Pres A/90': 'Pres A',
  'Pr Passes/90': 'Pr Passes',
  'Shots/90': 'Shots',
  'xA/90': 'xA',
  'xG/90': 'xG'
};

const PCT_FROM_PARTS: readonly (readonly [string, string, string])[] = [
  ['Pas %', 'Ps C', 'Pas A'],
  ['Hdr %', 'Hdrs', 'Hdrs A'],
  ['Tck R', 'Tck C', 'Tck A'],
  // OP-KP % = OP-KP / Pas A (see deriveStats.ts), not OP-Crs A.
  ['OP-KP %', 'OP-KP', 'Pas A'],
  ['OP-Crs C %', 'OP-Crs C', 'OP-Crs A'],
  ['Pres C %', 'Pres C', 'Pres A']
];

// Left out of the merged row: deriveStats computes them from the merged totals.
const DERIVED_LATER = new Set([
  'CCC %',
  'Conv %',
  'Net Fouls/90',
  'NP-Gls-NP-xG/90',
  'NP-xG/90',
  'Poss+/-/90',
  'Shts Out/90'
]);

const toFiniteNumber = (value: unknown): null | number =>
  typeof value === 'number' && Number.isFinite(value) ? value : null;

/**
 * Rows carry each column under its schema id, its English name and its header in the file, so all
 * three resolve to the kind the schema gives the column.
 */
export function createColumnKind(
  schema: ColumnSchema,
  sources: readonly ColumnSource[]
): (key: string) => ColumnKind {
  const kindOfId = (schemaId: string): ColumnKind => {
    const type = schema.get(schemaId)?.type;
    if (type === 'currency') return 'average';
    if (type !== 'statistic') return 'copy';
    return RATE_SCHEMA_ID.test(schemaId) ? 'rate' : 'sum';
  };
  const fileHeaders = sources.flatMap(({ columnMap = {}, headers = [] }) =>
    Object.entries(columnMap).flatMap(([index, schemaId]) => {
      const header = headers[Number(index)];
      return header && schemaId ? [[header, kindOfId(schemaId)] as const] : [];
    })
  );
  const schemaNames = schema.getAllIds().flatMap((schemaId) => {
    const kind = kindOfId(schemaId);
    const legacyName = schema.getLegacyHeaderName(schemaId);
    const names = legacyName ? [schemaId, legacyName] : [schemaId];
    return names.map((name) => [name, kind] as const);
  });
  const computed = [...Object.keys(PER90_FROM_SUM), ...PCT_FROM_PARTS.map(([key]) => key)];
  const kinds = new Map<string, ColumnKind>([
    ...computed.map((key) => [key, 'rate'] as const),
    ...fileHeaders,
    ...schemaNames
  ]);

  return (key) => kinds.get(key) ?? (/(?:\/90| %)$/.test(key) ? 'rate' : 'copy');
}

export interface MergedStats {
  values: Row;
  /** The text shown for a copied value, from the same row as the value. */
  displays: Row;
  /** Minutes behind each total that not every minute of the player contributed to. */
  statMinutes: Record<string, number>;
}

export function mergeStatRows(
  rows: readonly Row[],
  cleanValue: CleanValue,
  kindOf: (key: string) => ColumnKind
): MergedStats {
  const read = (row: Row, key: string) => toFiniteNumber(cleanValue(row[key]));
  const minutesOf = (counted: readonly Row[]) =>
    counted.reduce((total, row) => total + (read(row, 'Mins') ?? 0), 0);
  const sumOf = (counted: readonly Row[], key: string) =>
    counted.reduce((total, row) => total + (read(row, key) ?? 0), 0);
  // The parser writes the key for a '-' cell and leaves it out for an absent column, so a '-'
  // counts as zero over the minutes of its file.
  const rowsWith = (key: string) => rows.filter((row) => key in row);
  const hasNumber = (counted: readonly Row[], key: string) =>
    counted.some((row) => read(row, key) !== null);
  // Rows are oldest first.
  const newestRow = (key: string) => {
    const carrying = rows.filter((row) => key in row);
    return carrying.findLast((row) => cleanValue(row[key]) !== null) ?? carrying.at(-1);
  };
  const newestValue = (key: string) => newestRow(key)?.[key];
  // A rate counts only the minutes of the rows that carry it.
  const average = (key: string) => {
    const counted = rows.filter((row) => read(row, key) !== null);
    const minutes = minutesOf(counted);
    if (counted.length === 0) return newestValue(key);
    if (minutes <= 0) return counted.at(-1)?.[key];
    const weighted = counted.reduce(
      (total, row) => total + (read(row, key) ?? 0) * (read(row, 'Mins') ?? 0),
      0
    );
    return (weighted / minutes).toFixed(2);
  };

  const totalMinutes = minutesOf(rows);
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))].filter(
    (key) => key !== 'UID' && !key.endsWith('_display') && !DERIVED_LATER.has(key)
  );
  const pctKeys = new Set(PCT_FROM_PARTS.map(([key]) => key));
  const isGeneric = (key: string) => !(key in PER90_FROM_SUM) && !pctKeys.has(key);

  const totals = keys
    .filter((key) => isGeneric(key) && kindOf(key) === 'sum')
    .map((key) => {
      const counted = rowsWith(key);
      return {
        key,
        minutes: minutesOf(counted),
        value: hasNumber(counted, key) ? sumOf(counted, key) : newestValue(key)
      };
    });
  const others = keys
    .filter((key) => isGeneric(key) && kindOf(key) !== 'sum')
    .map((key) => [key, kindOf(key) === 'copy' ? newestValue(key) : average(key)] as const);

  const per90 = keys.flatMap((key) => {
    const rawKey = PER90_FROM_SUM[key];
    if (!rawKey) return [];
    const counted = rowsWith(rawKey);
    const minutes = minutesOf(counted);
    return minutes > 0
      ? [[key, ((sumOf(counted, rawKey) / minutes) * 90).toFixed(2)] as const]
      : [];
  });
  const percentages = PCT_FROM_PARTS.flatMap(([key, numeratorKey, denominatorKey]) => {
    if (!keys.includes(key)) return [];
    const counted = rowsWith(numeratorKey).filter((row) => read(row, denominatorKey) !== null);
    const denominator = sumOf(counted, denominatorKey);
    return denominator > 0
      ? [[key, ((sumOf(counted, numeratorKey) / denominator) * 100).toFixed(1)] as const]
      : [];
  });

  const displays = keys
    .filter((key) => kindOf(key) === 'copy')
    .flatMap((key) => {
      const display = newestRow(key)?.[`${key}_display`];
      return display === undefined ? [] : [[key, display] as const];
    });

  return {
    displays: Object.fromEntries(displays),
    statMinutes: Object.fromEntries(
      totals
        .filter(({ minutes }) => minutes > 0 && minutes < totalMinutes)
        .map(({ key, minutes }) => [key, minutes])
    ),
    values: Object.fromEntries([
      ...totals.map(({ key, value }) => [key, value] as const),
      ...others,
      ...per90,
      ...percentages
    ])
  };
}
