#!/bin/bash
# Build Solo.app.   ./build.sh          -> dist.noindex/mac-arm64/Solo.app
#                   ./build.sh install  -> also copy to /Applications and open it
#                   ./build.sh dev      -> run from source
#                   ./build.sh smoke    -> test the AI engine against your local Ollama (no window)
#                   ./build.sh dmg      -> also make a .dmg for a GitHub release
#                   ./build.sh cloud    -> deploy the cloud server (server/) to Cloudflare
set -euo pipefail
cd "$(dirname "$0")"

[ -d node_modules ] || npm install

case "${1:-}" in
  cloud) cd server && exec npx wrangler deploy ;;
  dev)   exec npx electron . "${@:2}" ;;
  smoke) exec node tools/smoke.js "${@:2}" ;;
esac

mkdir -p build
swift tools/make-icon.swift build/icon.iconset src/assets
iconutil -c icns build/icon.iconset -o build/icon.icns

rm -rf dist.noindex   # .noindex keeps Spotlight from listing a second Solo
npx electron-builder --mac dir --arm64
APP="dist.noindex/mac-arm64/Solo.app"
codesign --force --deep --sign - "$APP"
echo "Built $APP"

if [ "${1:-}" = "install" ]; then
  osascript -e 'quit app "Solo"' 2>/dev/null || true
  sleep 1
  rm -rf /Applications/Solo.app
  cp -R "$APP" /Applications/
  open /Applications/Solo.app
  echo "Installed /Applications/Solo.app"
fi

if [ "${1:-}" = "dmg" ]; then
  VER=$(node -p "require('./package.json').version")
  DMG="dist.noindex/Solo-$VER-arm64.dmg"
  rm -f "$DMG"
  hdiutil create -volname Solo -srcfolder "$APP" -ov -format UDZO "$DMG" >/dev/null
  echo "Built $DMG"
fi
