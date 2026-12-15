#!/bin/zsh
# Local-only launcher for the prebuilt Trips globe. No network install or API key.
set -eu
cd "${0:A:h}"
if ! command -v node >/dev/null || ! node -e 'const [major,minor]=process.versions.node.split(".").map(Number);process.exit(major>22 || (major===22 && minor>=13) ? 0 : 1)' ; then
  for executable in "$HOME"/.nvm/versions/node/v*/bin/node(NOn) /opt/homebrew/bin/node /usr/local/bin/node; do
    if [[ -x "$executable" ]] && "$executable" -e 'const [major,minor]=process.versions.node.split(".").map(Number);process.exit(major>22 || (major===22 && minor>=13) ? 0 : 1)'; then
      export PATH="${executable:h}:$PATH"
      break
    fi
  done
fi
echo 'Keep this window open to use Trips. Press Control-C to stop.'
exec node --experimental-strip-types explorer/server.mjs --open
