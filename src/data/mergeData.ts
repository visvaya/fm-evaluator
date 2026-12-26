/* eslint-disable @typescript-eslint/prefer-for-of, no-restricted-globals, sonarjs/cognitive-complexity, sonarjs/max-lines-per-function */

import { getFeetStars } from '@/utils/helpers';

import { readImportedCellText } from './importedCellText';
import {
  createColumnKind,
  isStatisticKind,
  mergeStatRows,
  type ColumnKind,
  type ColumnSchema
} from './mergeStatRows';

interface MergeRow {
  [key: string]: unknown;
  UID?: unknown;
}

interface FileMeta {
  columnMap?: Record<number, null | string>;
  headers?: readonly string[];
  html?: string;
  parsedData?: MergeRow[];
  type?: string;
}

interface MergeDataDependencies {
  attributes: any[];
  cleanValue: (value: any) => any;
  defaultPossession?: number;
  fileStack: FileMeta[];
  parseFeet: (player: any) => { left: number; right: number };
  parsePositions: (position: string) => any;
  schemaRegistry: ColumnSchema;
  stats: any[];
}

// A row "has" a key meaningfully only if cleanValue doesn't consider it a
// missing-data placeholder - cleanValue.ts's MISSING_SYMBOLS set treats '-',
// 'N/A', 'Unknown', 'Nieznana' etc. as absent, not just '' - so a plain
// trim()-based emptiness check would still let those placeholders shadow a
// real value arriving in a later file.
function hasMeaningfulValue(row: any, key: string, cleanValue: (value: any) => any): boolean {
  if (!(key in row)) {
    return false;
  }
  return cleanValue(row[key]) !== null;
}

/** A file without one attribute or statistic column, such as a list of names and clubs. */
function hasOnlyBasicColumns({ columnMap }: FileMeta, schema: ColumnSchema): boolean {
  const ids = Object.values(columnMap ?? {}).filter((schemaId) => schemaId !== null);
  return (
    ids.length > 0 &&
    ids.every((schemaId) => !['attribute', 'statistic'].includes(schema.get(schemaId)?.type ?? ''))
  );
}

// Range bounds and shown text belong to one value: a row that replaces the value without bringing
// its own must not keep them.
const companionsOf = (key: string): string[] => [`${key}_low`, `${key}_high`, `${key}_display`];

// Lays rows over each other, the lowest in the list first.
function layOver(rows: readonly (object | undefined)[]): Record<string, unknown> {
  let result: Record<string, unknown> = {};
  for (const row of rows) {
    const keys = Object.keys(row ?? {});
    const stale = new Set(keys.flatMap(companionsOf).filter((key) => !keys.includes(key)));
    result = {
      ...Object.fromEntries(Object.entries(result).filter(([key]) => !stale.has(key))),
      ...row
    };
  }
  return result;
}

// Lays the filled cells of a basic-only row over a data row.
function overlayRow(
  target: Record<string, unknown>,
  row: Record<string, unknown>,
  cleanValue: MergeDataDependencies['cleanValue']
): Record<string, unknown> {
  const filled = Object.fromEntries(
    Object.entries(row).filter(([key]) => hasMeaningfulValue(row, key, cleanValue))
  );
  return layOver([target, filled]);
}

// Collections hold the rows of the files, so the place of a row in the list gives its age.
function oldestFirst(fileStack: readonly FileMeta[]): (rows: readonly MergeRow[]) => MergeRow[] {
  const ages = new Map(
    fileStack
      .toReversed()
      .flatMap((fileMeta) => fileMeta.parsedData ?? [])
      .map((row, age) => [row, age] as const)
  );
  return (rows) => [...new Set(rows)].toSorted((a, b) => (ages.get(a) ?? -1) - (ages.get(b) ?? -1));
}

// Rows are oldest first. A copied column comes from the newest row with a filled cell, so a blank
// or placeholder cell in a newer file does not hide a real value. A statistic comes from the newest
// row with the column, so that it stays next to the minutes of the same file.
function newestColumns(
  rows: readonly MergeRow[],
  isSkipped: (key: string) => boolean,
  kindOf: (key: string) => ColumnKind,
  cleanValue: MergeDataDependencies['cleanValue']
): Record<string, unknown> {
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))];
  const companions = new Set(keys.flatMap(companionsOf));
  const entries = keys
    .filter((key) => key !== 'UID' && !companions.has(key) && !isSkipped(key))
    .flatMap((key) => {
      const filled = isStatisticKind(kindOf(key))
        ? undefined
        : rows.findLast((row) => hasMeaningfulValue(row, key, cleanValue));
      const supplier = filled ?? rows.findLast((row) => key in row);
      const own = companionsOf(key).filter((name) => supplier && name in supplier);
      return [key, ...own].map((name) => [name, supplier?.[name]] as const);
    });
  return Object.fromEntries(entries);
}

