#!/usr/bin/env bash
# Bundles the panel and board pages (minified ES modules with shared chunks) and the minified stylesheet.
# build.sh writes src/ui/*.bundle.js, src/ui/chunks/*.js, and src/ui/app.bundle.css (committed);
# build.sh watch rebuilds on every save; build.sh <dir> writes there.
set -euo pipefail
cd "$(dirname "$0")/../.."
out=${1:-src/ui}
watch=()
if [ "$out" = watch ]; then out=src/ui watch=(--watch); fi
rm -rf "$out/chunks"
css_entry="src/ui/app.css"
if [ -f "src/ui/styles/index.css" ]; then css_entry="src/ui/styles/index.css"; fi
if [ "${#watch[@]}" -gt 0 ]; then
  npx -y esbuild@0.25.10 "$css_entry" --bundle --minify "--outfile=$out/app.bundle.css" --log-level=warning --watch &
  css_pid=$!
  trap 'kill "$css_pid" 2>/dev/null || true' EXIT
  npx -y esbuild@0.25.10 src/ui/panel.ts src/ui/board.ts --bundle --minify --splitting --format=esm "--outdir=$out" '--entry-names=[name].bundle' '--chunk-names=chunks/[name]-[hash]' --log-level=warning --watch
else
  npx -y esbuild@0.25.10 src/ui/panel.ts src/ui/board.ts --bundle --minify --splitting --format=esm "--outdir=$out" '--entry-names=[name].bundle' '--chunk-names=chunks/[name]-[hash]' --log-level=warning
  npx -y esbuild@0.25.10 "$css_entry" --bundle --minify "--outfile=$out/app.bundle.css" --log-level=warning
fi
