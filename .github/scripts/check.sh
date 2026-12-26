#!/usr/bin/env bash
# Every check a change has to pass: types, manifest, unit tests and the catalog release entry.
set -euo pipefail

cd "$(dirname "$0")/../.."

fresh=""
chrome_log=""
chrome=""
cleanup() {
  local rc=$?
  if [ -n "$chrome" ] && kill -0 "$chrome" 2>/dev/null; then
    kill "$chrome" 2>/dev/null || true
    wait "$chrome" 2>/dev/null || true
  fi
  if [ -n "$fresh" ]; then rm -rf "$fresh"; fi
  if [ -n "$chrome_log" ]; then rm -f "$chrome_log"; fi
  return "$rc"
}
trap cleanup EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

orca plugin types .
npx -y -p typescript@7.0.2 tsc -p . --noEmit
orca plugin validate .

# The pages run the committed bundles and minified CSS, so they must match what the sources build to.
fresh=$(mktemp -d)
"${BASH:-bash}" .github/scripts/build.sh "$fresh"
for page in panel board; do
  cmp -s "$fresh/$page.bundle.js" "src/ui/$page.bundle.js" || { echo "src/ui/$page.bundle.js is out of date: run bash .github/scripts/build.sh" >&2; exit 1; }
done
cmp -s "$fresh/app.bundle.css" "src/ui/app.bundle.css" || { echo "src/ui/app.bundle.css is out of date: run bash .github/scripts/build.sh" >&2; exit 1; }
diff -qr "$fresh/chunks" "src/ui/chunks" >/dev/null || { echo "src/ui/chunks is out of date: run bash .github/scripts/build.sh" >&2; exit 1; }
rm -rf "$fresh"
fresh=""

# The unit tests and the headless Chrome checks of the panel and board run side by side; either one failing fails this.
chrome_log=$(mktemp)
node .github/art/demo/check.mjs >"$chrome_log" 2>&1 &
chrome=$!
unit=0
orca plugin test . || unit=$?
panel=0
wait "$chrome" || panel=$?
chrome=""
cat "$chrome_log"
rm -f "$chrome_log"
chrome_log=""
if [ "$unit" != 0 ] || [ "$panel" != 0 ]; then
  echo "Failed: unit tests exit $unit, panel and board checks exit $panel" >&2
  exit 1
fi

orca plugin release-entry . >/dev/null
echo "All checks passed"
