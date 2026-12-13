# SwiftGuard

[![CI](https://github.com/saidi19/swiftguard/actions/workflows/ci.yml/badge.svg)](https://github.com/saidi19/swiftguard/actions/workflows/ci.yml) · [Download the CLI](https://github.com/saidi19/swiftguard/releases/latest) · [MIT](LICENSE)

Catch broken Swift package downloads before the next clean build. SwiftGuard compares the **SHA-256 in `Package.swift`** with the digest GitHub reports for the **exact release asset**.

The [free web checker](https://saidi19.github.io/swiftguard/), CLI and GitHub Action share the same parser and checks.

A published ZIP can change while its Swift package tag stays the same. A build using a cached copy might still work. Run SwiftGuard on a schedule to check the versions you support, even when the manifest and binaries live in different repositories.

```text
MATCH     Lottie  airbnb/lottie-spm@4.6.1/Package.swift:9
          sha256 03d3f3b085da…

SwiftGuard  1 matched · 0 mismatched · 0 unknown · 0 errors
```

SwiftGuard runs on Linux, macOS and Windows with Node.js 22 or later. It has zero runtime dependencies and never executes the manifest or downloads a binary.

When a checksum differs, SwiftGuard looks for the pinned digest on other files in the **same release**. It also shows when the release was published and when GitHub created the asset, if available. This helps narrow down an investigation while keeping the result as `MISMATCH`.

## Try it

**[Check a public repository in your browser](https://saidi19.github.io/swiftguard/)** · No login, installation or API key required. Paste a GitHub link or choose an example. Expand Options to set a tag, manifest path or target. Your browser contacts the GitHub API directly, so anonymous rate limits apply.

**Run one check without a global install.** This command downloads the published CLI into npm's cache and checks a public package.

```sh
npm exec --yes --ignore-scripts --package=https://github.com/saidi19/swiftguard/releases/download/v0.2.1/saidi19-swiftguard-0.2.1.tgz -- swiftguard --repo airbnb/lottie-spm --ref 4.6.1
```

**To try one tag in your own GitHub repository**, copy the [manual workflow](.github/workflows/try-swiftguard.yml) to `.github/workflows/try-swiftguard.yml` on the default branch. Open **Actions → Try SwiftGuard → Run workflow**. Keep the Lottie example or supply a public package repository, its tag and the manifest path. Open the job summary to inspect the result.

The workflow runs only when you start it. It needs read-only access and no checkout, installation or custom secrets. Use public inputs on public runners, since paths, versions and results appear in the logs. [See how to interpret a result and try a second release](docs/pilot.md).

### Install or build from source

Run a check from a source checkout.

```sh
git clone --depth 1 --branch v0.2.1 https://github.com/saidi19/swiftguard.git
cd swiftguard
node bin/swiftguard.mjs --repo airbnb/lottie-spm --ref 4.6.1
```

Or install the CLI from the [release archive](https://github.com/saidi19/swiftguard/releases/tag/v0.2.1).

```sh
npm install -g https://github.com/saidi19/swiftguard/releases/download/v0.2.1/saidi19-swiftguard-0.2.1.tgz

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

## Check releases on GitHub Actions

Save this as `.github/workflows/swiftguard.yml`. Replace the sample repository and tag with your own. The remote check runs without a checkout. Add one line under `refs` per version to keep watching older releases.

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
      - uses: saidi19/swiftguard@v0.2.1
        with:
          repository: airbnb/lottie-spm
          refs: |
            4.6.1
```

For a manifest already checked out in your job, use a single step.

```yaml
- uses: saidi19/swiftguard@v0.2.1
  with:
    manifest: ./Package.swift
```

The Action writes a job summary, including source links for remote manifests. It accepts `repository`, `refs`, `manifest`, `targets` (optional, one name per line) and `token`. The token defaults to the job's GitHub token. Outputs `match`, `mismatch`, `unknown` and `error` are counts. The `code` output matches the CLI exit code.

## Read a result

| Exit | Result | Next step |
| ---: | --- | --- |
| 0 | `MATCH` | Every checked declaration has a matching published digest. |
| 1 | `MISMATCH` | Compare the original build archive with the release and inspect the publishing workflow. |
| 2 | `UNKNOWN` | Check unsupported expressions, missing assets or digests, or a manifest with no remote binaries. |
| 3 | `ERROR` | Check the path, repository access, ref, network, API limits or arguments. |

Any nonzero result fails the Action. For mixed results, errors take precedence, then mismatches, then unknowns. `--json` includes `counts`, `exitCode` and each result's source, line, target, available digests and reason. Invalid CLI usage prints to stderr.

**When a checksum differs**, investigate the archive before updating the manifest. Rebuild from a known source and publish a new version if needed. [Immutable releases](https://docs.github.com/en/code-security/concepts/supply-chain-security/immutable-releases) can prevent later replacement of published assets.

Filtered JSON reports include `selectedTargets`. Mismatch rows include an `otherAssets` list of filenames and, when available, `releasePublishedAt` and `assetCreatedAt` in UTC. A later timestamp alone cannot establish replacement or identify the upload job. A matching filename in another row never changes the result for the requested URL.

## Scope and limits

- Reads explicit `.binaryTarget(...)` and `Target.binaryTarget(...)` declarations. Supports ordinary quoted strings, simple top-level `let` constants, string concatenation and interpolation such as `"v\(version)"`. Skips local `path:` targets.
- Scans declarations, including alternate branches. It cannot determine which targets a Swift build selects. Generated targets, shadowed names, arbitrary Swift expressions and unusual string syntax can be missed or remain unresolved.
- Only public or accessible `https://github.com/OWNER/REPO/releases/download/TAG/FILE` URLs are supported. SwiftGuard compares the exact URL to `browser_download_url` and reads the [GitHub release digest](https://docs.github.com/en/rest/releases/assets). Missing digests, unsupported CDNs and unresolved URLs never count as matches.
- One request per distinct release, plus one per remote manifest. Each run allows 20 refs, 50 distinct release lookups and a 1 MiB manifest. No token is sent to asset URLs.
- A match means the two metadata values agree. Keep [SwiftPM's own download verification](https://developer.apple.com/documentation/xcode/distributing-binary-frameworks-as-swift-packages) and your normal build tests. SwiftGuard cannot establish provenance, archive contents, platform compatibility or availability of the actual download.

[See the release checks](docs/validation.md) · [Contribute](CONTRIBUTING.md) · [Report a bug](https://github.com/saidi19/swiftguard/issues/new/choose)
