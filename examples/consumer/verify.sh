#!/bin/bash
# Manual macOS test. Only build the pinned, reviewed package in Package.swift.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d "${TMPDIR:-/tmp}/swiftguard-consumer.XXXXXXXX")"
trap 'rm -rf "$work"' EXIT
cd "$work"
revision=50a3a39811f3cbcbece755eee259fa72bc424e95
manifest_sha=09553cb8190d367404f912fd51f29133b158acdcfb1a6ff56ed08d00c95e11b5
curl -q --fail --silent --show-error --max-time 60 --proto '=https' \
  "https://raw.githubusercontent.com/Simperium/simperium-ios/$revision/Package.swift" \
  -o SDK.swift
printf '%s  SDK.swift\n' "$manifest_sha" | shasum -a 256 -c -
node "$here/../../bin/swiftguard.mjs" SDK.swift --target Simperium --verify-hosted

# SwiftPM independently fetches the binary when it builds the real consumer.
mkdir Consumer
cp -R "$here/Package.swift" "$here/Sources" Consumer/
export GIT_TERMINAL_PROMPT=0
swift build --package-path "$work/Consumer" --product Consumer \
  --scratch-path "$work/scratch" --cache-path "$work/cache" \
  --config-path "$work/config" --security-path "$work/security" \
  --disable-dependency-cache --manifest-cache none --disable-keychain --disable-netrc
cmp SDK.swift "$work/scratch/checkouts/simperium-ios/Package.swift"
binary="$work/scratch/debug/Consumer"
test -x "$binary"
otool -L "$binary" | grep -F 'Simperium.framework/'
echo "Clean macOS consumer linked Simperium at $revision. The executable was not run."
