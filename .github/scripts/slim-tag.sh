#!/usr/bin/env bash
# Print a commit that holds only what an installed plugin needs: a child of the release commit given.
# Orca installs every file of the tagged commit, so the version tag goes on this commit, not on main.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
tree_only=false
if [ "${1:-}" = "--tree" ]; then
  tree_only=true
  shift
fi
src=$(git rev-parse --verify "${1:?usage: slim-tag.sh [--tree] <release commit>}^{commit}")
index=$(mktemp -d)
trap 'rm -rf "$index"' EXIT
export GIT_INDEX_FILE="$index/index"

git read-tree "$src"
git ls-files -z -- \
  ':(glob)**/*.test.ts' ':(glob)**/*.test.mjs' \
  ':(glob)src/ui/**/*.ts' ':(glob)src/ui/styles/**' src/ui/app.css \
  .github scripts tsconfig.json .gitignore CODE_OF_CONDUCT.md CONTRIBUTING.md \
  bin/fake-orca.mjs bin/next.d.mts src/node.d.ts |
  git update-index --force-remove -z --stdin

# Guard against accidentally shipping scratch/tool dirs, archives, or excessive file counts.
bad=$(git ls-files -- \
  ':(glob)**/*.zip' ':(glob)**/*.tar.gz' ':(glob)**/*.tgz' \
  .scratch .claude .impeccable .kanso)
if [ -n "$bad" ]; then
  echo "slim-tag.sh: unexpected files in slim tree:" >&2
  echo "$bad" >&2
  exit 1
fi
count=$(git ls-files | wc -l | tr -d ' ')
if [ "$count" -ge 200 ]; then
  echo "slim-tag.sh: slim tree has $count files (limit: < 200)" >&2
  exit 1
fi

tree=$(git write-tree)
if [ "$tree_only" = true ]; then
  printf '%s\n' "$tree"
  exit 0
fi
git commit-tree "$tree" -p "$src" -m "dist: $(git log -1 --format=%s "$src")"
