# Trips on macOS

## Run and test

Use an Apple silicon Mac running macOS Sonoma or later, with Apple Command Line Tools, npm and a current Node 22 or later. From the repository root, run the following in Terminal.

```sh
npm --prefix explorer/ui ci --ignore-scripts
npm run build:explore
npm test
export TRIPS_BUILD_DIR="$(mktemp -d /tmp/trips-build.XXXXXXXX)"
bash scripts/build-release.sh
node mac/tests/packaged-service.mjs "$TRIPS_BUILD_DIR/Trips.app"
```

The build script downloads pinned Apple silicon Node and Sparkle archives, verifies their SHA-256 digests, compiles Swift and runs the native tests. The local service test launches the packaged runtime on a temporary port using random synthetic credentials and an empty data folder. It checks the desktop cookie boundary and shuts the service down. It does not sign in to ChatGPT or request flight prices.

For development with an existing standalone Apple silicon Node distribution, use `bash mac/build.sh` after rebuilding the UI. Set `TRIPS_NODE_BINARY` and `TRIPS_NODE_LICENSE` if the binary and license are elsewhere. Only system-linked Node builds with their corresponding license can be bundled. Use a private, unsynced build directory. Sync services can add Finder metadata that breaks strict code verification.

## Runtime

The Swift host owns the main window, Apple Maps, Keychain access, encrypted profile vault and Sparkle updater. The bundled Node process owns the loopback server, OAuth callbacks, research and pricing. The host passes initial settings over standard input and closes the pipe on exit. The WebView uses an ephemeral store. A temporary migration view can access the previous desktop storage only at its original port.

If the app cannot unlock the vault, check Keychain access and close any older instance. Avoid deleting your encrypted files to work around a startup error. See [security and privacy](../SECURITY.md).

## Publish an update

This procedure is for the release maintainer. A fork needs its own bundle identifier, feed URL, release repository and signing key. Replace the pinned public key in the app and installer together. Never sign a fork with the production key.

1. Increase both version fields in [Info.plist](Info.plist). Use a strictly increasing integer build number. Update the package version and release notes.
2. Run the build and tests above from a reviewed clean checkout. Check the release against a previous app on a test Mac.
3. Use a dedicated Sparkle signing identity in Keychain under `local.trips.explorer.release`, or supply its 32-byte Ed25519 seed as one base64 line from a secure secret store over standard input with `TRIPS_SIGNING_STDIN=1`. The key must match the installed public key. Do not put a key in Git, shell arguments, environment variables or an issue.
4. Generate and verify the release. Publish all five assets in the same release. The ZIP is Sparkle’s download payload. Users can install the disk image once and stay in the app for later updates.

```sh
version=$(plutil -extract CFBundleShortVersionString raw mac/Info.plist)
release="$TRIPS_BUILD_DIR/release"
bash scripts/release.sh "$TRIPS_BUILD_DIR/Trips.app" "$release" "$TRIPS_BUILD_DIR/Trips.dmg"
/bin/sh scripts/install.sh --verify-only "$release"
gh release create "v$version" "$release"/* --draft --target "$(git rev-parse HEAD)" --title "Trips $version" --notes-file release-notes.md
```

Review the draft and asset checksums, publish as the latest stable release, then verify the public [appcast](https://github.com/dibyajyotiron/trips/releases/latest/download/appcast.xml) and check for updates from the previous build. Do not edit the XML or replace individual files after signing. Publish a higher build for corrections. The installer and updater are pinned to the same public key. Securely back up the private key before distribution. Losing it blocks future updates to existing installations.
