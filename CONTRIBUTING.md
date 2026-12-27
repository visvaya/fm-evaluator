# Contributing

Thank you for helping. FM Evaluator is maintained by one person, so small, focused pull requests are the easiest to review. For a larger change, open an issue first to agree on the approach.

## Setup

- Node.js 26, at least the version in `engines` in `package.json` (`.nvmrc` names the major line; CI uses its newest release)
- pnpm, in the version pinned by `packageManager` in `package.json`: Node.js 26 no longer ships Corepack, so run `npm install -g corepack` and `corepack enable`, or install that pnpm version directly

```bash
pnpm install
pnpm run dev
```

## Before you open a pull request

Run the local gate:

```bash
pnpm run ci
```

It covers formatting, the static checks of `pnpm run quality`, the production audit, the tests, the build and the build output (the `ci` script in `package.json` has the exact list). CI runs more on top: browser tests, secret scanning, CodeQL and, depending on the changed files, workflow and security checks (`.github/workflows`). To run one browser spec locally, use `pnpm run e2e:local -- e2e/<file>.spec.ts`. The specs of the service worker (`e2e/service-worker-update.spec.ts`, `e2e/ldc-and-offline.spec.ts`) serve the last production build, so run `pnpm run build` first.

Project rules worth knowing before you start:

- No external CDNs: fonts, scripts, workers and WASM are served from the app's own origin, and the strict Content Security Policy in `security_headers.json` must keep working (no `eval`, no inline event handlers).
- Every user-facing text goes into both `public/i18n/messages/en.json` and `pl.json`, with sorted keys (`docs/language.md`).
- New tests that touch the DOM start with `// @vitest-environment jsdom`.
- Changes to import parsing or scoring must keep the golden snapshots byte-identical unless the change is intended; explain any snapshot change in the same commit (`goldens/README.md`).
- No em dashes and no emoji in tracked files (`pnpm run check:typography`).

More detail: `docs/README.md` (documentation index) and `docs/quality-and-guardrails.md`.

## Commits and pull requests

- Commit messages and pull request titles follow [Conventional Commits](https://www.conventionalcommits.org/): `type(scope): subject`, imperative, lower case, no trailing period, for example `fix(import): keep the club name when a column is empty`.
- Pull requests are squash-merged, so the pull request title becomes the commit on `main`.
- After committing, run `pnpm run version:bump "<pull request title>"` and commit `package.json` if it changed: a pull request that changes the shipped app moves the version, and CI checks it. When `main` has moved on, first run `git fetch origin`, merge `origin/main` and run `pnpm install`.
- The required checks are "Quality gate", "gitleaks", "Analyze (javascript-typescript)", "Analyze (actions)", "CodeQL" and "CodeRabbit" (skipped without a review request, which does not block); a pull request is merged after they pass and the maintainer has reviewed the change.
- [CodeRabbit](https://www.coderabbit.ai/) reviews a pull request when the maintainer asks for it (the comment `@coderabbitai review`), usually for key changes such as file parsing, CI or larger logic changes (settings in `.coderabbit.yaml`). Its comments are suggestions; the maintainer decides which ones to apply.

## Reporting a security problem

Do not open a public issue. Follow `SECURITY.md`.
