# Deployment

Status: Active  
Scope: Publishing `dist/` from CI, rollback and one-time repository setup  
Owner: Project maintenance  
Last Reviewed: 2026-12-27  
See also: `docs/README.md`, `.github/workflows/ci.yml`, `.github/workflows/rollback.yml`, `.github/workflows/monitor.yml`, `deploy/wrangler.jsonc`

## 1. Disabled and enabled

Publishing is off until the repository variable `DEPLOY_ENABLED` is set to the exact value `true`. When it is unset or has any other value, the `deploy` job of `.github/workflows/ci.yml` is skipped, nothing is published, and the required `Quality gate` check still reports normally.

With `DEPLOY_ENABLED` set to `true`, a push to `main` or a manual run of the CI workflow on `main` publishes the build that passed `Quality gate`. Pull requests never publish or tag anything.

## 2. One-time owner setup

1. Create the GitHub environment `production` and limit its deployment branches to `main` only. Both publishing jobs use this environment, so no pull request and no other branch can read its secrets.
2. In the hosting account, register the free `workers.dev` subdomain if there is none yet. Without it the address does not resolve, and the deploy job stops because the host cannot be asked.
3. Create an API token for this project alone: one account, only the permission to edit Workers scripts, no zones, and an expiry date. A token with more rights could change other sites of the account.
4. Add `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as secrets of that environment, not of the repository: a repository secret can be read by a workflow on any branch. They are referenced only in the environment of the publishing or rollback step that runs Wrangler.
5. Add the repository variable `PRODUCTION_URL` with the public HTTPS address of the site, without a trailing slash: `https://<worker name>.<subdomain>.workers.dev`, with the name from `deploy/wrangler.jsonc`. The deploy job fails with a message when it is missing. Set it just before the first publication: from then on the monitor checks the address.
6. Leave the repository variable `DEPLOY_ENABLED` unset (or set it to anything other than `true`) until the first deliberate publication. Set it to `true` to turn automatic publishing on, and to any other value to pause it.

The publishing tool and its settings are pinned in `deploy/`; the owner does not edit them per release.

## 3. What a run does

1. "Quality gate" checks and tests the build, then uploads `dist/` with its checksums as an artifact kept for 7 days. After a failed step nothing is uploaded.
2. `deploy` checks that its commit is still the head of `main` and that the artifact is whole and built from that commit.
3. `scripts/compare-release.mjs` asks the site for its `release.json`. Nothing there yet or a higher version of a changed app: publish. The same content: nothing to publish, but every served file is checked again. A changed app without a higher version, or a host that cannot be asked: the job fails.
4. `scripts/run-wrangler.mjs` publishes and prints only the host's version id, because the logs are public.
5. `scripts/check-deployment.mjs` checks that every file is served with its bytes, that the security headers come with pages, files and a missing path, and that plain HTTP leads to HTTPS. A `.dev` address needs no such redirect: browsers open it over HTTPS only, and `workers.dev` offers none.
6. `release` tags the commit `v<version>` and writes the host's version id into the GitHub release. When step 5 fails after a publication, the tag is not made. Run the failed job again first: the host may only have been slow, and a passing check then makes the tag. Once `main` has moved on, a rerun publishes and tags nothing: that version then stays without a tag, its host version id is in the summary of the failed job and in the host's list of versions, where the message is the commit, and the next version is tagged as usual. If it fails again, roll back, or fix the app or its headers and publish that with a higher version.

Only one run waits while another publishes. If the newest run shows a cancelled `deploy` job, run that job again.

### Between releases

`.github/workflows/monitor.yml` checks the site four times a day, once `PRODUCTION_URL` is set. It builds the served commit again and compares every file and the headers. It also fails from 30 days before the date in `public/.well-known/security.txt`. It does not check that this is the newest release, because a restored one is older on purpose.

A failed run is the alarm. GitHub sends it to whoever last changed the schedule, or started the run by hand, if their notification settings allow it. A run fails also when the site changes while it is checked: start it again. GitHub switches schedules off in a public repository after 60 days without activity, and then no alarm comes until the workflow is enabled again.

## 4. Rollback step by step

1. Set `DEPLOY_ENABLED` to anything other than `true` so no push can publish the newer release again. The rollback workflow refuses to run while it is `true`. It also refuses while a CI run on `main` is unfinished, because a run started before the pause can still publish: wait for it or cancel it. A run that cannot be cancelled can be force-cancelled through the GitHub API; the last resort is restoring the version in the account of the host.
2. Copy the host version id and the full 40-character commit hash of the release to restore. Both are in the deploy summary and in that release's GitHub notes.
3. Open Actions, choose the `Rollback` workflow on `main` and run it with those two inputs.
4. The workflow restores that version and checks that the site serves the release of that commit, with the headers that commit asked for.
5. Keep automatic publishing paused until `main` holds a fixed release, and do not run an earlier CI run again in that time: it may still have the old value of `DEPLOY_ENABLED`. Then set `DEPLOY_ENABLED` back to `true` as a separate deliberate step.

## 5. What a rollback cannot undo

- Saved data in the browser's IndexedDB stays as the newer release wrote it. Before a rollback, check that the older release can read it.
- A service worker already installed from the newer release is not removed. It keeps serving the newer release until every window of the site has been closed; then the older release installs as the next update.
- Any external state or user action caused by the newer release is not reversed; the rollback only changes which static files the host serves.

## 6. The release that fixes the problem

It needs a version above the highest one ever published, not only above the restored one. The withdrawn version keeps its tag, so its number cannot name another release.
