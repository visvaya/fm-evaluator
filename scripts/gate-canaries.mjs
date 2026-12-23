#!/usr/bin/env node
// Plants one violation per gate and requires that gate to fail on it: a gate that has never failed
// may be checking nothing.
// Usage: node scripts/gate-canaries.mjs
// Exit codes: 0 every gate caught its canary; 1 a gate passed, failed for another reason or already
// fails on the clean tree, or the working tree is not clean.
// Needs a clean working tree and gitleaks on PATH (or its path in GITLEAKS_BIN).
//
// Without a canary, with the reason:
// - jscpd: .jscpd.json allows 2% duplication, so a small clone passes by design (add at threshold 0).
// - sri:check, validate:configs:check, suppressions growth: they judge changes to existing files.
// - coverage floors, build, check:dist, E2E: each costs a full suite or build run.
// - audit:prod, dependency review: they read the advisory database, not the tree.
// - ShellCheck, actionlint, zizmor, hadolint, Semgrep: CI downloads the tools inside ci.yml.
import { execFileSync, spawn } from 'node:child_process';
import { randomInt } from 'node:crypto';
import { rmSync, writeFileSync } from 'node:fs';

const NAME = '__gate_canary__';
const GITLEAKS = process.env.GITLEAKS_BIN || 'gitleaks';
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

// Each entry: the gate's command as CI runs it, the files to plant, and the text its output must
// hold (by default every planted path). `stage` is for gates that list their files through git.
const CANARIES = [
  {
    gate: 'format',
    command: run('format:check'),
    plant: inCodeDirectories('ts', 'export const  canary = "x"\n')
  },
  {
    gate: 'lint',
    command: run('lint'),
    plant: inCodeDirectories(
      'ts',
      "const later = async () => {};\nlater();\nexport const canary: any = 'x';\n"
    )
  },
  {
    gate: 'layer boundaries',
    command: run('lint'),
    plant: {
      [`src/computing/${NAME}.ts`]:
        "import { showConfirmModal } from '@/ui/ldcModalHelpers';\n\nexport const canary = () => [showConfirmModal, Date.now()];\n"
    },
    expect: [`src/computing/${NAME}.ts`, 'no-restricted-imports', 'no-restricted-properties']
  },
  {
    gate: 'typecheck',
    command: run('typecheck'),
    plant: { [`src/${NAME}.ts`]: "export const canary: number = 'x';\n" }
  },
  {
    gate: 'dead code',
    command: run('knip'),
    plant: { [`src/${NAME}.ts`]: 'export const canary = 1;\n' }
  },
  {
    gate: 'legacy metrics',
    command: run('legacy:metrics:check'),
    plant: { [`src/${NAME}.ts`]: 'export const canary = () => window.gateCanary;\n' },
    expect: ['A legacy metric rose']
  },
  {
    gate: 'strict metrics',
    command: run('strict:metrics:check'),
    plant: {
      [`src/${NAME}.ts`]:
        'const list: number[] = [];\nexport const canary = (): number => list[0];\n'
    },
    expect: ['ROSE', `src/${NAME}.ts`]
  },
  {
    gate: 'comment language',
    command: run('lint:comment-language'),
    plant: inCodeDirectories('ts', '// To jest funkcja dla danych.\nexport const canary = 1;\n'),
    stage: true
  },
  {
    gate: 'typography',
    command: run('check:typography'),
    plant: inCodeDirectories('ts', `// ${String.fromCodePoint(0x2014)}\n`),
    stage: true
  },
  {
    gate: 'docs check',
    command: run('docs:check'),
    plant: { [`docs/${NAME}.md`]: 'See `src/__missing__.ts`.\n' },
    expect: [`docs/${NAME}.md`, 'src/__missing__.ts']
  },
  {
    gate: 'markdown lint',
    command: run('lint:md'),
    plant: { [`docs/${NAME}.md`]: '# One\n\n# Two\n' }
  },
  {
    gate: 'unreferenced public files',
    command: run('check:public-assets'),
    plant: { [`public/${NAME}.txt`]: 'canary\n' },
    expect: [`${NAME}.txt`]
  },
  {
    gate: 'super-linear patterns',
    command: run('check:redos'),
    plant: { [`src/${NAME}.ts`]: 'export const canary = /^(a+)+$/;\n' }
  },
  {
    gate: 'unexpected console output',
    command: ['pnpm', 'test', `src/${NAME}.test.ts`],
    plant: {
      [`src/${NAME}.test.ts`]:
        "import { it } from 'vitest';\n\nit('canary', () => {\n  console.warn('gate canary');\n});\n"
    },
    expect: ['Unexpected console output'],
    // The command names the planted file, so there is nothing to run on the clean tree.
    cleanRun: false
  },
  {
    // secrets.yml scans the whole history; this covers the same rules on a staged change, so that
    // no commit has to be made and removed.
    gate: 'secret scan',
    command: [GITLEAKS, 'git', '.', '--pre-commit', '--staged', '--redact', '--verbose'],
    plant: { [`src/${NAME}.ts`]: `export const canary = '${randomToken()}';\n` },
    stage: true
  }
];

