# Contributing to SwiftGuard

A useful bug report includes a small, public or invented Swift declaration, the command, the result and the expected behavior. Remove tokens, private URLs and local paths. Please avoid attaching SDK archives.

## Run the checks

With Node.js 22 or newer, run `node --test` from the repository root. The tests run offline. Run `node bin/swiftguard.mjs --help` to try the CLI.

For parser changes, add an example in `test/swift.test.mjs`. Include a case where the input is ambiguous and the parser should leave it unresolved. For API changes, return simulated GitHub responses in `test/check.test.mjs`. For CLI or Action changes, test the output and exit status in `test/entrypoints.test.mjs`.

Keep manifests as data. The checker should never run Swift, follow an asset link, send credentials to another host or mark a skipped lookup as a match.

Describe the behavior change and tests in your pull request. Keep the change focused so it can be reviewed independently.
