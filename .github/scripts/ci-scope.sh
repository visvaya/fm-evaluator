#!/usr/bin/env bash
# Decides which parts of the Quality gate a pull request needs.
# Reads changed file paths (one per line) on stdin and prints GITHUB_OUTPUT lines:
#   docs_only  - true when every path is documentation (skip the heavy steps)
#   e2e        - true unless every path is known not to reach the browser (unknown paths run E2E)
#   security   - true when workflows, image pins, Dockerfiles, hadolint settings, dependencies,
#                lockfiles or the deployment tool (deploy/) change
#   sast       - true when security is true or source code under src/, public/, scripts/,
#                index.html or embedded-data.js changes (documentation excluded)
#   deploy     - true when the deployment tool (deploy/) or the workflow that runs it changes
# An empty list counts as code, so every flag is true (safe default).
set -euo pipefail

changed="$(cat)"

# Documentation: docs/ and Markdown anywhere, except Markdown that tooling reads
# as input (fixtures under public/ or e2e/, goldens).
docs_pattern='^docs/|\.md$'
not_docs_pattern='^(public|e2e|goldens|src)/'
# Paths that cannot change what the browser runs, and the exceptions inside them. Everything
# else, including any path added later, runs E2E. Unit tests, their snapshots and Vitest's
# configuration are excluded; test support modules under src/ (src/test/) are not, because
# ordinary code could import them. Keep test_only_pattern in step with the @source lines of
# styles.css: Tailwind must not read a file that skips E2E. It also obeys .gitignore, so that runs E2E.
test_only_pattern='^src/(.*/)?__snapshots__/|^src/.*\.(test|spec)\.tsx?$'
no_browser_pattern="$docs_pattern"'|^goldens/|^scripts/|^\.github/|^docker/|^deploy/|^\.husky/|^(\.oxlintrc|\.oxfmtrc|\.jscpd|oxlint-suppressions)\.json$|^\.markdownlint-cli2\.jsonc$|^\.hadolint\.yaml$|^knip\.config\.ts$|^commitlint\.config\.mjs$|^\.coderabbit\.yaml$|^\.git(attributes|-blame-ignore-revs)$|^LICENSE$|^vitest\.(config|setup)\.ts$|'"$test_only_pattern"
browser_exception_pattern='^(public|e2e|src)/|^\.github/workflows/ci\.yml$|^scripts/lib/sw-precache\.mjs$'
# Dockerfile names match the hadolint step's file list in ci.yml (suffixed names included).
security_pattern='^\.github/|^docker/|^deploy/|(Dockerfile|Containerfile)(\.[^/]+)?$|^\.hadolint\.yaml$|^package\.json$|^pnpm-(lock|workspace)\.yaml$'
deploy_pattern='^deploy/|^\.github/workflows/(ci|rollback)\.yml$'
sast_pattern='^(src|public|scripts)/|^(index\.html|embedded-data\.js)$'

if [ -z "$changed" ]; then
  printf 'docs_only=false\ne2e=true\nsecurity=true\nsast=true\ndeploy=true\n'
  exit 0
fi

code_paths="$(grep -vE "$docs_pattern" <<< "$changed" || true)"
tooling_md="$(grep -E "$docs_pattern" <<< "$changed" | grep -E "$not_docs_pattern" || true)"
if [ -z "$code_paths" ] && [ -z "$tooling_md" ]; then
  echo 'docs_only=true'
else
  echo 'docs_only=false'
fi

browser_paths="$(grep -vE "$no_browser_pattern" <<< "$changed" || true)"
browser_exceptions="$(grep -E "$browser_exception_pattern" <<< "$changed" | grep -vE "$test_only_pattern" || true)"
if [ -n "$browser_paths" ] || [ -n "$browser_exceptions" ]; then echo 'e2e=true'; else echo 'e2e=false'; fi
if grep -qE "$security_pattern" <<< "$changed"; then security=true; else security=false; fi
echo "security=$security"
sast_paths="$(grep -vE "$docs_pattern" <<< "$changed" | grep -E "$sast_pattern" || true)"
if [ "$security" = true ] || [ -n "$sast_paths" ]; then echo 'sast=true'; else echo 'sast=false'; fi
if grep -qE "$deploy_pattern" <<< "$changed"; then echo 'deploy=true'; else echo 'deploy=false'; fi
