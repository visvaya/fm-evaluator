#!/usr/bin/env bash
# Puts the pinned gitleaks binary in $RUNNER_TEMP. Needs GH_TOKEN.
# Pinned by hand with its checksum from the release's checksums.txt:
# Dependabot does not bump a binary downloaded in a run step.
# Downloaded with the job token and retried: anonymous release downloads
# failed three times during a GitHub incident on 2026-11-08.
set -euo pipefail

GITLEAKS_VERSION=8.30.1
GITLEAKS_SHA256=551f6fc83ea457d62a0d98237cbad105af8d557003051f41f3e7ca7b3f2470eb

archive="$RUNNER_TEMP/gitleaks.tar.gz"
for attempt in 1 2 3; do
  if gh release download "v${GITLEAKS_VERSION}" --repo gitleaks/gitleaks \
    --pattern "gitleaks_${GITLEAKS_VERSION}_linux_x64.tar.gz" \
    --output "$archive" --clobber; then
    break
  fi
  if [ "$attempt" -eq 3 ]; then
    echo "::error::gitleaks download failed after 3 attempts"
    exit 1
  fi
  sleep $((attempt * 15))
done
echo "${GITLEAKS_SHA256}  ${archive}" | sha256sum -c -
tar -xzf "$archive" -C "$RUNNER_TEMP" gitleaks