export function mergeProcessorData(
  {
    attributes,
    cleanValue,
    fileStack,
    parseFeet,
    parsePositions,
    schemaRegistry,
    stats
  }: MergeDataDependencies,
  mergeMode = false
): any[] {
  if (mergeMode) {
    const byAge = oldestFirst(fileStack);
    const attrGroups = new Map<string, any[]>();
    const statGroups = new Map<string, any[]>();

    for (let i = 0; i < attributes.length; i += 1) {
      const attr = attributes[i];
      if (attr.UID) {
        if (!attrGroups.has(attr.UID)) {
          attrGroups.set(attr.UID, []);
        }
        attrGroups.get(attr.UID).push(attr);
      }
    }

    for (let i = 0; i < stats.length; i += 1) {
      const stat = stats[i];
      if (stat.UID) {
        if (!statGroups.has(stat.UID)) {
          statGroups.set(stat.UID, []);
        }
        statGroups.get(stat.UID).push(stat);
      }
    }

    const allUIDs = new Set([...attrGroups.keys(), ...statGroups.keys()]);
    const mergedData = [];
    const kindOf = createColumnKind(schemaRegistry, fileStack);

    for (const uid of allUIDs) {
      const attrList = attrGroups.get(uid) || [];
      const statList = statGroups.get(uid) || [];
      const merged = { UID: uid } as any;
      const statKeys = new Set<string>(statList.flatMap((row) => Object.keys(row)));

      const isStatisticsOwned = (key: string) => statKeys.has(key) && isStatisticKind(kindOf(key));
      const rows = byAge([...statList, ...attrList]);
      Object.assign(merged, newestColumns(rows, isStatisticsOwned, kindOf, cleanValue));

      if (statList.length > 0) {
        const { statMinutes, values } = mergeStatRows(byAge(statList), cleanValue, kindOf);
        Object.assign(merged, values);
        if (Object.keys(statMinutes).length > 0) {
          merged.statMinutes = statMinutes;
        }
      }

      // A range keeps the text of its file; a single amount shows the value itself.
      if (merged['Transfer Value'] || merged['Wartość'] || merged.basic_transfer_value) {
        merged.basic_transfer_value_display ??= merged['Transfer Value'] || merged['Wartość'];
      }
      if (merged.Wage || merged['Płaca'] || merged.basic_wage) {
        merged.basic_wage_display ??= merged.Wage || merged['Płaca'];
      }

      merged.positionArray = parsePositions(merged.Position || '');
      merged.pos2Array = parsePositions(merged['Sec. Position'] || '');
      const { left, right } = parseFeet(merged);
      merged.leftFootStars = getFeetStars(left);
      merged.rightFootStars = getFeetStars(right);
      merged.leftFootValue = left;
      merged.rightFootValue = right;
      mergedData.push(merged);
    }

    return mergedData;
  }

  const attrMap = new Map();
  const statMap = new Map();
  // Players whose attribute row stands higher in the list than their statistics row.
  const attrOnTop = new Set<unknown>();
  // Rows of basic-only files for players no data file has (so far).
  const basicMap = new Map<unknown, Record<string, unknown>>();

  const addRow = (fileMeta: FileMeta, row: MergeRow, basicOnly: boolean) => {
    if (basicOnly) {
      const dataMaps: Map<unknown, MergeRow>[] = [attrMap, statMap].filter((map) =>
        map.has(row.UID)
      );
      for (const map of dataMaps.length > 0 ? dataMaps : [basicMap]) {
        map.set(row.UID, overlayRow(map.get(row.UID) ?? {}, row, cleanValue));
      }
      return;
    }
    if (fileMeta.type === 'attr' || fileMeta.type === 'both' || fileMeta.type === 'complete') {
      attrMap.set(row.UID, row);
      attrOnTop.add(row.UID);
    }
    if (fileMeta.type === 'stats' || fileMeta.type === 'both' || fileMeta.type === 'complete') {
      statMap.set(row.UID, row);
      attrOnTop.delete(row.UID);
    }
  };

  // The stack is newest first; read it oldest first so the newest upload wins.
  for (const fileMeta of fileStack.toReversed()) {
    const basicOnly = hasOnlyBasicColumns(fileMeta, schemaRegistry);
    if (fileMeta.parsedData && fileMeta.parsedData.length > 0) {
      for (const row of fileMeta.parsedData) {
        if (row.UID) {
          addRow(fileMeta, row, basicOnly);
        }
      }
      continue;
    }

    const fileHtml = fileMeta.html;
    if (!fileHtml) {
      continue;
    }

    const parser = new DOMParser();
    const doc = parser.parseFromString(fileHtml, 'text/html');
    const table = doc.querySelector('table');
    if (!table) {
      continue;
    }

    const headers = [...table.querySelectorAll('th')].map((th) => th.textContent?.trim() ?? '');
    const rows = [...table.querySelectorAll('tr')].slice(1);

    for (const row of rows) {
      const cells = row.querySelectorAll('td');
      const parsedRow = {} as Record<string, string>;
      for (const [index, header] of headers.entries()) {
        if (cells[index]) {
          parsedRow[header] = readImportedCellText(cells[index]).text;
        }
      }

      if (parsedRow.UID) {
        addRow(fileMeta, parsedRow, basicOnly);
      }
    }
  }

  if (fileStack.length === 0) {
    for (let i = 0; i < attributes.length; i += 1) {
      if (attributes[i].UID) {
        attrMap.set(attributes[i].UID, attributes[i]);
        attrOnTop.add(attributes[i].UID);
      }
    }
    for (let i = 0; i < stats.length; i += 1) {
      if (stats[i].UID) {
        statMap.set(stats[i].UID, stats[i]);
      }
    }
  }

  const allUIDs = new Set([...attrMap.keys(), ...statMap.keys(), ...basicMap.keys()]);
  const mergedData = [];
  for (const uid of allUIDs) {
    const attr = attrMap.get(uid);
    const stat = statMap.get(uid);
    const dataRows = attrOnTop.has(uid) ? [stat, attr] : [attr, stat];
    // A data file replaces what a basic-only file below it said.
    const merged = { ...layOver([basicMap.get(uid), ...dataRows]), UID: uid } as any;
    merged.positionArray = parsePositions(merged.Position || '');
    merged.pos2Array = parsePositions(merged['Sec. Position'] || '');
    const { left, right } = parseFeet(merged);
    merged.leftFootStars = getFeetStars(left);
    merged.rightFootStars = getFeetStars(right);
    merged.leftFootValue = left;
    merged.rightFootValue = right;
    mergedData.push(merged);
  }

  return mergedData;
}
