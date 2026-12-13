# Check the release a consumer will install

An SDK can have a correct SHA-256 and a nonempty binary for every declared slice, yet omit a function its headers promise. Use a consumer that calls a real SDK symbol on each supported platform. Keep this build separate from SwiftGuard’s archive inspection.

## From the final ZIP to the consumer

1. Finish signing and packaging. Put one XCFramework at the ZIP root. Compute the checksum from the final ZIP and put it in the release candidate’s `Package.swift`.

   ```sh
   swift package compute-checksum dist/Kit.xcframework.zip
   swiftguard Package.swift --target Kit --archive dist/Kit.xcframework.zip
   ```

2. Upload that same file. Rezipping or signing again can change its bytes. Keep the release URL in the manifest version-specific.
3. Once the final URL is public, run the following on the candidate manifest. For a public GitHub release ZIP this downloads the file without credentials. It allows up to three HTTPS redirects to GitHub's release asset hosts. A size, transfer or network error fails the check. A different checksum stops inspection before the ZIP is parsed.

   ```sh
   swiftguard Package.swift --target Kit --verify-hosted
   ```

4. Build an independent consumer from a fresh checkout. Pin the candidate by commit. Use fresh scratch and cache directories, and compare the resolved dependency's manifest with the one checked in step 3. Import the SDK and reference a real symbol. Repeat for the platforms and architectures you support. Add runtime tests separately.

**Timing matters.** If the asset can be public before the package tag, run steps 3 and 4 before tagging. A [draft GitHub release](https://docs.github.com/en/rest/releases/releases#list-releases) is not a public download test. If publication creates the tag and exposes the asset together, check the final local ZIP first and run the public checks immediately after publication. A 404 alone cannot establish a wrong checksum. For other hosts, fetch the exact URL using your own trusted download process, then use `--archive` on that copy.

## Run the pinned macOS example

On a Mac with Xcode, Swift 5.10 or newer, Node.js 22+ and Python 3.9+, run these commands from the repository root.

```sh
bash examples/consumer/verify.sh
bash examples/consumer/link-control.sh
```

The [first script](../examples/consumer/verify.sh) checks a reviewed [Simperium v1.9.2 manifest](https://github.com/Simperium/simperium-ios/blob/50a3a39811f3cbcbece755eee259fa72bc424e95/Package.swift) pinned by commit and file hash. SwiftGuard verifies its hosted ZIP. SwiftPM independently resolves the same revision and downloads the binary again for the [consumer](../examples/consumer/Package.swift). A byte comparison checks both manifest copies. `otool -L` confirms that the resulting executable links the framework. The test does not launch it.

The [second script](../examples/consumer/link-control.sh) builds two small local libraries. Both have the same header, a real macOS slice and their own correct ZIP checksums. Only one implements `sg_value`. The script expects both inspections to pass and checks for the missing symbol when linking the second consumer. It fails if both builds succeed or if the expected symbol diagnostic is missing.

The [manual workflow](../.github/workflows/consumer.yml) runs these checks on macOS from the default branch. SwiftPM evaluates Swift manifests and can run build tools. Only build dependencies you have reviewed. The workflow accepts no user-supplied repositories or shell commands. For your own SDK, adapt the pinned dependency, manifest pin, target, symbol and expected library reference together. For static libraries, verify a real call links instead of looking for a dynamic library in `otool -L`.

## What the ZIP check enforces

- [Apple’s packaging guidance](https://developer.apple.com/documentation/xcode/distributing-binary-frameworks-as-swift-packages) puts the XCFramework at the root. SwiftGuard reports a nested bundle as a packaging error. Some versions of [SwiftPM can strip a single enclosing directory](https://github.com/swiftlang/swift-package-manager/blob/e9609fef9f394d0cf0dfa1093f783ce4690bd04e/Sources/Workspace/Workspace%2BBinaryArtifacts.swift#L1035-L1065). A packaging error does not predict the outcome of every toolchain.
- A slice listed in `AvailableLibraries` must have a nonempty regular binary. A folder with the right name is insufficient.
- For a [versioned macOS framework](https://developer.apple.com/library/archive/documentation/MacOSX/Conceptual/BPFrameworks/Concepts/FrameworkAnatomy.html), SwiftGuard recognizes `Kit.framework/Kit → Versions/Current/Kit` and `Versions/Current → A`. It reads the two link values inside the ZIP and checks the actual `Versions/A/Kit` entry. A conflicting declared version or a broken link fails. No arbitrary symlink chain is followed. Passing this check does not validate every resource link or CPU architecture.

This example grew out of a [Swift Forums discussion](https://forums.swift.org/t/how-do-you-check-a-swiftpm-binary-archive-before-tagging-a-release/91650/2) about checking the archive and the consumer separately.
