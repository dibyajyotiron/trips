#!/bin/bash
# Bundle the official, pinned Apple silicon runtime. This script never signs
# with the update key, publishes, installs, or launches Trips.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd -P)"
cd "$root"
out="${TRIPS_BUILD_DIR:-$root/../work/mac}"
mkdir -p "$out"
out="$(cd "$out" && pwd -P)"
dist=node-v22.24.0-darwin-arm64
sha=3c50870c74752340f1413be9b5005f1b1d71dbbe8e1a890a9425568614a75b5b
tmp="$(mktemp -d "$out/.runtime.XXXXXXXX")"
trap 'rm -rf "$tmp"' EXIT
if [[ -n "${TRIPS_NODE_ARCHIVE:-}" ]]; then
    cp -X "$TRIPS_NODE_ARCHIVE" "$tmp/$dist.tar.gz"
else
    curl -q --proto '=https' --proto-redir '=https' -fsSL --retry 2 \
        "https://nodejs.org/dist/v22.24.0/$dist.tar.gz" -o "$tmp/$dist.tar.gz"
fi
(
  cd "$tmp"
  printf '%s  %s\n' "$sha" "$dist.tar.gz" | shasum -a 256 -c -
  tar -xzf "$dist.tar.gz" "$dist/bin/node" "$dist/LICENSE"
  codesign --verify --strict "$dist/bin/node"
)
export TRIPS_NODE_BINARY="$tmp/$dist/bin/node"
export TRIPS_NODE_LICENSE="$tmp/$dist/LICENSE"
export PATH="$tmp/$dist/bin:$PATH"
npm run build:explore
TRIPS_BUILD_DIR="$out" bash mac/build.sh
bash scripts/disk-image.sh "$out/Trips.app" "$out/Trips.dmg"
