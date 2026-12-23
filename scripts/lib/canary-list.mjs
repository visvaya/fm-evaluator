// The violations that scripts/gate-canaries.mjs plants, one gate per entry.
import { randomInt } from 'node:crypto';

const NAME = '__gate_canary__';
const run = (script) => ['pnpm', 'run', '-s', script];
const inCodeDirectories = (extension, content) =>
  Object.fromEntries(
    ['src', 'scripts', 'e2e'].map((dir) => [`${dir}/${NAME}.${extension}`, content])
  );

const randomToken = () => {
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
  const body = Array.from({ length: 36 }, () => alphabet.charAt(randomInt(alphabet.length)));
  // Assembled here so that this file holds nothing a secret scanner would report.
  return ['gh', 'p_', ...body].join('');
};

/**
 * Each entry: the gate's command as CI runs it, the files to plant, and `expect`, the rule ids or
 * messages its output must hold, so that a failure for another reason does not count. The output
 * must also name every planted file, unless `unnamed` says the gate reports only totals. `stage` is
 * for gates that list their files through git.
 * @param {string} gitleaks the gitleaks command
 */
export const canaries = (gitleaks) => [
  {
    gate: 'format',
    expect: ['Format issues found'],
    command: run('format:check'),
    plant: inCodeDirectories('ts', 'export const  canary = "x"\n')
  },
  {
    gate: 'lint',
    expect: ['typescript(no-floating-promises)', 'typescript(no-explicit-any)'],
    command: run('lint'),
    plant: inCodeDirectories(
      'ts',
      "const later = async () => {};\nlater();\nexport const canary: any = 'x';\n"
    )
  },
  {
    gate: 'layer boundaries',
    expect: ['eslint(no-restricted-imports)', 'eslint(no-restricted-properties)'],
    command: run('lint'),
    plant: {
      [`src/computing/${NAME}.ts`]:
        "import { showConfirmModal } from '@/ui/ldcModalHelpers';\n\nexport const canary = () => [showConfirmModal, Date.now()];\n"
    }
  },
  {
    gate: 'typecheck',
    expect: ['error TS2322'],
    command: run('typecheck'),
    plant: { [`src/${NAME}.ts`]: "export const canary: number = 'x';\n" }
  },
  {
    gate: 'dead code',
    expect: ['Unused files'],
    command: run('knip'),
    plant: { [`src/${NAME}.ts`]: 'export const canary = 1;\n' }
  },
  {
    gate: 'legacy metrics',
    unnamed: true,
    expect: ['ROSE  window.* reads'],
    command: run('legacy:metrics:check'),
    plant: { [`src/${NAME}.ts`]: 'export const canary = () => window.gateCanary;\n' }
  },
  {
    gate: 'strict metrics',
    expect: ['ROSE  code TS2322'],
    command: run('strict:metrics:check'),
    plant: {
      [`src/${NAME}.ts`]:
        'const list: number[] = [];\nexport const canary = (): number => list[0];\n'
    }
  },
  {
    gate: 'comment language',
    expect: ['the comment looks Polish'],
    command: run('lint:comment-language'),
    plant: inCodeDirectories('ts', '// To jest funkcja dla danych.\nexport const canary = 1;\n'),
    stage: true
  },
  {
    gate: 'typography',
    expect: ['em-dash'],
    command: run('check:typography'),
    plant: inCodeDirectories('ts', `// ${String.fromCodePoint(0x2014)}\n`),
    stage: true
  },
  {
    gate: 'docs check',
    expect: ['Dead file references', 'src/__missing__.ts'],
    command: run('docs:check'),
    plant: { [`docs/${NAME}.md`]: 'See `src/__missing__.ts`.\n' }
  },
  {
    gate: 'markdown lint',
    expect: ['MD025'],
    command: run('lint:md'),
    plant: { [`docs/${NAME}.md`]: '# One\n\n# Two\n' }
  },
  {
    gate: 'unreferenced public files',
    expect: ['is not referenced'],
    command: run('check:public-assets'),
    plant: { [`public/${NAME}.txt`]: 'canary\n' }
  },
  {
    gate: 'super-linear patterns',
    expect: ['is vulnerable'],
    command: run('check:redos'),
    plant: { [`src/${NAME}.ts`]: 'export const canary = /^(a+)+$/;\n' }
  },
  {
    gate: 'unexpected console output',
    expect: ['Unexpected console output'],
    command: ['pnpm', 'test', `src/${NAME}.test.ts`],
    plant: {
      [`src/${NAME}.test.ts`]:
        "import { it } from 'vitest';\n\nit('canary', () => {\n  console.warn('gate canary');\n});\n"
    },
    // The command names the planted file, so there is nothing to run on the clean tree.
    cleanRun: false
  },
  {
    // The setup file lets two messages through as warnings; as errors they must still fail.
    gate: 'setup exemptions cover warnings only',
    expect: [
      'console.error: [DataProcessor] New mapping system modules not loaded yet:',
      'console.error: [i18n] Missing translation: ui.ldc_group_by'
    ],
    command: ['pnpm', 'test', `src/${NAME}.test.ts`],
    plant: {
      [`src/${NAME}.test.ts`]:
        "import { it } from 'vitest';\n\nit('canary', () => {\n  console.error('[DataProcessor] New mapping system modules not loaded yet: x');\n  console.error('[i18n] Missing translation: ui.ldc_group_by');\n});\n"
    },
    cleanRun: false
  },
  {
    // secrets.yml scans the whole history; this covers the same rules on a staged change, so that
    // no commit has to be made and removed.
    gate: 'secret scan',
    expect: ['github-pat'],
    command: [gitleaks, 'git', '.', '--pre-commit', '--staged', '--redact', '--verbose'],
    plant: { [`src/${NAME}.ts`]: `export const canary = '${randomToken()}';\n` },
    stage: true
  }
];
