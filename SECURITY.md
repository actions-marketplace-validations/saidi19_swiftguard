# Security Policy

## Supported Versions

Security fixes are released on the latest `0.x` minor version.

| Version | Supported |
| --- | --- |
| `0.5.x` | Yes |
| `< 0.5.0` | No |

## Reporting a Vulnerability

Please do not open a public issue for a security vulnerability.

Report vulnerabilities privately through [GitHub Security Advisories](https://github.com/saidi19/swiftguard/security/advisories/new) with:

- The SwiftGuard version and mode (CLI, GitHub Action, web checker, `--archive`, or `--verify-hosted`).
- A minimal manifest, archive structure, or request sequence that reproduces the issue.
- The security boundary affected (for example, a false `MATCH`, credential exposure, host/redirect bypass, workflow or log injection, or unsafe archive parsing).

We aim to acknowledge reports within 72 hours and publish a fix and regression test before disclosing details.

## Security Boundaries

SwiftGuard treats `Package.swift` manifests, release metadata, and XCFramework ZIPs as untrusted data:

- Manifests are parsed statically without executing Swift.
- Metadata checks only talk to `https://api.github.com` with `redirect: "error"`. No release archive is downloaded in default mode.
- `--verify-hosted` downloads anonymously (`credentials: "omit"`), restricts redirects to GitHub's release asset hosts, enforces size and timeout limits, and refuses to parse bytes whose SHA-256 differs from the manifest.
- `--archive` and `--verify-hosted` inspect ZIP entries in Python (`-I -B`) without extracting files to disk or following arbitrary symlinks, and verify actual decompressed sizes against central directory headers.
- Browser workflow export rejects GitHub Actions expression markers (`${{`) and control or bidirectional characters.
