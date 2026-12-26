// @vitest-environment jsdom
// Every export language, each way it writes a money unit: the import parser, the reader of
// display text and the separator detection must agree.
import { readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

import { describe, expect, it } from 'vitest';
import * as z from 'zod';

import { parseNumber } from '../data/parseNumber';

import { CurrencyParser } from './parsers/currencyParser.js';

import '../schema/schemaRegistry.js';

import './formatInspector.js';

interface Inspector {
  analyze: (
    rows: string[][],
    columnMap: Record<number, string>,
    registry: { get: () => { type: string } },
    fileId: string
  ) => { thousandSeparator: null | string };
}

const LANGUAGES_DIR = path.join(fileURLToPath(import.meta.url), '../../../public/config/languages');

const LANGUAGE = z.object({ multipliers: z.record(z.string(), z.number()) });

// Words an export of the language writes besides the keys of its config.
const WORDS: Record<string, Record<string, number>> = {
  da: { mia: 1e9, mio: 1e6, 'mio.': 1e6, t: 1000, tusind: 1000 },
  de: { Mio: 1e6, 'Mio.': 1e6, Mrd: 1e9, 'Mrd.': 1e9, 'Tsd.': 1000 },
  el: { 'χιλ.': 1000 },
  en: { bn: 1e9, m: 1e6, mn: 1e6 },
  es: { mil: 1000 },
  it: { mila: 1000, mio: 1e6, mln: 1e6, mld: 1e9 },
  nl: { mln: 1e6, mld: 1e9 },
  no: { 'mill.': 1e6, mrd: 1e9, t: 1000, tusen: 1000 },
  pl: { mld: 1e9, mln: 1e6, tys: 1000 },
  pt: { mil: 1000 },
  ru: { млн: 1e6, млрд: 1e9, тыс: 1000 },
  sv: { md: 1e9, Mn: 1e6, mn: 1e6, t: 1000, tn: 1000, tusen: 1000 },
  tr: { Bin: 1000, Mn: 1e6 }
};

const languages = readdirSync(LANGUAGES_DIR)
  .filter((file) => file !== 'index.json')
  .map((file) => {
    const id = path.basename(file, '.json');
    const config = LANGUAGE.parse(JSON.parse(readFileSync(path.join(LANGUAGES_DIR, file), 'utf8')));
    return { config, id, words: { ...WORDS[id], ...config.multipliers } };
  });

const cases = languages.flatMap(({ config, id, words }) =>
  Object.entries(words).map(([word, value]) => ({ config, id, value, word }))
);

// A language may give a letter its own value (Spanish "m", Turkish "B"). Display text is read
// without a language, so there the common value applies.
const OWN_VALUES = new Set(['es m', 'it m', 'pt m', 'tr B']);

const FORMAT = { decimalSeparator: '.', thousandSeparator: ',' };
const AFTER = ['', ' €', '€', ' zł', 'zł', 'kr', ' kr', 'CHF', ' lei', 'Ft', ' p/a'];
const registry = { get: () => ({ type: 'currency' }) };

// Each way of writing `number` with the unit: with and without a space, before each currency.
const written = (number: string, word: string): string[] =>
  ['', ' '].flatMap((space) => AFTER.map((after) => `${number}${space}${word}${after}`));

const money = (cell: string, config?: object): null | number =>
  new CurrencyParser().parseCurrency(cell, FORMAT, config);

const thousandSeparatorOf = (cell: string) => {
  const FormatInspector = z
    .custom<new () => Inspector>()
    .parse(Reflect.get(window, 'FormatInspector'));
  return new FormatInspector().analyze([[cell]], { 0: 'money' }, registry, 'f').thousandSeparator;
};

// The cells that `read` does not give `expected` for.
const misread = (cells: string[], read: (cell: string) => unknown, expected: unknown) =>
  cells.filter((cell) => read(cell) !== expected);

describe('money units of every export language', () => {
  it.each(cases)('imports "$word" of $id', ({ config, value, word }) => {
    expect(misread(written('1.5', word), (cell) => money(cell, config), 1.5 * value)).toEqual([]);
  });

  it.each(cases.filter(({ id, word }) => !OWN_VALUES.has(`${id} ${word}`)))(
    'reads "$word" of $id in display text',
    ({ value, word }) => {
      expect(misread(written('1.5', word), parseNumber, 1.5 * value)).toEqual([]);
    }
  );

  // Three digits before a unit are a fraction, not a thousand group.
  it.each(cases)('detects no thousands separator before "$word" of $id', ({ word }) => {
    expect(misread(written('1,125', word), thousandSeparatorOf, null)).toEqual([]);
  });

  it.each(['MXN', 'BGN', 'MYR', 'KRW', 'BRL', 'TRY', 'MAD', 'KES', 'THB'])(
    'reads no unit in the currency code %s',
    (code) => {
      const cells = [`250${code}`, `250 ${code}`];
      for (const { config } of languages) {
        expect(misread(cells, (cell) => money(cell, config), 250)).toEqual([]);
      }
      expect(misread(cells, parseNumber, 250)).toEqual([]);
      expect(misread([`1,250${code}`, `1,250 ${code}`], thousandSeparatorOf, ',')).toEqual([]);
    }
  );

  it.each([
    ['€1.5M円', 1_500_000],
    ['450KFt', 450_000],
    ['10万円', 100_000]
  ])('reads the unit of %s before its currency', (cell, value) => {
    const config = languages.find(({ id }) => id === 'ja')?.config;
    expect(money(cell, config)).toBe(value);
    expect(parseNumber(cell)).toBe(value);
  });
});
