// @vitest-environment jsdom
// The import removes invisible characters from cells, so a translated value must be listed
// without them, or the cell keeps the word of the export language.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import { readImportedCellText } from '../data/importedCellText';

import { universalParser } from './universalParser';

const LANGUAGES_DIR = path.join(fileURLToPath(import.meta.url), '../../../public/config/languages');
const TRANSLATIONS = z.record(z.string(), z.record(z.string(), z.string()));
const LANGUAGE = z.object({ valueTranslations: TRANSLATIONS.default({}) });

const cell = (text: string) => {
  const node = document.createElement('td');
  node.textContent = text;
  return node;
};

const languages = readdirSync(LANGUAGES_DIR).filter((file) => file !== 'index.json');

describe('value translations', () => {
  it.each(languages)('%s: every listed value is translated as the import reads it', (file) => {
    const { valueTranslations } = LANGUAGE.parse(
      JSON.parse(readFileSync(path.join(LANGUAGES_DIR, file), 'utf8'))
    );
    const read = Object.entries(valueTranslations).map(([id, words]) => [
      id,
      Object.keys(words).map((word) =>
        universalParser.parseEnum(
          readImportedCellText(cell(word)).text,
          { id },
          { valueTranslations }
        )
      )
    ]);
    const listed = Object.entries(valueTranslations).map(([id, words]) => [
      id,
      Object.values(words)
    ]);
    expect(read).toEqual(listed);
  });
});
