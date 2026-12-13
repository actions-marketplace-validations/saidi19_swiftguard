# Release check examples

## Hosted download and consumer build in v0.5.0

On 13 December 2026, the opt-in hosted check fetched the first eight ZIPs and the two FAISS ZIPs in the table below. Each byte count and SHA-256 agreed with the existing local copy and SwiftPM checksum. Eight matched their manifests and passed inspection. The two FAISS downloads differed from their manifest pins, so the hosted check stopped before parsing them. Local inspection had already identified the missing property lists.

The [clean consumer](consumer.md) linked Simperium on macOS arm64 with Swift 6.4.2 and Xcode 27.2. The controlled missing-symbol example passed archive inspection and then failed to link, as expected. This test covers one macOS configuration. It does not measure adoption or exercise an iPhone, simulator or SDK runtime.

## Compare local archives with SwiftPM

On 13 December 2026, SwiftGuard and Swift 6.4.2 computed the same SHA-256 for each of 11 downloaded ZIPs. Nine passed the structure check and matched the tagged manifest. Two empty bundles failed the structure check. These are selected cases, so the results do not estimate accuracy across Swift packages.

| Package | Tag | Target | Declared slices checked |
| --- | --- | --- | ---: |
| OneSignal/OneSignal-iOS-SDK | 5.9.0 | OneSignalLocation | 3 |
| Simperium/simperium-ios | v1.9.2 | Simperium | 3 |
| webex/webex-ios-sdk | 3.17.1 | jansson_Shared | 2 |
| checkout/checkout-ios-components | 3.2.0 | CheckoutKlarnaSDK | 2 |
| choicely/choicely-sdk-ios | 2.4.0 | libswresample | 3 |
| twilio/twilio-voice-ios | 7.1.0 | TwilioVoice-static | 2 |
| sqliteai/sqlite-vector | 1.2.0 | vectorBinary | 3 |
| Swrve/swrve-ios-sdk | 10.12.0 | SwrveSDKCommon | 4 |
| airbnb/lottie-spm | 4.6.1 | Lottie | 8 |
| DeveloperMindset-com/faiss-mobile | v1.14.1 | FAISS and FAISS_C | Missing Info.plist in both ZIPs |

The first eight rows use the smallest same-repository ZIP referenced at the first tested tag of ten selected SDKs. A 25 MiB limit excluded LiveKit and C2PA from this download sample. Lottie and both FAISS files were already on disk. For each of the nine structurally valid files, changing one hex digit of its checksum in a separate test declaration produced `MISMATCH`. Even with their correct digests in test declarations, both empty bundles returned `ERROR`. No package from this sample was built or executed.

