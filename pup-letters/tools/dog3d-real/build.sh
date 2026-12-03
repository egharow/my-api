#!/usr/bin/env bash
# Builds ../../dog-3d-real.html: bundles main.js + three.js into one inline script.
# Needs: npm i three@0.187.0 esbuild   (run in any folder, pass it as NODE_DIR)
set -euo pipefail
HERE="$(cd "$(dirname "$0")" && pwd)"
NODE_DIR="${NODE_DIR:-$HERE}"
OUT="$HERE/../../dog-3d-real.html"
NODE_PATH="$NODE_DIR/node_modules" "$NODE_DIR/node_modules/.bin/esbuild" "$HERE/main.js" --bundle --minify --format=iife \
  --outfile="$HERE/.bundle.js" --log-level=warning
python3 - "$HERE/template.html" "$HERE/.bundle.js" "$OUT" <<'PY'
import sys
tpl, js, out = sys.argv[1:]
html = open(tpl).read()
code = open(js).read().replace('</script', '<\\/script')
open(out, 'w').write(html.replace('/*APP*/', code))
PY
rm -f "$HERE/.bundle.js"
echo "built $OUT ($(wc -c < "$OUT") bytes)"
