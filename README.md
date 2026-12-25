# ![SwiftGuard · SwiftPM binary checksums](https://raw.githubusercontent.com/saidi19/swiftguard/main/docs/swiftguard.svg)

[![npm](https://img.shields.io/npm/v/@saidi19/swiftguard)](https://www.npmjs.com/package/@saidi19/swiftguard) [![npm downloads](https://img.shields.io/npm/dm/@saidi19/swiftguard)](https://www.npmjs.com/package/@saidi19/swiftguard) [![CI](https://github.com/saidi19/swiftguard/actions/workflows/ci.yml/badge.svg)](https://github.com/saidi19/swiftguard/actions/workflows/ci.yml) [![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/saidi19/swiftguard/badge)](https://scorecard.dev/viewer/?uri=github.com/saidi19/swiftguard)

**[Try the LiveKit demo](https://saidi19.github.io/swiftguard/#repo=livekit%2Fclient-sdk-swift-xcframework&ref=2.20.1)** · [Check your package](https://saidi19.github.io/swiftguard/) · [Install from npm](https://www.npmjs.com/package/@saidi19/swiftguard) · [Download the CLI](https://github.com/saidi19/swiftguard/releases/latest) · [MIT](LICENSE)

A cached ZIP can hide a broken Swift package until someone tries a clean build. **SwiftGuard** checks the SHA-256 in `Package.swift` against the digest GitHub reports for the exact release file.

- **After publishing**, check one or more tags, even when the ZIPs live in another repository. The online check reads metadata without downloading binaries or executing Swift.
- **Before publishing**, [inspect a local XCFramework ZIP](#inspect-a-local-xcframework-zip-before-release) for a wrong checksum, missing files or empty binaries.
- **Before relying on a release**, [verify the hosted ZIP](#verify-the-hosted-zip) and [build a clean consumer](docs/consumer.md). A valid archive can still fail to link.

[Compare a local ZIP in the browser](https://saidi19.github.io/swiftguard/#local) · [Troubleshoot a checksum mismatch](https://saidi19.github.io/swiftguard/checksum-mismatch.html) · [Missing digest](https://saidi19.github.io/swiftguard/missing-digest.html) · [XCFramework ZIP layout](https://saidi19.github.io/swiftguard/xcframework-zip.html)

## Check releases on GitHub Actions

**Generate a workflow for your package.** [Check a public package](https://saidi19.github.io/swiftguard/) and open **Run in GitHub Actions** below the results. Download `swiftguard.yml`, review it and commit it as `.github/workflows/swiftguard.yml`. Start with a manual run or [check each new release](docs/pilot.md#generate-a-workflow-from-a-browser-check).

Add this step to a job with `contents: read` permission. It checks a public Swift package without a checkout. Replace the repository and tag with your own.

```yaml
- uses: saidi19/swiftguard@v0.6.0
  with:
    repository: airbnb/lottie-spm
    refs: '4.6.1'
```

Open the job summary to see each target, its result and a link to the manifest line. The same check in the CLI prints the following result.

```text
MATCH     Lottie  airbnb/lottie-spm@4.6.1/Package.swift:9
          sha256 03d3f3b085da…

SwiftGuard  1 matched · 0 mismatched · 0 unknown · 0 errors
```

To try a full workflow, copy the [manual example](.github/workflows/try-swiftguard.yml) to your default branch and open **Actions → Try SwiftGuard → Run workflow**. It uses the job’s read-only token. Use public inputs for public logs. [Compare two versions](docs/pilot.md) or [schedule a weekly check](#schedule-a-weekly-check).

For a package already checked out in your job, use `manifest` to point to the local file.

```yaml
- uses: saidi19/swiftguard@v0.6.0
  with:
    manifest: ./Package.swift
```

### Require the release tag to match

A new package tag can accidentally point to the previous version’s ZIP **and** its correct checksum. If your release process uses the same tag for the package and its binaries, turn on this extra check.

```yaml
- uses: saidi19/swiftguard@v0.6.0
  with:
    repository: OneSignal/OneSignal-iOS-SDK
    refs: |
      5.9.0
      5.8.1
    require_same_tag: true
```

```sh
swiftguard --repo OneSignal/OneSignal-iOS-SDK --ref 5.9.0 --require-same-tag
```

[Try the tag check in your browser](https://saidi19.github.io/swiftguard/#repo=OneSignal%2FOneSignal-iOS-SDK&ref=5.9.0&sameTag=1). Open **Options** to change the setting. It is off by default.

- Use bare tag names. The checker reads each manifest at `refs/tags/<name>`. It compares the tag to the decoded release tag exactly, including case and the `v` prefix. Keep this setting off for branches, commits, local files or intentionally shared releases.
- A different tag in the same repository returns `MISMATCH` even if the digest agrees or is unavailable. A failed API request remains `ERROR`.
- Dependencies from another repository still get checksum checks. They keep their own release tags. [LiveKit 2.20.1](https://saidi19.github.io/swiftguard/#repo=livekit%2Fclient-sdk-swift-xcframework&ref=2.20.1&sameTag=1) illustrates both cases.
- In this mode a result with a supported URL includes `releaseRepo`, `releaseTag`, `tagCheck` (`MATCH`, `MISMATCH` or `EXTERNAL`) and `digestMatches` (true, false or null when unavailable). The check compares names. A tag can still point at an unintended commit.

### Inputs and outputs

| Input | What to supply |
| --- | --- |
| `repository` | GitHub `owner/repo` containing the manifest. Omit it for a local file. |
| `refs` | One tag, branch or commit per line. Defaults to the remote repository’s default branch. |
| `require_same_tag` | Set to `true` to require matching tags for same-repository binaries. Defaults to `false`. |
| `manifest` | Path to the manifest, relative to the repository root for remote checks. Defaults to `Package.swift`. |
| `targets` | One exact binary target name per line. Omit to check all remote binary declarations. |
| `archive` | Local XCFramework ZIP. Use a local manifest and exactly one target, with no `repository` or `refs`. |
| `verify_hosted` | Download public GitHub release ZIPs with Python 3.9+. Select one to ten targets. |
| `reject_appledouble` | 0.6.0 · Fail archive checks when embedded AppleDouble files are found. Defaults to warning only. |
| `verify_signature` | 0.6.0 · Provide an extracted XCFramework directory on macOS. Use this input alone. |
| `token` | Defaults to the GitHub token for the job. It needs read access to the repositories you check. |

The Action sets `match`, `mismatch`, `unknown` and `error` to the corresponding counts. The `code` output matches the [CLI exit code](#read-a-result).

## Try it

[Open the LiveKit example](https://saidi19.github.io/swiftguard/#repo=livekit%2Fclient-sdk-swift-xcframework&ref=2.20.1) and select **Check package**. That tag references three binaries in three repositories. Expand a result to compare the two SHA-256 values. The browser reads public GitHub metadata directly, so anonymous API limits apply. No login or installation is required.

Use **Copy summary** for a timestamped result with a link. **Copy check link** and **Copy README badge** share the repository, revision, path and selected target. Visitors review the settings and run a fresh check. The badge links to the checker and makes no claim about build status. Save JSON to retain the full original result.

[![Check SwiftPM checksums](https://saidi19.github.io/swiftguard/check.svg)](https://saidi19.github.io/swiftguard/#repo=airbnb%2Flottie-spm&ref=4.6.1) Try the Lottie example.

**Run one check without a global install.** This command downloads the published CLI from npm into its cache and checks a public package.

```sh
npx --yes @saidi19/swiftguard --repo airbnb/lottie-spm --ref 4.6.1
```

The CLI runs on Linux, macOS and Windows with Node.js 22 or later. The online check uses only Node.js built-ins. The optional local ZIP check also needs Python 3.9 or newer.

### Install or build from source

Install from [npm](https://www.npmjs.com/package/@saidi19/swiftguard) on Linux, macOS or Windows.

```sh
npm install -g @saidi19/swiftguard
swiftguard --version
```

Install from the project's own Homebrew tap on macOS.

```sh
brew tap saidi19/swiftguard https://github.com/saidi19/swiftguard.git
brew install saidi19/swiftguard/swiftguard
swiftguard --version
```

Run a check from a source checkout.

```sh
git clone --depth 1 --branch v0.6.0 https://github.com/saidi19/swiftguard.git
cd swiftguard
node bin/swiftguard.mjs --repo airbnb/lottie-spm --ref 4.6.1
```

Or install the same CLI from the [release archive](https://github.com/saidi19/swiftguard/releases/tag/v0.6.0).

```sh
npm install -g https://github.com/saidi19/swiftguard/releases/download/v0.6.0/saidi19-swiftguard-0.6.0.tgz
```

Then run checks.

```sh
swiftguard ./Package.swift
swiftguard --repo airbnb/lottie-spm --ref 4.6.1 --json
swiftguard --repo your-org/your-sdk --ref 1.8.0 --ref 1.9.0 SDK/Package.swift
```

With no arguments, SwiftGuard reads `./Package.swift`. With `--repo`, the path is relative to that repository and the default ref is its default branch. Repeat `--ref` to check tags, commits or branches. Set `GITHUB_TOKEN` for higher API limits or private repositories. Use a token with read access to the relevant repositories.

### Check specific targets

Use `--target` to focus on one binary without looking up unrelated releases. Repeat the flag for additional names.

```sh
swiftguard --repo airbnb/lottie-spm --ref 4.6.1 --target Lottie
swiftguard --target Kit --target KitUI ./Package.swift
```

Names are exact and case-sensitive. A missing name yields `UNKNOWN` on that ref. All declarations with a selected name are checked. A filtered pass covers **only the selected targets**. Omit the filter to check every remote declaration.

## Inspect a local XCFramework ZIP before release

Supply one file you already have and the exact name of one remote binary target in a local manifest. This mode runs offline. It works with non-GitHub URLs and with releases whose API response lacks a digest. It cannot tell whether the local file is the one currently on the server.

```sh
swiftguard ./Package.swift --archive dist/Kit.xcframework.zip --target Kit --json
```

After the build and manifest update, use the same check in a workflow where those files already exist. The runner needs Python 3.9+ on PATH.

```yaml
- uses: saidi19/swiftguard@v0.6.0
  with:
    manifest: Package.swift
    targets: Kit
    archive: dist/Kit.xcframework.zip
```

SwiftGuard hashes the exact ZIP, checks entry integrity, reads the single top-level XCFramework's Info.plist and requires a nonempty binary for every declared slice. It supports static libraries, dylibs and frameworks including versioned BinaryPath entries. The ZIP stays compressed on disk. A structural pass cannot establish that the binary links, runs, supports every intended architecture or comes from a trusted publisher.

JSON reports `structure`, `digestMatches` and the local SHA-256 separately. Invalid ZIPs return error code 3 even if the pin matches. A known wrong pin on an otherwise valid archive returns 1. Missing pins and unsupported layouts are inconclusive. Use one local archive per invocation, without repository or refs. Limits are 1 GiB compressed, 2 GiB expanded, 25,000 entries, a 1 MiB plist and 90 seconds per inspection. Only stored and deflated ZIP entries are supported. SwiftGuard reads conventional macOS framework links inside the ZIP without extracting files or following links on disk.

## Check AppleDouble files and signatures

A signed XCFramework can acquire extra files during packaging. In 0.6.0, local and hosted ZIP checks count regular files inside the bundle with a `._` prefix, at least 26 bytes and AppleDouble magic bytes. A sibling `__MACOSX` directory is outside this check. JSON exposes `appleDoubleCount` after successful inspection.

By default a warning preserves a matching result. Add `--reject-appledouble` to fail an otherwise matching archive with exit 3. A warning alone cannot establish whether the signature is valid.

```sh
swiftguard Package.swift --archive dist/Kit.xcframework.zip --target Kit --reject-appledouble
```

On macOS, use a fresh extraction of the same trusted archive for the separate signature check. Preserve versioned symlinks. SwiftGuard never extracts a ZIP or binds an extracted directory to a particular ZIP.

```sh
swiftguard --verify-signature dist/Kit.xcframework --json
```

This command uses `/usr/bin/codesign --verify --deep --strict`. A pass means `signature: VERIFIED` (exit 0). Even an ad hoc signature can pass. Verify publisher identity and build compatibility separately. A failed check (exit 3) can reflect missing signatures, changed files or restricted local trust services. Other operating systems report `NOT_CHECKED` and exit 2.

## Verify the hosted ZIP

Run this on the exact local manifest you plan to tag once its public ZIP URL is accessible. SwiftGuard downloads the bytes directly from the GitHub release URL without using the GitHub REST API or sending a token. This is an opt-in CLI and Action feature. The browser still checks metadata.

```sh
swiftguard Package.swift --target Kit --verify-hosted --json
```

In an Actions job with the candidate manifest already checked out, use the following step.

```yaml
- uses: saidi19/swiftguard@v0.6.0
  with:
    manifest: Package.swift
    targets: Kit
    verify_hosted: true
```

In 0.6.0 repeat `--target` for up to ten distinct names, or supply one name per line in the Action. SwiftGuard reads the local manifest once and processes downloads sequentially, reporting each target even if another fails. Duplicate names run once. Each download consumes bandwidth and disk space. Limits apply per file.

```sh
swiftguard Package.swift --verify-hosted --target Kit --target KitSupport
```

Each selected name must resolve to one declaration, an HTTPS GitHub release URL ending in `.zip` and a 64-digit checksum. Use this check separately from `--archive`, `--repo`, `--ref` and `--require-same-tag`. Downloads allow up to 1 GiB and 120 seconds. A checksum mismatch returns exit 1 with `structure: NOT_CHECKED`. With matching bytes, the same local archive rules apply. SwiftGuard removes its temporary copy on completion.

**A match does not establish that a client can link.** Follow the [consumer build guide](docs/consumer.md) to test the release on a platform you support.

## Schedule a weekly check

Save this as `.github/workflows/swiftguard.yml`. You can run it manually or let it run every Monday at 06:19 UTC. Add one line under `refs` for each version you support.

```yaml
name: Check Swift binaries
on:
  workflow_dispatch:
  schedule:
    - cron: '19 6 * * 1'

permissions:
  contents: read

jobs:
  verify:
    runs-on: ubuntu-latest
    timeout-minutes: 5
    steps:
      - uses: saidi19/swiftguard@v0.6.0
        with:
          repository: airbnb/lottie-spm
          refs: |
            4.6.1
```

## Read a result

| Exit | Result | Next step |
| ---: | --- | --- |
| 0 | `MATCH` | Every checked digest agrees and any requested tag or archive checks passed. |
| 1 | `MISMATCH` | Check the release tag and compare the original build archive with the published file. |
| 2 | `UNKNOWN` | Check unsupported expressions, missing assets or digests, or a manifest with no remote binaries. |
| 3 | `ERROR` | Check file structure, path, repository access, ref, network, API limits or arguments. |

Any nonzero result fails the Action. For mixed results, errors take precedence, then mismatches, then unknowns. `--json` includes `counts`, `exitCode` and each result's source, line, target, available digests and reason. Invalid CLI usage prints to stderr.

**When a checksum differs in metadata mode**, SwiftGuard looks for the expected digest on other files in the same release. It reports matching filenames and available upload times so you can investigate before updating the manifest. Rebuild from a known source and publish a new version if needed. [Immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases) can prevent later replacement of published assets.

Filtered JSON reports include `selectedTargets`. Mismatch rows include an `otherAssets` list of filenames and, when available, `releasePublishedAt` and `assetCreatedAt` in UTC. A later timestamp alone cannot establish replacement or identify the upload job. A matching filename in another row never changes the result for the requested URL.

## Scope and limits

- Reads explicit `.binaryTarget(...)` and `Target.binaryTarget(...)` declarations. Supports ordinary quoted strings, simple top-level `let` constants, string concatenation and interpolation such as `"v\(version)"`. Skips local `path:` targets.
- Scans declarations, including alternate branches. It cannot determine which targets a Swift build selects. Inside braces, only literal strings and their concatenations resolve. A helper parameter can shadow a global constant, so a reference there can yield `UNKNOWN`. Generated targets, arbitrary Swift expressions and unusual string syntax can be missed or remain unresolved.
- In metadata mode, only public or accessible `https://github.com/OWNER/REPO/releases/download/TAG/FILE` URLs are supported. SwiftGuard compares the exact URL to `browser_download_url` and reads the [GitHub release digest](https://docs.github.com/en/rest/releases/assets). Missing digests, unsupported CDNs and unresolved URLs never count as matches.
- One request per distinct release, plus one per remote manifest. Each run allows 20 refs, 50 distinct release lookups and a 1 MiB manifest. No token is sent to asset URLs.
- A metadata match means the two metadata values agree. Keep [SwiftPM's own download verification](https://developer.apple.com/documentation/xcode/distributing-binary-frameworks-as-swift-packages) and your normal build tests. Metadata cannot establish provenance, archive contents, platform compatibility or availability of the actual download.

[See the release checks](docs/validation.md) · [Security](SECURITY.md) · [Contribute](CONTRIBUTING.md) · [Report a bug](https://github.com/saidi19/swiftguard/issues/new/choose)
