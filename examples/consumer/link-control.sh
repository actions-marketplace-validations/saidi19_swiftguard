#!/bin/bash
# Both locally made ZIPs must pass inspection. Only one can supply sg_value.
set -euo pipefail
here="$(cd "$(dirname "$0")" && pwd)"
work="$(mktemp -d "${TMPDIR:-/tmp}/swiftguard-link.XXXXXXXX")"
trap 'rm -rf "$work"' EXIT
for symbol in sg_value sg_other_value; do
  mkdir -p "$work/$symbol"/{Headers,Sources/Probe}
  cd "$work/$symbol"
  echo 'int sg_value(void);' > Headers/Demo.h
  echo 'module Demo { header "Demo.h" export * }' > Headers/module.modulemap
  echo "int $symbol(void) { return 42; }" > Demo.c
  xcrun --sdk macosx clang -mmacosx-version-min=13.0 -c Demo.c -o Demo.o
  xcrun libtool -static -o libDemo.a Demo.o
  xcodebuild -create-xcframework -library libDemo.a -headers Headers -output Demo.xcframework
  ditto -c -k --keepParent Demo.xcframework Demo.zip
  pin="$(swift package compute-checksum Demo.zip)"
  printf '.binaryTarget(name: "Demo", url: "https://example.org/Demo.zip", checksum: "%s")\n' "$pin" > Declaration.swift
  node "$here/../../bin/swiftguard.mjs" Declaration.swift --target Demo --archive Demo.zip

  # Build from a fresh copy of the ZIP created above, never from user input.
  ditto -x -k Demo.zip Unpacked
  cat > Package.swift <<'SWIFT'
// swift-tools-version: 5.10
import PackageDescription
let package = Package(name: "Probe", platforms: [.macOS(.v13)], targets: [
    .binaryTarget(name: "Demo", path: "Unpacked/Demo.xcframework"),
    .executableTarget(name: "Probe", dependencies: ["Demo"])
])
SWIFT
  printf 'import Demo\nprint(sg_value())\n' > Sources/Probe/main.swift
  if swift build --disable-keychain --disable-netrc --scratch-path "$PWD/scratch" \
      --cache-path "$PWD/cache" --product Probe > build.log 2>&1; then
    test "$symbol" = sg_value
    echo "Linked with sg_value present."
  else
    if [[ "$symbol" != sg_other_value ]] || ! grep -q 'Undefined symbols' build.log || ! grep -q '_sg_value' build.log; then
      cat build.log >&2
      exit 1
    fi
    echo "Confirmed the expected link failure for missing _sg_value."
  fi
done
