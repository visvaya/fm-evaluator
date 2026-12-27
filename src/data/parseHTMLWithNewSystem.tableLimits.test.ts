// @vitest-environment jsdom
import { beforeAll, describe, expect, it, vi } from 'vitest';

import { IMPORT_LIMITS } from '@/config/importLimits';
import { loadCatalogs } from '@/test/loadCatalogs';

import {
  parseHTMLWithNewSystemData,
  type ParseHTMLWithNewSystemDeps
} from './parseHTMLWithNewSystem';

const HEADERS_READ = 'headers were read';

/** Stops at the first step after the header cells are read, so an accepted table is cheap to test. */
function parseTable(headerCount: number, rowCount: number): Promise<unknown> {
  const deps: ParseHTMLWithNewSystemDeps = {
    detectedLanguage: 'en',
    fileId: 'table.html_1',
    formatInspector: { analyze: vi.fn() },
    html: `<table><tr>${'<th>Name</th>'.repeat(headerCount)}</tr>${'<tr></tr>'.repeat(rowCount)}</table>`,
    languageConfigLoader: { loadLanguageConfig: vi.fn().mockResolvedValue({}) },
    schemaRegistry: {
      get: () => null,
      getAllIds: () => [],
      getByCategory: () => [],
      getLegacyHeaderName: () => null,
      has: () => false
    },
    sessionState: { bulkFormatSettings: null, formatContexts: new Map() },
    smartHeaderMapper: {
      mapHeaders: () => {
        throw new Error(HEADERS_READ);
      }
    },
    universalParser: { parse: vi.fn() }
  };
  return parseHTMLWithNewSystemData(deps);
}

describe('parseHTMLWithNewSystemData table limits', () => {
  beforeAll(() => loadCatalogs('en'));

  it('refuses a table above the row limit', async () => {
    await expect(parseTable(1, IMPORT_LIMITS.importRowCount + 1)).rejects.toThrow(
      'The table has 50001 rows; the import limit is 50000 rows.'
    );
  });

  it('refuses a table above the column limit before mapping its headers', async () => {
    await expect(parseTable(IMPORT_LIMITS.importColumnCount + 1, 1)).rejects.toThrow(
      'The table has 1001 columns; the import limit is 1000 columns.'
    );
  });

  it('goes on to map the headers of a table exactly at the column limit', async () => {
    await expect(parseTable(IMPORT_LIMITS.importColumnCount, 1)).rejects.toThrow(HEADERS_READ);
  });
});
