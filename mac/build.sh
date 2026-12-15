#!/bin/bash
# Build a local Apple silicon app without opening the app or reading credentials.
# The first build downloads a checksum-pinned Sparkle distribution from GitHub.
set -euo pipefail
root="$(cd "$(dirname "$0")/.." && pwd -P)"
out="${TRIPS_BUILD_DIR:-$root/../work/mac}"
mkdir -p "$out/SwiftCache"
out="$(cd "$out" && pwd -P)"
cd "$root"
staging="$(mktemp -d "$out/.build.XXXXXXXX")"
trap 'rm -rf "$staging"' EXIT
# Delay the .app suffix until signing so File Provider does not attach Finder
# display metadata to the bundle while it is under construction.
app="$staging/Trips"
contents="$app/Contents"
resources="$contents/Resources"
server="$resources/server"
mkdir -p "$contents/MacOS" "$contents/Helpers" "$contents/Frameworks" "$server"/{explorer,public/explore}
bash scripts/sparkle.sh "$staging/sparkle"
cp -X "$staging/sparkle/LICENSE" "$resources/Sparkle-LICENSE.txt"

swift=(xcrun --sdk macosx swiftc -parse-as-library -swift-version 6 -target arm64-apple-macosx14.0 -module-cache-path "$out/SwiftCache")
"${swift[@]}" mac/LocalServer.swift mac/TravelPartners.swift mac/tests/LocalServerTests.swift -o "$staging/policy-checks"
"$staging/policy-checks"
"${swift[@]}" mac/Flyover.swift mac/tests/FlyoverTests.swift -o "$staging/city-checks"
"$staging/city-checks"
"${swift[@]}" mac/Privacy.swift mac/tests/PrivacyTests.swift -o "$staging/privacy-checks"
"$staging/privacy-checks"
"${swift[@]}" mac/Updater.swift mac/tests/UpdaterTests.swift -F "$staging/sparkle" -framework Sparkle \
    -Xlinker -rpath -Xlinker @executable_path/sparkle -o "$staging/updater-checks"
codesign --force --sign - --timestamp=none --options runtime \
    --entitlements mac/AdHoc.entitlements "$staging/updater-checks"
"$staging/updater-checks"
"${swift[@]}" -O mac/LocalServer.swift mac/TravelPartners.swift mac/Flyover.swift mac/Privacy.swift \
    mac/Updater.swift mac/Trips.swift -F "$staging/sparkle" -framework Sparkle \
    -Xlinker -rpath -Xlinker @executable_path/../Frameworks -o "$contents/MacOS/Trips"
cp -X mac/Info.plist "$contents/Info.plist"
if [[ -f mac/Trips.icns ]]; then
    cp -X mac/Trips.icns "$resources/"
else
    plutil -remove CFBundleIconFile "$contents/Info.plist"
fi
plutil -lint "$contents/Info.plist" mac/Node.entitlements mac/AdHoc.entitlements

node_path="${TRIPS_NODE_BINARY:-$(command -v node)}"
license="${TRIPS_NODE_LICENSE:-$(dirname "$node_path")/../LICENSE}"
if [[ ! -x "$node_path" || ! -f "$license" ]]; then
    echo 'A standalone macOS arm64 Node distribution and its LICENSE are required.' >&2
    exit 1
fi
if otool -L "$node_path" | tail -n +2 | grep -Ev '^[[:space:]]+(/usr/lib/|/System/Library/)' ; then
    echo 'Node links to non-system libraries. Use an official standalone arm64 distribution.' >&2
    exit 1
fi
# Copy only the runtime and its license. The installed executable remains unchanged.
cp -X "$node_path" "$contents/Helpers/node"
cp -X "$license" "$resources/Node-LICENSE.txt"
node="$contents/Helpers/node"
codesign --force --sign - --timestamp=none --identifier local.trips.explorer.node \
    --options runtime --entitlements mac/Node.entitlements "$node"
env -i PATH=/usr/bin:/bin "$node" --input-type=module -e '
  if (process.arch !== "arm64" || process.platform !== "darwin") throw Error("Requires Apple silicon Node");
  console.log("Bundled Node " + process.version + " on " + process.arch);
'

# Explicit runtime file types and roots keep generated databases, session mappings,
# build tools, user settings, test fixtures and .env files outside the app.
printf '%s\n' '{"private":true,"type":"module"}' > "$server/package.json"
cp -X mac/desktop-config.mjs "$server/"
cp -X explorer/NOTICES.txt "$resources/"
if [[ -f explorer/ui/images.json ]]; then cp -X explorer/ui/images.json "$resources/"; fi
for module in explorer/*.mjs; do
    [[ "$module" == *.test.mjs || -L "$module" ]] || cp -X "$module" "$server/explorer/"
done
mkdir -p "$server/explorer/ui"
cp -X explorer/ui/{gateways,countries}.mjs "$server/explorer/ui/"
while IFS= read -r -d '' file; do
    case "$file" in
        *.html|*.js|*.css|*.webmanifest|*.svg|*.webp|*.jpg|*.jpeg|*.png|*.ico|*.woff2)
            mkdir -p "$server/$(dirname "$file")"
            cp -X "$file" "$server/$file" ;;
    esac
done < <(find public/explore -type f ! -path '*/.*' -print0)

(
    cd "$server"
    env -i PATH=/usr/bin:/bin "$node" "$root/mac/tests/pipe.test.mjs"
    env -i PATH=/usr/bin:/bin NODE_ENV=production TRIPS_DESKTOP=1 "$node" --experimental-strip-types --input-type=module -e '
      import { readFileSync } from "node:fs";
      for (const name of ["index.html", "trips.js", "trips.css"])
        if (!readFileSync("./public/explore/"+name).length) throw Error("Empty planner asset");
      for (const file of ["server", "research", "siwc", "providers", "pricing", "wego"])
        await import("./explorer/" + file + ".mjs");
      console.log("Verified packaged runtime imports and planner files.");
    '
)
# Copy the framework last. File Provider can add Finder display metadata to
# nested app bundles in a synced build directory while Swift is compiling.
cp -RX "$staging/sparkle/Sparkle.framework" "$contents/Frameworks/"
codesign --force --sign - --timestamp=none --options runtime --verbose=4 \
    --entitlements mac/AdHoc.entitlements "$app"
codesign --verify --strict --deep --verbose=2 "$app"
if [[ -e "$out/Trips.app" ]]; then
    [[ ! -L "$out/Trips.app" && "$(plutil -extract CFBundleIdentifier raw "$out/Trips.app/Contents/Info.plist")" == local.trips.explorer ]] || {
        echo 'An unrelated file already exists at the app output path.' >&2
        exit 1
    }
    mv "$out/Trips.app" "$staging/old.app"
fi
mv "$app" "$out/Trips.app"
# Moving the already strict-verified bundle into a synced folder may cause
# macOS to attach FinderInfo. Check signatures again without rejecting it.
codesign --verify --deep "$out/Trips.app"
echo "Built $out/Trips.app"
