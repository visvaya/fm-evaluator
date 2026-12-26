// @vitest-environment jsdom
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  parseHTMLWithNewSystemData,
  type ParseHTMLWithNewSystemDeps
} from './parseHTMLWithNewSystem';

// The guard is the same at any limit; a small limit keeps the test table small.
const { ROW_LIMIT } = vi.hoisted(() => ({ ROW_LIMIT: 3 }));

vi.mock('@/config/importLimits', async (importOriginal) => {
  const actual = await importOriginal<{ IMPORT_LIMITS: Record<string, number> }>();
  return {
    IMPORT_LIMITS: { ...actual.IMPORT_LIMITS, importRowCount: ROW_LIMIT }
  };
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function hasUi(value: unknown): value is { ui: unknown } {
  return typeof value === 'object' && value !== null && 'ui' in value;
}

function readUiMessages(): Record<string, string> {
  const raw = readFileSync(
    path.join(
      fileURLToPath(import.meta.url),
      '..',
      '..',
      '..',
      'public',
      'i18n',
      'messages',
      'en.json'
    ),
    'utf8'
  );
  const parsed = JSON.parse(raw) as unknown;
  const messages: Record<string, string> = {};
  if (!hasUi(parsed)) return messages;
  const { ui } = parsed;
  if (!isRecord(ui)) return messages;
  for (const [key, value] of Object.entries(ui)) {
    if (typeof value === 'string') messages[key] = value;
  }
  return messages;
}

const EN_MESSAGES = readUiMessages();

function translate(
  key: string,
  _category?: string,
  params: Record<string, number | string> = {}
): string {
  const template = EN_MESSAGES[key];
  if (template === undefined) return key;
  return template.replaceAll(/\{(\w+)\}/g, (match, name: string) => {
    const value = params[name];
    return value === undefined ? match : String(value);
  });
}

function htmlWithDataRows(rowCount: number): string {
  const rows = '<tr><td>1</td><td>Player</td></tr>'.repeat(rowCount);
  return `<table><tr><th>UID</th><th>Name</th></tr>${rows}</table>`;
}

function parseRows(html: string): Promise<unknown> {
  const deps: ParseHTMLWithNewSystemDeps = {
    detectedLanguage: 'en',
    fileId: 'rows.html_1',
    formatInspector: { analyze: vi.fn() },
    html,
    languageConfigLoader: { loadLanguageConfig: vi.fn() },
    schemaRegistry: {
      get: () => null,
      getAllIds: () => [],
      getByCategory: () => [],
      getLegacyHeaderName: () => null,
      has: () => false
    },
    sessionState: { bulkFormatSettings: null, formatContexts: new Map() },
    smartHeaderMapper: { mapHeaders: vi.fn() },
    universalParser: { parse: vi.fn() }
  };
  return parseHTMLWithNewSystemData(deps);
}

describe('parseHTMLWithNewSystemData row limit', () => {
  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => undefined);
    (window as unknown as { i18n?: { t: typeof translate } }).i18n = { t: translate };
  });

  afterEach(() => {
    vi.restoreAllMocks();
    delete (window as unknown as { i18n?: { t: typeof translate } }).i18n;
  });

  it('rejects a table above the row limit before reading rows', async () => {
    const rows = ROW_LIMIT + 1;

    await expect(parseRows(htmlWithDataRows(rows))).rejects.toThrow(
      translate('import_too_many_rows', 'ui', { limit: ROW_LIMIT, rows })
    );
  });
});
