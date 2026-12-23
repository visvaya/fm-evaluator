/* eslint-disable @typescript-eslint/prefer-for-of, no-restricted-globals, sonarjs/cognitive-complexity, sonarjs/max-lines-per-function */

import { getFeetStars } from '@/utils/helpers';

import { readImportedCellText } from './importedCellText';
import { createColumnKind, mergeStatRows, type ColumnSchema } from './mergeStatRows';

interface FileMeta {
  columnMap?: Record<number, null | string>;
  headers?: readonly string[];
  html?: string;
  parsedData?: any[];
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

const MONEY_RANGE_FIELDS = ['basic_transfer_value', 'basic_wage'] as const;

// Each field is merged on its own, so the bounds of a money range could come from another export
// than the value. Take them only from the row that supplied the value, picked as the merge picks
// it: the first attribute row with a value, otherwise the first statistics row with one.
function keepRangeBoundsOfValue(
  merged: Record<string, unknown>,
  attrRows: readonly Record<string, unknown>[],
  statRows: readonly Record<string, unknown>[],
  cleanValue: MergeDataDependencies['cleanValue']
): void {
  for (const field of MONEY_RANGE_FIELDS) {
    const hasValue = (row: Record<string, unknown>) => hasMeaningfulValue(row, field, cleanValue);
    const supplier = attrRows.find(hasValue) ?? statRows.find(hasValue);
    const source = supplier && supplier[field] === merged[field] ? supplier : null;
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

      if (attrList.length > 0) {
        // Union of keys across ALL attribute rows for this UID, not just
        // the first row - a column that only shows up in a later attribute
        // file (e.g. Division/Based In coming from a different export than
        // the one with Name/Position) must not be silently dropped, since
        // LDC falls back to a neutral 1.000 multiplier when it's missing.
        const allAttrKeys = new Set<string>(attrList.flatMap((row) => Object.keys(row)));
        for (const key of allAttrKeys) {
          // Statistics rows own the statistic columns they carry.
          if (key === 'UID' || (statKeys.has(key) && kindOf(key) !== 'copy')) {
            continue;
          }
          // Prefer the first row with a genuinely non-empty value for this
          // key - a row that merely has the key present but blank (e.g.
          // Division: '') must not shadow a real value in a later row.
          const rowWithMeaningfulValue = attrList.find((row) =>
            hasMeaningfulValue(row, key, cleanValue)
          );
          const rowWithKey = rowWithMeaningfulValue ?? attrList.find((row) => key in row);
          if (rowWithKey) {
            merged[key] = rowWithKey[key];
          }
        }
      }

      if (statList.length > 0) {
        const { statMinutes, values } = mergeStatRows(statList, cleanValue, kindOf);
        for (const [key, value] of Object.entries(values)) {
          // Attribute rows keep priority for the copied columns.
          if (kindOf(key) !== 'copy' || !(key in merged)) {
            merged[key] = value;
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

  // The stack is newest first; read it oldest first so the newest upload wins.
  for (const fileMeta of fileStack.toReversed()) {
    if (fileMeta.parsedData && fileMeta.parsedData.length > 0) {
      for (const row of fileMeta.parsedData) {
        if (!row.UID) {
          continue;
        }
        if (fileMeta.type === 'attr' || fileMeta.type === 'both' || fileMeta.type === 'complete') {
          attrMap.set(row.UID, row);
        }
        if (fileMeta.type === 'stats' || fileMeta.type === 'both' || fileMeta.type === 'complete') {
          statMap.set(row.UID, row);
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

      if (!parsedRow.UID) {
        continue;
      }
      if (fileMeta.type === 'attr' || fileMeta.type === 'both' || fileMeta.type === 'complete') {
        attrMap.set(parsedRow.UID, parsedRow);
      }
      if (fileMeta.type === 'stats' || fileMeta.type === 'both' || fileMeta.type === 'complete') {
        statMap.set(parsedRow.UID, parsedRow);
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

  const allUIDs = new Set([...attrMap.keys(), ...statMap.keys()]);
  const mergedData = [];
  for (const uid of allUIDs) {
    const attr = attrMap.get(uid) || {};
    const stat = statMap.get(uid) || {};
    const merged = { ...stat, ...attr, UID: uid };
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
