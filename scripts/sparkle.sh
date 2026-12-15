#!/bin/bash
# Unpack one verified copy of Sparkle into a new directory. Build and release
# each use a private extraction, even when reusing a previously downloaded tar.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd -P)"
version=2.11.0
sha=34940e60a4f8a0b1c3bcbb8a6ecc15a0708b55d0b667e9a3bfc732df354bb89e
cache="${TRIPS_SPARKLE_CACHE:-$root/../work/sparkle}"
dest="${1:-$cache/$version}"
name="Sparkle-$version.tar.xz"
mkdir -p "$cache"
mkdir "$dest"
tmp="$(mktemp -d "$cache/.fetch.XXXXXXXX")"
trap 'rm -rf "$tmp"' EXIT
if [[ -f "$cache/$name" ]]; then
    cp -X "$cache/$name" "$tmp/$name"
else
    curl -q --proto '=https' --proto-redir '=https' -fsSL --retry 2 \
        "https://github.com/sparkle-project/Sparkle/releases/download/$version/$name" \
        -o "$tmp/$name"
fi
if ! (cd "$tmp" && printf '%s  %s\n' "$sha" "$name" | shasum -a 256 -c -); then
    echo "Invalid Sparkle archive. Check the source and cache at $cache." >&2
    exit 1
fi
tar -xJf "$tmp/$name" -C "$dest" ./Sparkle.framework ./LICENSE ./bin
if [[ ! -e "$cache/$name" ]]; then mv -n "$tmp/$name" "$cache/$name"; fi
echo "Sparkle $version ready in $dest"
