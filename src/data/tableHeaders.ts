import { IMPORT_LIMITS } from '@/config/importLimits';

import { t } from '../lib/i18nBridge';

import { createImportTableLimitError } from './importErrors';

/** The table's header cells, refusing a table above the column limit before any header is read. */
export function readHeaderCells(table: Element): HTMLTableCellElement[] {
  const headerCells = [...table.querySelectorAll('th')];
  if (headerCells.length > IMPORT_LIMITS.importColumnCount) {
    throw createImportTableLimitError(
      t('import_too_many_columns', 'ui', {
        columns: headerCells.length,
        limit: IMPORT_LIMITS.importColumnCount
      })
    );
  }
  return headerCells;
}
