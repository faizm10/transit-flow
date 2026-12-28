#!/bin/sh

# Vercel expects exit 0 to skip and exit 1 to build.
# Use the last successful deployment so a docs commit after a failed build
# still deploys any pending site changes.
previous_sha=${VERCEL_GIT_PREVIOUS_SHA:-}
if [ -z "$previous_sha" ]; then
  echo "Building without a previous successful deployment."
  exit 1
fi

repo_root=$(git rev-parse --show-toplevel) || exit 1
previous_commit=$(git -C "$repo_root" rev-parse --verify --end-of-options "$previous_sha^{commit}") || exit 1
current_commit=$(git -C "$repo_root" rev-parse HEAD) || exit 1

# Allow redeploying the same commit, for example after an environment change.
if [ "$previous_commit" = "$current_commit" ]; then
  echo "Building a redeploy of the current commit."
  exit 1
fi

# Some client routes read data under server/. Watch the whole repository and
# exclude only known project docs and the README stats workflow.
if git -C "$repo_root" diff --quiet --no-ext-diff "$previous_commit" "$current_commit" -- . \
  ':(top,exclude)readme.md' \
  ':(top,exclude)CHANGELOG.md' \
  ':(top,exclude)PROJECT.md' \
  ':(top,exclude)docs/**' \
  ':(top,exclude).github/workflows/update-readme-stats.yml'; then
  echo "Skipping Vercel build because site files match the last successful deployment."
  exit 0
fi

echo "Building because deployment inputs changed or could not be compared."
exit 1