// oxlint-disable-next-line sonarjs/no-os-command-from-path -- git comes from PATH, as in every script here
const git = (...args) => execFileSync('git', args, { encoding: 'utf8' });

let interrupted = false;
let child;
for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP']) {
  process.on(signal, () => {
    interrupted = true;
    // The whole process group: pnpm starts the tool as its own child.
    if (child?.pid !== undefined) process.kill(-child.pid, 'SIGTERM');
  });
}

const execute = ([file, ...args]) =>
  new Promise((resolve) => {
    let output = '';
    const collect = (chunk) => {
      output += chunk;
    };
    child = spawn(file, args, {
      detached: true,
      env: { ...process.env, FORCE_COLOR: '0', NO_COLOR: '1' }
    });
    child.stdout.on('data', collect);
    child.stderr.on('data', collect);
    child.on('error', (error) => resolve({ code: 1, output: error.message }));
    child.on('close', (code) => {
      child = undefined;
      resolve({ code, output });
    });
  });

/** Plants the files, runs the gate and removes them again; returns what is wrong, if anything. */
const tryCanary = async ({ command, plant, expect = Object.keys(plant), stage = false }) => {
  const planted = [];
  try {
    for (const [file, content] of Object.entries(plant)) {
      // 'wx' refuses to overwrite a file that happens to carry the canary's name.
      writeFileSync(file, content, { flag: 'wx' });
      planted.push(file);
    }
    if (stage) git('add', '--', ...planted);
    const { code, output } = await execute(command);
    if (code === 0) return `the gate passed\n${output}`;
    const missing = expect.filter((text) => !output.includes(text));
    return missing.length === 0 ? undefined : `failed without ${missing.join(', ')}\n${output}`;
  } finally {
    if (stage && planted.length > 0) git('reset', '--quiet', '--', ...planted);
    for (const file of planted) rmSync(file);
  }
};

const failingOnCleanTree = async () => {
  const commands = CANARIES.filter(({ cleanRun = true }) => cleanRun).map(({ command }) => command);
  const unique = new Map(commands.map((command) => [command.join(' '), command]));
  for (const [label, command] of unique) {
    if (interrupted) return 'interrupted';
    const { code, output } = await execute(command);
    if (code !== 0) return `${label} already fails on the clean tree\n${output}`;
  }
  return undefined;
};

const main = async () => {
  if (git('status', '--porcelain') !== '') {
    console.error('gate-canaries: the working tree is not clean; commit or remove the changes.');
    return 1;
  }
  const broken = await failingOnCleanTree();
  if (broken !== undefined) {
    console.error(`gate-canaries: ${broken}`);
    return 1;
  }
  let failures = 0;
  for (const canary of CANARIES) {
    if (interrupted) break;
    const problem = await tryCanary(canary);
    console.log(`${problem === undefined ? 'caught' : 'MISSED'}  ${canary.gate}`);
    if (problem !== undefined) {
      failures += 1;
      console.error(problem);
    }
  }
  if (git('status', '--porcelain') !== '') {
    console.error('gate-canaries: the run left the working tree changed.');
    return 1;
  }
  return failures === 0 && !interrupted ? 0 : 1;
};

process.exitCode = await main();
