#!/bin/sh
# Rebuilds docs/screenshot.png and docs/screenshot-scope.png: the real panel code in headless Chrome, against the made-up
# data in fixture.ts (no real machine names or addresses). Dev only; the plugin never loads anything in this folder.
# Needs Google Chrome and npx (for esbuild). Open every PNG before committing it.
#
#   ./docs/dev/screenshots/shoot.sh            # both
#   ./docs/dev/screenshots/shoot.sh '<hash>' out.png <height> [scale]   # one page, see entry.ts for the hash
set -eu
HERE="$(cd "$(dirname "$0")" && pwd)"
DOCS="$HERE/../.."
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

mkdir -p "$WORK/dist"
cp "$HERE/page.html" "$WORK/page.html"
(cd "$HERE" && npx --yes esbuild@0.25.0 entry.ts --bundle --format=esm --platform=browser --target=es2022 --tsconfig-raw='{}' --outfile="$WORK/dist/entry.js" --log-level=warning)

shoot() { # <hash> <out> <height> <scale>
  "$CHROME" --headless=new --disable-gpu --hide-scrollbars --allow-file-access-from-files \
    --force-device-scale-factor="$4" --window-size=360,"$3" --virtual-time-budget=4000 \
    --screenshot="$2" "file://$WORK/page.html#$1" >/dev/null 2>&1
}

CLOSED='collapsed=host:env-build-01,host:env-build-02,host:ssh-github-personal'
if [ "$#" -ge 3 ]; then
  shoot "$1" "$2" "$3" "${4:-2}"
else
  shoot "$CLOSED" "$DOCS/screenshot.png" 566 2
  shoot "$CLOSED&act=chip=env-build-01:done" "$DOCS/screenshot-scope.png" 336 2
fi
