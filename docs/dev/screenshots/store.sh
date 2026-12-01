#!/bin/sh
# Rebuilds images/cover.png (1600x1000) and images/screenshot-{tree,scope}.png (1920x1200), the cover and screenshots that
# orca-plugin.json gives the Orca plugin page. Composes docs/screenshot.png and docs/screenshot-scope.png (run shoot.sh first
# if the panel changed). Dev only. Needs Google Chrome. Open every PNG before committing it.
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
OUT="$HERE/../../../images"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
mkdir -p "$OUT"
shoot() { # <view> <out> <width> <height>
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --allow-file-access-from-files --force-device-scale-factor=1 \
    --window-size="$3,$4" --virtual-time-budget=3000 --screenshot="$2" "file://$HERE/store.html#$1" >/dev/null 2>&1
}
shoot cover "$OUT/cover.png" 1600 1000
shoot tree "$OUT/screenshot-tree.png" 1920 1200
shoot scope "$OUT/screenshot-scope.png" 1920 1200