To repeat one comparison, download the [tagged manifest](https://github.com/Simperium/simperium-ios/blob/v1.9.2/Package.swift) and the corresponding [Simperium.xcframework.zip](https://github.com/Simperium/simperium-ios/releases/tag/v1.9.2) into the same directory. Compare SwiftPM’s output with the JSON fields `actual` and `expected`.

```sh
swift package compute-checksum Simperium.xcframework.zip
swiftguard Package.swift --target Simperium --archive Simperium.xcframework.zip --json
```

### A false match fixed in v0.4.1

In a separate, locally authored manifest, a helper took a parameter named `pin`. A global `let pin` held the correct digest, but the caller passed 64 zeros. SwiftPM’s `dump-package` resolved the zeros. SwiftGuard v0.4.0 read the global and returned `MATCH`. The [archive regression](../test/archive.test.mjs) now requires `UNKNOWN` and exit code 2. A literal declaration still works inside a helper. A reference to a constant there stays unresolved even if it would be unambiguous to the compiler.

## Inspect local ZIPs with v0.3.0

On 13 December 2026 the offline check compared [Lottie 4.6.1](https://github.com/airbnb/lottie-spm/blob/4.6.1/Package.swift) with the corresponding Lottie.xcframework.zip. Its SHA-256 matched and all eight declared library slices had a nonempty binary. Some used a versioned executable path. The check did not compile or load the binaries.

Both Apple ZIPs from [faiss-mobile v1.14.1](https://github.com/DeveloperMindset-com/faiss-mobile/issues/9) contained an empty bundle directory and no Info.plist when tested. Both returned `structure: INVALID` and `digestMatches: false`. The [archive tests](../test/archive.test.mjs) also construct an empty bundle with a matching digest to ensure it still fails.

With a local copy of the tagged manifest and its ZIP, run the following command.

```sh
swiftguard Package.swift --archive Lottie.xcframework.zip --target Lottie --json
```

## Online release checks

On 13 December 2026, the CLI checked 15 manifest versions from 14 public repositories. It returned 40 matches, 6 mismatches and 2 unknowns. No API errors occurred. Every mismatch came from one known incident. These are compatibility checks on a selected sample. They provide no estimate of breakage rates or adoption.

## Reproduce a change across releases

```sh
node bin/swiftguard.mjs --repo RunanywhereAI/runanywhere-swift --ref 0.20.36 --ref 0.20.37
```

At the time of the check, all six Swift binary targets matched in [0.20.36](https://github.com/RunanywhereAI/runanywhere-swift/blob/49b4c3cb9874f240688563279a8e1dc95f07accb/Package.swift#L404-L433). All six differed in [0.20.37](https://github.com/RunanywhereAI/runanywhere-swift/blob/42eafec59285a8800a44461e61c258a574987250/Package.swift#L404-L433). That command returned exit code 1. The [upstream discussion](https://github.com/RunanywhereAI/runanywhere-sdks/issues/1279#issuecomment-6646400941) describes the issue. Assets can change again.

The [offline fixture](../test/fixtures/digests.json) preserves the observed tag, target name, file name, manifest hash and GitHub hash for those 12 checks plus [Lottie 4.6.1](https://github.com/airbnb/lottie-spm/blob/0aff16288f8dc1e3dab35cbf5cf45979673fd3df/Package.swift#L6-L10). Tests construct short Swift examples from those facts. They do not depend on the status of a third-party service.

## Investigate one binary with v0.2.0

The [Carnets issue](https://github.com/holzschu/Carnets/issues/358) contains two starting checksums. The build log's `8a8de08e…` corresponds to `openssl-dynamic.frameworks.zip`. The [pinned manifest](https://github.com/holzschu/Carnets/blob/dd8681f0f96f55f4a345283e9cd3ad9ecb2009da/xcfs/Package.swift#L18-L22) has `421712e7…`. Both point at an XCFramework archive whose published digest starts with `329e8317…`.

```sh
swiftguard --repo holzschu/Carnets --ref dd8681f0f96f55f4a345283e9cd3ad9ecb2009da --target openssl xcfs/Package.swift
```

The command returned one mismatch and no sibling match. A separate local example using the log's starting checksum identified `openssl-dynamic.frameworks.zip` on the [same release](https://github.com/holzschu/openssl-apple/releases/tag/v1.1.1w) and still failed. The unfiltered manifest also had 11 targets without published SHA-256 values. This case is separate from the sample counts above.

For a comparison across tags, run the following command.

```sh
swiftguard --repo RunanywhereAI/runanywhere-swift --ref 0.20.36 --ref 0.20.37 --target RABackendONNXBinary --json
```

The first ref matched. For the second, GitHub reported a release publication time of 23 September 2026 and an asset creation time of 28 October 2026. Those dates can guide a search through publishing logs. They do not identify the job that uploaded the file.

## Additional SDKs

Each row is one CLI run using `--repo` and `--ref`. The last two packages point at non-GitHub hosts, which are intentionally outside the scope of this version.

| Repository | Ref | Match | Mismatch | Unknown |
| --- | --- | ---: | ---: | ---: |
| [maplibre/maplibre-gl-native-distribution](https://github.com/maplibre/maplibre-gl-native-distribution/blob/7.1.0/Package.swift) | 7.1.0 | 1 | 0 | 0 |
| [TimOliver/WebP-Cocoa](https://github.com/TimOliver/WebP-Cocoa/blob/v1.6.1/Package.swift) | v1.6.1 | 4 | 0 | 0 |
| [getsentry/sentry-cocoa](https://github.com/getsentry/sentry-cocoa/blob/9.37.0/Package.swift) | 9.37.0 | 7 | 0 | 0 |
| [AppsFlyerSDK/AppsFlyerFramework](https://github.com/AppsFlyerSDK/AppsFlyerFramework/blob/7.1.0/Package.swift) | 7.1.0 | 1 | 0 | 0 |
| [OneSignal/OneSignal-iOS-SDK](https://github.com/OneSignal/OneSignal-iOS-SDK/blob/5.9.0/Package.swift) | 5.9.0 | 10 | 0 | 0 |
| [braze-inc/braze-swift-sdk](https://github.com/braze-inc/braze-swift-sdk/blob/20.0.0/Package.swift) | 20.0.0 | 4 | 0 | 0 |
| [intercom/intercom-ios-sp](https://github.com/intercom/intercom-ios-sp/blob/19.14.0/Package.swift) | 19.14.0 | 1 | 0 | 0 |
| [instabug/Instabug-SP](https://github.com/instabug/Instabug-SP/blob/16.0.3/Package.swift) | 16.0.3 | 1 | 0 | 0 |
| [twilio/twilio-voice-ios](https://github.com/twilio/twilio-voice-ios/blob/7.1.0/Package.swift) | 7.1.0 | 2 | 0 | 0 |
| [twilio/twilio-video-ios](https://github.com/twilio/twilio-video-ios/blob/6.0.0/Package.swift) | 6.0.0 | 2 | 0 | 0 |
| [googlemaps/ios-maps-sdk](https://github.com/googlemaps/ios-maps-sdk/blob/11.4.0/Package.swift) | 11.4.0 | 0 | 0 | 1 |
| [AppLovin/AppLovin-MAX-Swift-Package](https://github.com/AppLovin/AppLovin-MAX-Swift-Package/blob/13.7.1/Package.swift) | 13.7.1 | 0 | 0 | 1 |
