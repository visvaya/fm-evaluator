import os from 'node:os';

import { RuleTester } from 'oxlint/plugins-dev';
import { beforeAll, describe, expect, it } from 'vitest';

import languagePlugin from './language-plugin.mjs';
import { configureRuleTester, lintInDirectories } from './plugin-test-support.mjs';

const DISABLE_SUFFIX = '-disable';
const ESLINT_DISABLE = `eslint${DISABLE_SUFFIX}`;
const OXLINT_DISABLE = `oxlint${DISABLE_SUFFIX}`;

const WIRING_FIXTURE = `// Liczymy średnią
const label = 'Średnia'; // English comment
/* Wynik końcowy */
export { label };
// ${ESLINT_DISABLE}-next-line no-unused-vars
const unreasonedDisable = 1;
// ${OXLINT_DISABLE}-next-line no-unused-vars -- used only for probing the rule
const reasonedDisable = 1;
// eslint-enable no-unused-vars
// Prose mentions ${ESLINT_DISABLE} and ${OXLINT_DISABLE} without a reason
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

  it('reports disable comments without a reason through the project config', () => {
    expect(linesOf(outsideTheApp, 'language(disable-reason)')).toEqual([5]);
  });

  it('reports disable comments without a reason in application code', () => {
    expect(linesOf(inApplicationCode, 'language(disable-reason)')).toEqual([5]);
  });
});

configureRuleTester();

const ts = (code) => ({ code, filename: 'probe.ts' });
const invalid = (code, messageId = 'polish') => ({ ...ts(code), errors: [{ messageId }] });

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

new RuleTester().run('disable-reason', languagePlugin.rules['disable-reason'], {
  valid: [
    ts(`// ${ESLINT_DISABLE}-next-line no-console -- CLI output is the interface`),
    ts(`/* ${ESLINT_DISABLE} fp/no-mutation, no-console -- state is mirrored by design */`),
    ts(`// ${OXLINT_DISABLE}-line id-match -- names come from the external schema`),
    ts(`/* ${OXLINT_DISABLE}-next-line no-unused-vars -- interface probe */`),
    ts(`/* ${ESLINT_DISABLE} no-console\n -- the reason\n continues here */`),
    ts('// eslint-enable no-console'),
    ts('// oxlint-enable no-console'),
    ts(`// Prose about ${ESLINT_DISABLE} comments needing a reason`),
    ts(`/* This mentions ${OXLINT_DISABLE}-next-line in prose */`),
    ts(`const note = "${ESLINT_DISABLE} is mentioned in a string";`)
  ],
  invalid: [
    invalid(`/* ${ESLINT_DISABLE} no-console */`, 'reason'),
    invalid(`// ${ESLINT_DISABLE}-line no-console`, 'reason'),
    invalid(`// ${ESLINT_DISABLE}-next-line no-console`, 'reason'),
    invalid(`/* ${ESLINT_DISABLE} fp/no-mutation, no-console */`, 'reason'),
    invalid(`// ${ESLINT_DISABLE}-next-line no-console -- `, 'reason'),
    invalid(`// ${OXLINT_DISABLE} no-console`, 'reason'),
    invalid(`/* ${OXLINT_DISABLE}-line no-console -- */`, 'reason'),
    {
      ...invalid(`const view = <p>{/* ${ESLINT_DISABLE} no-console */}</p>;`, 'reason'),
      filename: 'probe.tsx'
    }
  ]
});
