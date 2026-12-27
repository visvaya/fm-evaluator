#!/usr/bin/env bash
# Sample-list tests for ci-scope.sh. Run: bash .github/scripts/ci-scope.test.sh
set -euo pipefail
script="$(dirname "$0")/ci-scope.sh"
failures=0

check() {
  local label="$1" input="$2" expected="$3" actual
  actual="$(printf '%b' "$input" | bash "$script" | tr '\n' ' ')"
  if [ "$actual" = "$expected" ]; then
    echo "ok   $label"
  else
    echo "FAIL $label: got '$actual', want '$expected'"
    failures=$((failures + 1))
  fi
}

check 'docs only' 'docs/a.md\nREADME.md\n' 'docs_only=true e2e=false security=false sast=false deploy=false '
check 'docs plus code' 'docs/a.md\nsrc/x.ts\n' 'docs_only=false e2e=true security=false sast=true deploy=false '
check 'empty list' '' 'docs_only=false e2e=true security=true sast=true deploy=true '
check 'fixture markdown' 'e2e/fixtures/x.md\n' 'docs_only=false e2e=true security=false sast=false deploy=false '
check 'workflow' '.github/workflows/ci.yml\n' 'docs_only=false e2e=true security=true sast=true deploy=true '
check 'rollback workflow' '.github/workflows/rollback.yml\n' 'docs_only=false e2e=false security=true sast=true deploy=true '
check 'lockfile' 'pnpm-lock.yaml\n' 'docs_only=false e2e=true security=true sast=true deploy=false '
check 'scripts only' 'scripts/check-docs.mjs\n' 'docs_only=false e2e=false security=false sast=true deploy=false '
# A rename lists the new and the previous path (previous_filename from the API).
check 'rename code to docs' 'docs/old-parser.md\nsrc/parser.ts\n' 'docs_only=false e2e=true security=false sast=true deploy=false '
# Files outside src/ that still change what the browser runs.
check 'stylesheet' 'styles.css\n' 'docs_only=false e2e=true security=false sast=false deploy=false '
check 'ignore file' '.gitignore\n' 'docs_only=false e2e=true security=false sast=false deploy=false '
check 'embedded data' 'embedded-data.js\n' 'docs_only=false e2e=true security=false sast=true deploy=false '
check 'shared vite config' 'vite.shared.ts\n' 'docs_only=false e2e=true security=false sast=false deploy=false '
check 'precache builder' 'scripts/lib/sw-precache.mjs\n' 'docs_only=false e2e=true security=false sast=true deploy=false '
check 'node line' '.nvmrc\n' 'docs_only=false e2e=true security=false sast=false deploy=false '
check 'unknown new file' 'some-new-config.json\n' 'docs_only=false e2e=true security=false sast=false deploy=false '
# Known not to reach the browser.
check 'lint config' '.oxlintrc.json\noxlint-suppressions.json\n' 'docs_only=false e2e=false security=false sast=false deploy=false '
check 'markdown lint config' '.markdownlint-cli2.jsonc\n' 'docs_only=false e2e=false security=false sast=false deploy=false '
check 'goldens' 'goldens/snapshots/a.json\n' 'docs_only=false e2e=false security=false sast=false deploy=false '
check 'other workflow' '.github/workflows/secrets.yml\n' 'docs_only=false e2e=false security=true sast=true deploy=false '
# The Semgrep image pin: a new image runs the SAST step, not the browser.
check 'semgrep image pin' 'docker/semgrep/Dockerfile\n' 'docs_only=false e2e=false security=true sast=true deploy=false '
# The deployment tool and its settings are tried without credentials, not in the browser.
check 'deployment tool' 'deploy/package.json\ndeploy/pnpm-lock.yaml\ndeploy/wrangler.jsonc\n' 'docs_only=false e2e=false security=true sast=true deploy=true '
# hadolint settings run the Dockerfile check, which is part of the security scope.
check 'hadolint settings' '.hadolint.yaml\n' 'docs_only=false e2e=false security=true sast=true deploy=false '
# A Dockerfile anywhere runs hadolint; outside docker/ it may also reach the browser.
check 'dockerfile at the root' 'Dockerfile\n' 'docs_only=false e2e=true security=true sast=true deploy=false '
check 'named containerfile' 'tools/build.Containerfile\n' 'docs_only=false e2e=true security=true sast=true deploy=false '
check 'suffixed dockerfile' 'Dockerfile.prod\n' 'docs_only=false e2e=true security=true sast=true deploy=false '
check 'commit rules' 'commitlint.config.mjs\n.husky/commit-msg\n' 'docs_only=false e2e=false security=false sast=false deploy=false '
# Unit tests only cannot change what the browser runs, but still count as source for Semgrep.
check 'unit test' 'src/App.test.ts\n' 'docs_only=false e2e=false security=false sast=true deploy=false '
check 'tsx unit test' 'src/hooks/useDataBoundary.test.tsx\n' 'docs_only=false e2e=false security=false sast=true deploy=false '
check 'spec test' 'src/foo.spec.tsx\n' 'docs_only=false e2e=false security=false sast=true deploy=false '
check 'snapshots' 'src/components/__snapshots__/App.test.tsx.snap\n' 'docs_only=false e2e=false security=false sast=true deploy=false '
check 'vitest config' 'vitest.config.ts\n' 'docs_only=false e2e=false security=false sast=false deploy=false '
check 'vitest setup' 'vitest.setup.ts\n' 'docs_only=false e2e=false security=false sast=false deploy=false '
# E2E specs, ordinary source next to a test and test support modules still start the browser.
check 'e2e spec' 'e2e/import.spec.ts\n' 'docs_only=false e2e=true security=false sast=false deploy=false '
check 'source next to unit test' 'src/App.tsx\nsrc/App.test.ts\n' 'docs_only=false e2e=true security=false sast=true deploy=false '
check 'test support module' 'src/test/silenceConsole.ts\n' 'docs_only=false e2e=true security=false sast=true deploy=false '
check 'e2e spec plus src test' 'e2e/import.spec.ts\nsrc/App.test.ts\n' 'docs_only=false e2e=true security=false sast=true deploy=false '
# A rename lists both the previous and the new path.
check 'test renamed within src' 'src/old.test.ts\nsrc/new.test.ts\n' 'docs_only=false e2e=false security=false sast=true deploy=false '
check 'src test renamed from docs' 'docs/a.md\nsrc/new.test.ts\n' 'docs_only=false e2e=false security=false sast=true deploy=false '
check 'source file plus excluded test and config' 'src/App.test.ts\nvitest.config.ts\nsrc/App.tsx\n' 'docs_only=false e2e=true security=false sast=true deploy=false '
# Semgrep also runs when source under src/, public/, scripts/, index.html or embedded-data.js changes.
check 'public change' 'public/i18n/messages/en.json\n' 'docs_only=false e2e=true security=false sast=true deploy=false '
check 'index html' 'index.html\n' 'docs_only=false e2e=true security=false sast=true deploy=false '
check 'script test' 'scripts/check-docs.test.mjs\n' 'docs_only=false e2e=false security=false sast=true deploy=false '
check 'docs markdown under scripts' 'scripts/README.md\n' 'docs_only=true e2e=false security=false sast=false deploy=false '
check 'src markdown doc' 'src/notes.md\n' 'docs_only=false e2e=true security=false sast=false deploy=false '
check 'public markdown fixture' 'public/fixtures/x.md\n' 'docs_only=false e2e=true security=false sast=false deploy=false '
check 'dependency manifest only' 'package.json\n' 'docs_only=false e2e=true security=true sast=true deploy=false '
check 'unit test plus doc' 'src/App.test.ts\ndocs/a.md\n' 'docs_only=false e2e=false security=false sast=true deploy=false '

[ "$failures" -eq 0 ]
