#!/usr/bin/env bash
# usage: WORK=<dir> run.sh <variant> [tsconfig]   -> the test log on stdout
# WORK holds node_modules (@vscode/test-web), .vscode-test-web (the build), and the generated ext/.
set -u
here="$(cd "$(dirname "$0")" && pwd)"
: "${WORK:?set WORK to the install directory}"
: "${COMMIT:?set COMMIT to the VS Code web build commit}"
node "$here/make-ext.mjs" "$@" >&2
cd "$WORK"
export PLAYWRIGHT_BROWSERS_PATH="${PLAYWRIGHT_BROWSERS_PATH:-/opt/pw-browsers}"
timeout 220 npx @vscode/test-web --browserType=chromium --headless --coi --verbose --printServerLog \
  --commit="$COMMIT" --quality=stable \
  --extensionDevelopmentPath="$WORK/ext" --extensionTestsPath="$WORK/ext/test/index.js" \
  "$WORK/folder" 2>&1
echo "exit $?"
