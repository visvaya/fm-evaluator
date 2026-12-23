/* eslint-disable @typescript-eslint/prefer-for-of, no-restricted-globals, sonarjs/cognitive-complexity, sonarjs/max-lines-per-function */

import { getFeetStars } from '@/utils/helpers';

import { readImportedCellText } from './importedCellText';
import {
  createColumnKind,
  isStatisticKind,
  mergeStatRows,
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

// The production cleanValue (src/data/cleanValue.ts) returns the original
// string for text it cannot parse (e.g. "Premier League"), not null - so
// `value !== null && !Number.isNaN(value)` is true for arbitrary strings too
// (Number.isNaN only ever returns true for the literal NaN value). Every
// numeric check below must go through this instead.
function toFiniteNumber(value: unknown): null | number {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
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

const MONEY_RANGE_FIELDS = ['basic_transfer_value', 'basic_wage'] as const;

const moneyNumber = (value: unknown): null | number =>
  typeof value === 'string' && value.trim() !== ''
    ? toFiniteNumber(Number(value))
    : toFiniteNumber(value);

// Each field is merged on its own, so the bounds of a money range could come from another export
// than the value. Take them only from the row that supplied the value, picked as the merge picks
// it: the newest attribute row with a value, otherwise the only statistics row with one. A value
// averaged over several statistics rows has no single source and loses its bounds. Values are
// compared as numbers, because merge mode writes a statistics-only value as text.
function keepRangeBoundsOfValue(
  merged: Record<string, unknown>,
  attrRows: readonly Record<string, unknown>[],
  statRows: readonly Record<string, unknown>[],
  cleanValue: MergeDataDependencies['cleanValue']
): void {
  for (const field of MONEY_RANGE_FIELDS) {
    const hasValue = (row: Record<string, unknown>) => hasMeaningfulValue(row, field, cleanValue);
    const statSources = statRows.filter(hasValue);
    const supplier =
      attrRows.findLast(hasValue) ?? (statSources.length === 1 ? statSources[0] : null);
    const value = moneyNumber(merged[field]);
    const source =
      supplier && value !== null && moneyNumber(supplier[field]) === value ? supplier : null;
    for (const bound of ['low', 'high'] as const) {
      const key = `${field}_${bound}`;
      const sourceBound = source?.[key];
      if (typeof sourceBound === 'number') {
        merged[key] = sourceBound;
      } else {
        Reflect.deleteProperty(merged, key);
      }
    }
  }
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
function staleCompanions(row: unknown): string[] {
  const keys = typeof row === 'object' && row !== null ? Object.keys(row) : [];
  return keys
    .flatMap((key) => [`${key}_low`, `${key}_high`, `${key}_display`])
    .filter((key) => !keys.includes(key));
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
  const stale = new Set(staleCompanions(filled));
  return {
    ...Object.fromEntries(Object.entries(target).filter(([key]) => !stale.has(key))),
    ...filled
  };
}

// Attribute rows are oldest first. Each column comes from the newest row with a filled cell, so a
// blank or placeholder cell in a newer file does not hide a real value; its shown text comes along.
function newestColumns(
  rows: readonly MergeRow[],
  isSkipped: (key: string) => boolean,
  cleanValue: MergeDataDependencies['cleanValue']
): Record<string, unknown> {
  const keys = [...new Set(rows.flatMap((row) => Object.keys(row)))].filter(
    (key) => key !== 'UID' && !key.endsWith('_display') && !isSkipped(key)
  );
  const entries = keys.flatMap((key) => {
    const supplier =
      rows.findLast((row) => hasMeaningfulValue(row, key, cleanValue)) ??
      rows.findLast((row) => key in row);
    const display = supplier?.[`${key}_display`];
    const value = [key, supplier?.[key]] as const;
    return display === undefined ? [value] : [value, [`${key}_display`, display] as const];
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
      Object.assign(merged, newestColumns(attrList, isStatisticsOwned, cleanValue));

      if (statList.length > 0) {
        const { displays, statMinutes, values } = mergeStatRows(statList, cleanValue, kindOf);
        for (const [key, value] of Object.entries(values)) {
          // Attribute rows keep priority for the columns statistics rows do not own.
          if (isStatisticKind(kindOf(key)) || !(key in merged)) {
            merged[key] = value;
            if (key in displays) {
              merged[`${key}_display`] = displays[key];
            }
          }
        }
        if (Object.keys(statMinutes).length > 0) {
          merged.statMinutes = statMinutes;
        }
      }

      if (merged['Transfer Value'] || merged['Wartość'] || merged.basic_transfer_value) {
        merged.basic_transfer_value_display =
          merged['Transfer Value'] || merged['Wartość'] || merged.basic_transfer_value_display;
      }
      if (merged.Wage || merged['Płaca'] || merged.basic_wage) {
        merged.basic_wage_display = merged.Wage || merged['Płaca'] || merged.basic_wage_display;
      }
      const attrRows = attrList as Record<string, unknown>[];
      const statRows = statList as Record<string, unknown>[];
      keepRangeBoundsOfValue(merged as Record<string, unknown>, attrRows, statRows, cleanValue);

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
    }
    if (fileMeta.type === 'stats' || fileMeta.type === 'both' || fileMeta.type === 'complete') {
      statMap.set(row.UID, row);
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
    const attr = attrMap.get(uid) || {};
    // A newer data file replaces what an older basic-only file said.
    const stat = { ...basicMap.get(uid), ...statMap.get(uid) };
    const merged = { ...stat, ...attr, UID: uid };
    for (const key of staleCompanions(attr)) {
      Reflect.deleteProperty(merged, key);
    }
    keepRangeBoundsOfValue(
      merged as Record<string, unknown>,
      [attr as Record<string, unknown>],
      [stat as Record<string, unknown>],
      cleanValue
    );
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
