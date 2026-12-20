#!/usr/bin/env bash
# Bundles the panel and board pages: Orca fetches and compiles each module on its own, so one file opens far sooner.
# build.sh writes src/ui/*.bundle.js (committed); build.sh watch rebuilds on every save; build.sh <dir> writes there.
set -euo pipefail
cd "$(dirname "$0")/../.."
out=${1:-src/ui}
watch=()
if [ "$out" = watch ]; then out=src/ui watch=(--watch); fi
# Not minified, so a change to the bundle can still be read.
npx -y esbuild@0.25.10 src/ui/panel.ts src/ui/board.ts --bundle --format=esm "--outdir=$out" '--entry-names=[name].bundle' --log-level=warning ${watch[@]+"${watch[@]}"}
