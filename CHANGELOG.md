# Changelog

## [0.6.0](https://github.com/saidi19/swiftguard/releases/tag/v0.6.0)

- Warn about AppleDouble files embedded in XCFramework ZIPs. Use `--reject-appledouble` to fail CI.
- Check an extracted XCFramework separately with `--verify-signature` on macOS.
- Verify up to ten explicitly selected public release ZIPs sequentially without GitHub REST requests.
- Match release assets when the manifest URL uses different letter case for the GitHub owner or repository name, as GitHub does. Tags and filenames still have to match exactly.

## [0.5.1](https://github.com/saidi19/swiftguard/releases/tag/v0.5.1) · 2026-12-16

- Verify actual decompressed byte counts against ZIP central directory headers during archive inspection, rejecting forged `file_size` headers that could disguise empty binaries and capping `Info.plist`, symlink, and total expanded reads on real decompressed bytes.
- Preserve actionable Python and timeout diagnostics in `--verify-hosted` instead of masking inspection failures as download errors, accept case-insensitive `Content-Encoding: identity`, and reject malformed `Content-Length` headers before streaming.
- Fix GitHub manifest source links in Action summaries and the web checker when a ref contains `/` (such as `release/v1`).
- Fix a static parser edge case when a top-level `let` constant is followed by a bracketed statement on the next line.
- Accept `https://www.github.com/...` URLs and reordered hash parameters in the web checker, reject empty path segments in refs, and prune stale build assets in `scripts/build-site.mjs`.
- Add cross-platform macOS and Windows test coverage in CI, pass required Windows environment variables to the Python helper, and add `SECURITY.md`, `CODE_OF_CONDUCT.md`, Dependabot, and PR/issue community templates.

## [0.5.0](https://github.com/saidi19/swiftguard/releases/tag/v0.5.0) · 2026-12-13

- Opt into a direct public release ZIP check with `--verify-hosted` or `verify_hosted: true`. It uses the exact manifest URL and verifies the downloaded SHA-256 before structural inspection. Default metadata checks and offline ZIP checks remain separate.
- Recognize conventional versioned macOS framework executable links inside the ZIP, including archives without `BinaryPath`. Detect nested bundles, dangling links and missing binaries.
- Add a separate [macOS consumer build](docs/consumer.md) and a reproducible example of a valid archive failing to link.

## [0.4.1](https://github.com/saidi19/swiftguard/releases/tag/v0.4.1) · 2026-12-13

- Fix a false match when a helper parameter or closure binding has the same name as a top-level constant. A reference inside a brace-delimited block now stays unresolved. Literal strings in those blocks still work.
- Generate a read-only GitHub Actions workflow from a browser check. Choose manual runs or check each release in its own repository.

## [0.4.0](https://github.com/saidi19/swiftguard/releases/tag/v0.4.0) · 2026-12-13

- Catch a package tag that still points to a previous same-repository release even when its SHA-256 agrees. Enable `--require-same-tag` in the CLI, `require_same_tag: true` in the Action or the checkbox in the web checker.
- Show external release tags separately and continue verifying their checksums. Existing checks keep their previous behavior by default.
- Preserve the setting in shared links, summaries and JSON reports.

## [0.3.0](https://github.com/saidi19/swiftguard/releases/tag/v0.3.0) · 2026-12-13

- Check one local XCFramework ZIP against a local manifest with `--archive` and `--target` or the Action's `archive` and `targets` inputs. The offline check uses Python 3.9+ and reports archive structure separately from SHA-256 agreement.
- Check the payload of each declared library slice, including versioned framework executables. A correctly hashed empty bundle fails.
- Share a timestamped summary, a reusable check link or a README badge from the web checker.
- Install the CLI through the project's Homebrew tap.

## [0.2.1](https://github.com/saidi19/swiftguard/releases/tag/v0.2.1) · 2026-12-13

- Check a public package with the [web checker](https://saidi19.github.io/swiftguard/) and save a JSON report. The browser uses the same manifest parser and comparison logic as the CLI.
- Change the Action display name to SwiftGuard – SwiftPM Checksum Checker. Existing workflow paths and CLI commands still work.
- Use UTF-8 decoding and size checks shared by the web, CLI and Action clients.

## [0.2.0](https://github.com/saidi19/swiftguard/releases/tag/v0.2.0) · 2026-12-13

- Select exact binary target names with repeatable `--target` flags or the Action's multiline `targets` input. Missing names produce `UNKNOWN` for each affected ref.
- On a mismatch, see which other uploaded files on the same release match the manifest digest. SwiftGuard still fails the check for the original URL.
- Inspect the release publication and asset creation times in the CLI, JSON and Actions summary when GitHub provides them. These checks reuse the release response.

## [0.1.0](https://github.com/saidi19/swiftguard/releases/tag/v0.1.0) · 2026-12-13

- Check remote SwiftPM binary declarations in a local manifest or at selected GitHub refs.
- Compare exact release URLs and SHA-256 metadata across repositories, with one lookup per release.
- Use the dependency-free CLI, JSON output or a GitHub Action with source links and result counts.
- Report inconclusive checks separately from mismatches and operational failures.

This version supports GitHub Releases and a static subset of Swift. It does not download archives or execute Swift. See [scope and limits](https://github.com/saidi19/swiftguard#scope-and-limits).
