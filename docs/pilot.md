# Trial a Swift package check

Start with a single tag whose `Package.swift` declares a remote binary on GitHub Releases. Use the repository and tag that contain the **manifest**, even when the ZIPs live elsewhere.

## Generate a workflow from a browser check

1. Open the [LiveKit example](https://saidi19.github.io/swiftguard/#repo=livekit%2Fclient-sdk-swift-xcframework&ref=2.20.1&sameTag=1), or enter your own public repository. Review **Options** and select **Check package**.
2. Expand **Run in GitHub Actions** below the results. The workflow keeps the repository, manifest path, target filter and tag policy. Check the preview for the settings you intended.
3. Choose a trigger below, download the file and commit it as `.github/workflows/swiftguard.yml` on your default branch. If you already have a workflow at that path, use another filename. The checker never writes to your repository.

| Trigger | Where to install it | What it checks |
| --- | --- | --- |
| Manually | Any repository where you can run Actions | Open **Actions → SwiftGuard → Run workflow**. The checked version is the initial value. Choose a different version on the next run. With the tag policy off, an empty input checks the package’s default branch. |
| When a release is published | The package repository you entered | The newly published GitHub release tag replaces the example version. The job skips other repositories. Attach the archives before publishing, including for prereleases. |

The file pins the Action to a specific commit and requests read access to contents. A release created by another workflow using the default `GITHUB_TOKEN` [may not start a separate workflow](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/trigger-a-workflow). In that case, add the [Action step](../README.md#check-releases-on-github-actions) directly after the upload in your existing job.

See our test runs for [LiveKit](https://github.com/saidi19/swiftguard/actions/runs/49104389865), [OneSignal](https://github.com/saidi19/swiftguard/actions/runs/49104386870) and [Simperium](https://github.com/saidi19/swiftguard/actions/runs/49104393549). These ran in the SwiftGuard repository.

## Check one version

In a repository where you can run Actions, copy [this workflow](../.github/workflows/try-swiftguard.yml) to `.github/workflows/try-swiftguard.yml` on the default branch. It pins the Action to the v0.4.0 implementation and requests only read access to contents. The workflow runs only on manual dispatch.

1. Open **Actions → Try SwiftGuard → Run workflow** in your repository. Leave the workflow branch on its default.
2. Enter the package repository, version and relative path. The example below uses a separate repository for release assets.
3. Open **Summary** on the run. Check how many targets appeared and follow a source link to verify the manifest line.

| Workflow input | Example |
| --- | --- |
| Package | `airbnb/lottie-spm` |
| Version | `4.6.1` |
| Require same tag | Off for the default exercise |
| Manifest | `Package.swift` |
| Target (optional) | `Lottie` |

Leave the target blank for all remote binaries. Specifying a name checks only that target. A typo or renamed target yields `UNKNOWN`.

This example references a ZIP on [airbnb/lottie-ios](https://github.com/airbnb/lottie-ios/releases/tag/4.6.1). On 13 December 2026 it returned one match. Use only public examples for public logs. Do not paste credentials into these inputs.

## Check whether a tag still points to an older binary

Try `OneSignal/OneSignal-iOS-SDK` at `5.9.0` with the tag checkbox enabled, or [open the same example in your browser](https://saidi19.github.io/swiftguard/#repo=OneSignal%2FOneSignal-iOS-SDK&ref=5.9.0&sameTag=1). The release tag for each same-repository binary must exactly match the package tag, including any leading `v`. The browser and CLI share this rule.

For a package with a mix of dependencies, try `livekit/client-sdk-swift-xcframework` at `2.20.1`. LiveKit has a matching release tag. LiveKitWebRTC and RustLiveKitFFI each have their own repository. They get checksum checks and an explicit note that the tag comparison was skipped.

A release can intentionally reuse an older ZIP. If the project does this, leave the checkbox off, or choose just the target that should follow the package version. Branches, commits and local files use the default mode.

## Repeat with an earlier version

Change the version input to another supported tag and run it again. If you prefer the [CLI](../README.md#try-it), compare two refs in one invocation.

```sh
swiftguard --repo YOUR_ORG/YOUR_SWIFT_PACKAGE --ref OLDER_TAG --ref NEWER_TAG
```

- **Different release tag** — compare the manifest URL against the intended release before changing a checksum.
- **Different digest** — preserve the original archive and review the upload history before changing any checksum. A package can point at the wrong file even if the ZIP itself is valid.
- **Unknown** — inspect the URL, the digest on GitHub and the declaration in Swift. A source-only package has no remote binary to check.
- **Error** — verify the tag, path, API access and rate limit. An HTTP error does not establish a checksum difference.

If the results are useful, copy the [scheduled example](../README.md#check-releases-on-github-actions) and list the tags your users still depend on. Keep your existing clean build and SwiftPM checks.

## Share a result

If a declaration was missed, [send a minimal example](https://github.com/saidi19/swiftguard/issues/new?template=bug.yml) with the expected and actual target count. You can replace private names and URLs with invented values. A useful first contribution is a regression test that reproduces one unsupported declaration in [the parser tests](../test/swift.test.mjs). See [the contribution guide](../CONTRIBUTING.md) for the offline test command.
