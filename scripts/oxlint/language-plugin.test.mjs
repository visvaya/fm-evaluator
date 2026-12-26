import { RuleTester } from 'oxlint/plugins-dev';
import { describe, expect, it } from 'vitest';

import languagePlugin from './language-plugin.mjs';
import {
  configureRuleTester,
  lintInDirectory,
  lintWithProjectConfig
} from './plugin-test-support.mjs';

const WIRING_FIXTURE = `// Liczymy średnią
const label = 'Średnia'; // English comment
/* Wynik końcowy */
export { label };
`;

describe('language plugin wiring', () => {
  it('reports through the project config', { timeout: 60_000 }, () => {
    const lines = lintWithProjectConfig(WIRING_FIXTURE, 'language(english-comments)').map(
      (diagnostic) => diagnostic.labels[0]?.span.line
    );
    expect(lines).toEqual([1, 3]);
  });

  it('reports Polish text in application code', { timeout: 60_000 }, () => {
    const lines = lintInDirectory(WIRING_FIXTURE, 'src/lib')
      .filter((diagnostic) => diagnostic.code === 'language(no-polish-text)')
      .map((diagnostic) => diagnostic.labels[0]?.span.line);
    expect(lines).toEqual([2]);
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
