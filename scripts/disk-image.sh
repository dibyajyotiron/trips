#!/bin/bash
# Reproducible layout without mounting a writable image or using Finder.
set -euo pipefail
export PATH=/usr/bin:/bin:/usr/sbin:/sbin
[[ $# == 2 && -d "$1" && ! -L "$1" && "$2" == *.dmg && ! -e "$2" ]] || {
    echo 'Usage: scripts/disk-image.sh Trips.app new-image.dmg' >&2
    exit 1
}
tmp="$(mktemp -d "${TMPDIR:-/tmp}/trips-image.XXXXXXXX")"
trap 'rm -rf "$tmp"' EXIT
mkdir "$tmp/stage"
cp -RX "$1" "$tmp/stage/Trips.app"
codesign --verify --deep --strict "$tmp/stage/Trips.app"
ln -s /Applications "$tmp/stage/Applications"
hdiutil makehybrid -hfs -hfs-volume-name Trips -o "$tmp/layout.dmg" "$tmp/stage"
hdiutil convert "$tmp/layout.dmg" -format UDZO -o "$2"
hdiutil verify "$2"
