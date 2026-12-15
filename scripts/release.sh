#!/bin/bash
# Prepare a signed set of GitHub release assets. No network publication.
# scripts/release.sh /path/to/Trips.app /path/to/new-dir [/path/to/Trips.dmg]
# Uses the dedicated Sparkle Keychain account by default. In a secure signing
# pipeline TRIPS_SIGNING_STDIN=1 accepts one base64 Ed25519 seed on stdin.
set +x
set -euo pipefail
umask 077
PATH=/usr/bin:/bin:/usr/sbin:/sbin
export PATH LC_ALL=C
die() { echo "$*" >&2; exit 1; }
[[ $# == 2 || $# == 3 ]] || die "Usage: $0 Trips.app new-output-directory [Trips.dmg]"
root="$(cd "$(dirname "$0")/.." && pwd -P)"
app="$1"
out="$2"
repo=https://github.com/dibyajyotiron/trips
account=local.trips.explorer.release
[[ -d "$app" && ! -L "$app" && "$(basename "$app")" == Trips.app ]] || die "Expected a built Trips.app"
[[ ! -e "$out" && ! -L "$out" ]] || die "Choose a new release directory"
[[ $# == 2 || ( -f "$3" && ! -L "$3" ) ]] || die "Expected a DMG file"

# Never export or pass a private key on a command line. The shell builtin
# writes it into a pipe, and only sign_update receives the private bytes.
unset trips_seed
if [[ "${TRIPS_SIGNING_STDIN:-0}" == 1 ]]; then
    [[ ! -t 0 ]] || die 'Pipe the seed from a secure secret store.'
    IFS= read -r trips_seed || [[ -n "$trips_seed" ]]
    [[ "$trips_seed" =~ ^[a-zA-Z0-9+/]{43}=$ ]] || die 'Expected one base64-encoded 32-byte Ed25519 seed.'
fi
sign() {
    if [[ -n "${trips_seed:-}" ]]; then
        printf '%s\n' "$trips_seed" | "$signer" --ed-key-file - "$@"
    else
        "$signer" --account "$account" "$@"
    fi
}

info="$app/Contents/Info.plist"
field() { plutil -extract "$1" raw "$info"; }
version="$(field CFBundleShortVersionString)"
build="$(field CFBundleVersion)"
minimum="$(field LSMinimumSystemVersion)"
[[ "$version" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ && "$build" =~ ^[1-9][0-9]*$ && "$minimum" =~ ^[0-9]+\.[0-9]+$ ]] ||
    die 'Unexpected app version, build number or macOS requirement.'
[[ "$(field CFBundleIdentifier)" == local.trips.explorer &&
   "$(field SUFeedURL)" == "$repo/releases/latest/download/appcast.xml" &&
   "$(field SUPublicEDKey)" == "$(plutil -extract SUPublicEDKey raw "$root/mac/Info.plist")" &&
   "$(field SURequireSignedFeed)" == true && "$(field SURequireFeedBundleIdentifier)" == true &&
   "$(field SUVerifyUpdateBeforeExtraction)" == true && "$(field SUSignedFeedFailureExpirationInterval)" == 0 &&
   "$(field SUAllowsAutomaticUpdates)" == false && "$(field SUAllowsPackageUpdates)" == false ]] ||
    die 'Wrong app or unsafe Sparkle settings.'
# A synced source folder may have Finder metadata. The extracted archive
# additionally passes strict validation in install.sh before any files ship.
codesign --verify --deep "$app"
mkdir -p "$(dirname "$out")"
temp="$(mktemp -d "$(dirname "$out")/.trips-release.XXXXXXXX")"
temp="$(cd "$temp" && pwd -P)"
trap 'unset trips_seed; rm -rf "$temp"' EXIT
trap 'exit 1' HUP INT TERM
stage="$temp/assets"
mkdir "$stage"
bash "$root/scripts/sparkle.sh" "$temp/sparkle"
signer="$temp/sparkle/bin/sign_update"
if [[ -z "${trips_seed:-}" ]]; then
    [[ "$("$temp/sparkle/bin/generate_keys" --account "$account" -p)" == "$(field SUPublicEDKey)" ]] ||
        die 'This build does not match the release key in Keychain.'
fi

archive="Trips-$version.zip"
(cd "$(dirname "$app")" && zip -qyrX "$stage/$archive" Trips.app)
signature="$(sign -p "$stage/$archive")"
sign --verify "$stage/$archive" "$signature"
bytes="$(stat -f%z "$stage/$archive")"
[[ "$signature" =~ ^[a-zA-Z0-9+/]{86}==$ ]] || die 'Unexpected archive signature.'
cat > "$stage/appcast.xml" <<XML
<?xml version="1.0" encoding="utf-8"?>
<rss version="2.0" xmlns:sparkle="http://www.andymatuschak.org/xml-namespaces/sparkle">
  <channel>
    <title>Trips</title>
    <sparkle:bundleIdentifier>local.trips.explorer</sparkle:bundleIdentifier>
    <item>
      <title>Trips $version</title>
      <link>$repo/releases/tag/v$version</link>
      <pubDate>$(date -u '+%a, %d %b %Y %H:%M:%S +0000')</pubDate>
      <sparkle:version>$build</sparkle:version>
      <sparkle:shortVersionString>$version</sparkle:shortVersionString>
      <sparkle:minimumSystemVersion>$minimum</sparkle:minimumSystemVersion>
      <sparkle:hardwareRequirements>arm64</sparkle:hardwareRequirements>
      <enclosure url="$repo/releases/download/v$version/$archive" length="$bytes"
                 type="application/octet-stream" sparkle:edSignature="$signature"/>
    </item>
  </channel>
</rss>
XML
sign "$stage/appcast.xml"
sign --verify "$stage/appcast.xml"
artifacts=("$archive" appcast.xml)
if [[ $# == 3 ]]; then
    image="Trips-$version.dmg"
    cp -X "$3" "$stage/$image"
    artifacts+=("$image")
fi
(cd "$stage" && shasum -a 256 "${artifacts[@]}" > SHA256SUMS)
sign -p "$stage/SHA256SUMS" > "$stage/SHA256SUMS.sig"
unset trips_seed

# Verify with the public key embedded in the installer, independently of
# the private key used for signing. Wrong key, bad bundle or tampering fails.
TMPDIR=/tmp /bin/sh "$root/scripts/install.sh" --verify-only "$stage"
mv "$stage" "$out"
printf 'Ready for GitHub release v%s (build %s). Upload all files from %s\n' "$version" "$build" "$out"
