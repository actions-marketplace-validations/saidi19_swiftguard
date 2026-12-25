#!/usr/bin/env node
import { parseArgs } from 'node:util';
import { runCheck } from '../src/run.mjs';
import { github } from '../src/github.mjs';
import { terminal } from '../src/report.mjs';
import pkg from '../package.json' with { type: 'json' };

const help = [
  'SwiftGuard ' + pkg.version + '  •  Check SwiftPM binaries against GitHub Releases',
  '',
  '  swiftguard [Package.swift] [--target NAME]... [--json]',
  '  swiftguard [Package.swift] --archive FILE.zip --target NAME [--json]',
  '  swiftguard [Package.swift] --verify-hosted --target NAME [--target NAME]... [--json]',
  '  swiftguard --repo OWNER/REPO [--ref TAG]... [path/Package.swift] [--target NAME]... [--json]',
  '',
  '  swiftguard --verify-signature Kit.xcframework [--json]',
  '      --reject-appledouble Fail archive checks on embedded AppleDouble files.',
  '  -r, --repo    Read a manifest from GitHub instead of disk.',
  '  -t, --ref     Branch, tag or commit. Repeat to compare releases.',
  '      --require-same-tag  Treat each --ref as a tag and require matching same-repository release tags.',
  '      --target  Check only this exact binary target name. Repeat for more.',
  '      --archive Inspect one local XCFramework ZIP offline (Python 3.9+).',
  '      --verify-hosted Verify up to 10 named release ZIPs without REST (Python 3.9+).',
  '  -j, --json    Print a machine-readable report.',
  '  -v, --version Print the version.',
  '  -h, --help    Show this help.',
  '',
  'GITHUB_TOKEN is for metadata only. Hosted ZIP downloads are anonymous. No Swift code is executed.',
  'Exit codes: 0 match, 1 mismatch, 2 unknown, 3 request, file or usage error.',
].join('\n');

try {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      repo: { type: 'string', short: 'r' },
      ref: { type: 'string', short: 't', multiple: true },
      'require-same-tag': { type: 'boolean' },
      target: { type: 'string', multiple: true },
      archive: { type: 'string' },
      'verify-signature': { type: 'string' },
      'reject-appledouble': { type: 'boolean' },
      'verify-hosted': { type: 'boolean' },
      json: { type: 'boolean', short: 'j' },
      version: { type: 'boolean', short: 'v' },
      help: { type: 'boolean', short: 'h' },
    },
  });
  if (values.help) console.log(help);
  else if (values.version) console.log(pkg.version);
  else {
    if (positionals.length > 1 || values.repo === '' || values.ref?.includes('')) {
      throw new Error('Expected one manifest path and non-empty option values');
    }
    const report = await runCheck({ repo: values.repo, refs: values.ref, file: positionals[0],
      verifySignature: values['verify-signature'], rejectAppleDouble: values['reject-appledouble'],
      targets: values.target, archive: values.archive, verifyHosted: values['verify-hosted'],
      requireSameTag: values['require-same-tag'] },
      github({ token: process.env.GITHUB_TOKEN }));
    console.log(values.json ? JSON.stringify(report, null, 2) : terminal(report));
    process.exitCode = report.exitCode;
  }
} catch (error) {
  console.error('SwiftGuard: ' + error.message + '\nTry swiftguard --help.');
  process.exitCode = 3;
}
