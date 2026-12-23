#!/usr/bin/env bash
# VoiceMode's icon A, the VM seal on ink, as build/fm/icon-mac.icns (which
# fm-variant.js picks up). Run on a Mac from packages/target-electron:
#   build/fm/make-icon.sh
set -euo pipefail
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
swift build/fm/icon.swift build/fm/vm-logo.png "$work/icon-1024.png"
set_=$work/icon.iconset
mkdir "$set_"
for s in 16 32 128 256 512; do
  sips -z $s $s "$work/icon-1024.png" --out "$set_/icon_${s}x${s}.png" >/dev/null
  d=$((s * 2))
  sips -z $d $d "$work/icon-1024.png" --out "$set_/icon_${s}x${s}@2x.png" >/dev/null
done
iconutil -c icns "$set_" -o build/fm/icon-mac.icns
cp "$work/icon-1024.png" build/fm/icon-1024.png
echo "wrote build/fm/icon-mac.icns and icon-1024.png"
