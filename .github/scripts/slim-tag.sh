#!/usr/bin/env bash
# Print a commit that holds only what an installed plugin needs: a child of the release commit given.
# Orca installs every file of the tagged commit, so the version tag goes on this commit, not on main.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
src=$(git rev-parse --verify "${1:?usage: slim-tag.sh <release commit>}^{commit}")
index=$(mktemp -d)
trap 'rm -rf "$index"' EXIT
export GIT_INDEX_FILE="$index/index"

git read-tree "$src"
git ls-files -z -- \
  ':(glob)**/*.test.ts' ':(glob)**/*.test.mjs' \
  .github scripts tsconfig.json .gitignore CODE_OF_CONDUCT.md CONTRIBUTING.md \
  bin/fake-orca.mjs bin/next.d.mts src/node.d.ts src/notes-v081-fixture.ts |
  git update-index --force-remove -z --stdin

tree=$(git write-tree)
git commit-tree "$tree" -p "$src" -m "dist: $(git log -1 --format=%s "$src")"
