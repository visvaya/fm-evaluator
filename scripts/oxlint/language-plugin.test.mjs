import os from 'node:os';

import { RuleTester } from 'oxlint/plugins-dev';
import { beforeAll, describe, expect, it } from 'vitest';

import languagePlugin from './language-plugin.mjs';
import { configureRuleTester, lintInDirectories } from './plugin-test-support.mjs';

const WIRING_FIXTURE = `// Liczymy średnią
const label = 'Średnia'; // English comment
/* Wynik końcowy */
export { label };
`;

const linesOf = (diagnostics, code) =>
  diagnostics
    .filter((diagnostic) => diagnostic.code === code)
    .map((diagnostic) => diagnostic.labels[0]?.span.line);

describe('language plugin wiring', () => {
  let outsideTheApp;
  let inApplicationCode;

  beforeAll(() => {
    [outsideTheApp, inApplicationCode] = lintInDirectories(WIRING_FIXTURE, [
      os.tmpdir(),
      'src/lib'
    ]);
  }, 60_000);

  it('reports through the project config', () => {
    expect(linesOf(outsideTheApp, 'language(english-comments)')).toEqual([1, 3]);
  });

  it('reports Polish text in application code', () => {
    expect(linesOf(inApplicationCode, 'language(no-polish-text)')).toEqual([2]);
  });
});

configureRuleTester();

const ts = (code) => ({ code, filename: 'probe.ts' });
const invalid = (code) => ({ ...ts(code), errors: [{ messageId: 'polish' }] });

new RuleTester().run('english-comments', languagePlugin.rules['english-comments'], {
  valid: [
    ts('// Average of the last five matches\nconst a = 1;'),
    ts("const label = 'Średnia'; // Polish only in the string"),
    ts('/* Price in € */ const price = 1;'),
    ts('// "1,5M zł" keeps its multiplier\nconst a = 1;')
  ],
  invalid: [
    invalid('// Średnia z meczów\nconst a = 1;'),
    invalid('/** Zwraca średnią */\nfunction f() { return 1; }'),
    invalid('const a = 1; /* ŁĄCZNIE */'),
    invalid('// Plik jest zły\nconst a = 1;')
  ]
});

new RuleTester().run('no-polish-text', languagePlugin.rules['no-polish-text'], {
  valid: [
    ts('// Średnia\nconst a = 1;'),
    ts("const label = 'Average';"),
    ts("const unit = '5 zł';"),
    ts('const pattern = /[ąę]/u;')
  ],
  invalid: [
    invalid("const label = 'Średnia';"),
    invalid("const label = 'Nie wyszło';"),
    invalid('const text = `Łącznie ${count}`;'),
    { ...invalid('const view = <p>Wyczyść</p>;'), filename: 'probe.tsx' }
  ]
});
