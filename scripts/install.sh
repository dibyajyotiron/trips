#!/bin/sh
# First installation only. Trips handles later updates in its application menu.
# The public key is pinned here so a modified GitHub release cannot authorize
# its own contents. Review this script before running it.
set -eu
PATH=/usr/bin:/bin:/usr/sbin:/sbin
export PATH
umask 077

repo=https://github.com/dibyajyotiron/trips/releases
public_key='AYLsK50EKVcavG8w882lHTjCcQCWju1wP3LPfejcrm8='
fail() { printf '%s\n' "$*" >&2; exit 1; }
fetch() {
    curl -q --proto '=https' --proto-redir '=https' -fsSL --retry 2 --max-filesize "$3" -o "$2" "$1"
}

# Authenticate before interpreting a filename or URL from the release.
verify_manifest() {
    swift -module-cache-path "$tmp/SwiftCache" - "$public_key" "$1" <<'SWIFT'
import Foundation
import CryptoKit

let directory = URL(fileURLWithPath: CommandLine.arguments[2])
func load(_ file: String) throws -> Data {
    try Data(contentsOf: directory.appendingPathComponent(file))
}
let data = try load("SHA256SUMS")
let encoded = String(decoding: try load("SHA256SUMS.sig"), as: UTF8.self)
guard let bytes = Data(base64Encoded: CommandLine.arguments[1]),
      let key = try? Curve25519.Signing.PublicKey(rawRepresentation: bytes),
      let sig = Data(base64Encoded: encoded.trimmingCharacters(in: .whitespacesAndNewlines)),
      key.isValidSignature(sig, for: data),
      let first = String(data: data, encoding: .utf8)?.components(separatedBy: "\n").first,
      let line = first.wholeMatch(of: try Regex(#"([0-9a-f]{64})  Trips-([0-9]+\.[0-9]+\.[0-9]+)\.zip"#)),
      let digest = line[1].substring, let version = line[2].substring
else {
    FileHandle.standardError.write(Data("Trips release verification failed.\n".utf8))
    exit(1)
}
print(version, digest)
SWIFT
}

main() {
    [ "$(uname -s)" = Darwin ] && [ "$(uname -m)" = arm64 ] &&
        [ "$(sw_vers -productVersion | cut -d. -f1)" -ge 14 ] ||
        fail 'Trips requires macOS 14 or later on Apple silicon.'
    xcrun --find swift >/dev/null 2>&1 ||
        fail 'Install Apple Command Line Tools with xcode-select --install to verify Trips.'
    if [ "$#" -eq 2 ] && [ "$1" = --verify-only ]; then
        # The release builder and offline reviewers use the exact same checks.
        source_dir="$2"
        tmp="$(mktemp -d "${TMPDIR:-/tmp}/trips-verify.XXXXXXXX")"
    else
        [ "$#" -eq 0 ] || fail 'Usage: install.sh [--verify-only release-directory]'
        [ "$(id -u)" != 0 ] || fail 'Please run as your own user without sudo.'
        target="$HOME/Applications/Trips.app"
        if [ -e "$target" ] || [ -L "$target" ]; then
            fail "Trips already exists at $target. Use Trips → Check for Updates… or move the old copy first."
        fi
        mkdir -p "$HOME/Applications"
        tmp="$(mktemp -d "$HOME/Applications/.trips-install.XXXXXXXX")"
        source_dir="$tmp"
    fi
    trap 'rm -rf "$tmp"' EXIT
    trap 'exit 1' HUP INT TERM

    if [ "$#" -eq 0 ]; then
        printf '%s\n' 'Checking the latest signed Trips release…'
        fetch "$repo/latest/download/SHA256SUMS" "$tmp/SHA256SUMS" 16384
        fetch "$repo/latest/download/SHA256SUMS.sig" "$tmp/SHA256SUMS.sig" 1024
    fi
    manifest="$(verify_manifest "$source_dir")" || fail 'Cannot authenticate Trips. Nothing installed.'
    version="${manifest%% *}"
    digest="${manifest#* }"
    archive="Trips-$version.zip"
    if [ "$#" -eq 0 ]; then
        printf 'Downloading Trips %s…\n' "$version"
        fetch "$repo/download/v$version/$archive" "$source_dir/$archive" 1073741824
    fi
    hash="$(shasum -a 256 "$source_dir/$archive")"
    [ "${hash%% *}" = "$digest" ] || fail 'The Trips archive checksum does not match the signed release.'
    if [ "$#" -ne 0 ]; then
        # The offline check covers the complete release, including any DMG.
        (cd "$source_dir" && shasum -a 256 -c SHA256SUMS) ||
            fail 'A release asset is missing or changed.'
    fi
    ditto -x -k "$source_dir/$archive" "$tmp/payload"
    app="$tmp/payload/Trips.app"
    info="$app/Contents/Info.plist"
    [ -d "$app" ] && [ ! -L "$app" ] && [ -x "$app/Contents/MacOS/Trips" ] &&
        [ "$(plutil -extract CFBundleIdentifier raw "$info")" = local.trips.explorer ] &&
        [ "$(plutil -extract CFBundleShortVersionString raw "$info")" = "$version" ] &&
        [ "$(plutil -extract SUPublicEDKey raw "$info")" = "$public_key" ] ||
        fail 'Downloaded app does not match the expected Trips release.'
    codesign --verify --strict --deep "$app"
    printf 'Verified Trips %s.\n' "$version"
    [ "$#" -eq 0 ] || return 0
    mv -n "$app" "$HOME/Applications/"
    [ ! -e "$app" ] || fail 'A copy of Trips appeared during installation. Nothing replaced.'
    printf 'Open %s in Finder. Future updates are available from Trips → Check for Updates…\n' "$target"
}

# A truncated download of this script cannot start the installer.
main "$@"
