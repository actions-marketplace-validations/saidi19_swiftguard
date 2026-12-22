import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { summary, terminal } from '../src/report.mjs';

const baseEnv = { PATH: process.env.PATH };
if (process.platform === 'win32') {
  for (const key of ['SystemRoot', 'PATHEXT', 'TEMP', 'TMP']) {
    if (process.env[key]) baseEnv[key] = process.env[key];
  }
}

function run(args, env = {}) {
  return spawnSync(process.execPath, args, { encoding: 'utf8', env: { ...baseEnv, ...env } });
}

const cli = 'bin/swiftguard.mjs';

test('hosted mode is explicit and cannot silently fall back to metadata or offline mode', () => {
  assert.match(run([cli, '--help']).stdout, /--verify-hosted/);
  assert.equal(run([cli, '--verify-hosted', '--archive', 'a.zip', '--target', 'Kit']).status, 3);
  assert.equal(run(['action.mjs'], { INPUT_VERIFY_HOSTED: 'treu' }).status, 3);
  const opts = { INPUT_VERIFY_HOSTED: 'true', INPUT_TARGETS: 'Kit', INPUT_MANIFEST: 'test/fixtures/Unsupported.swift' };
  assert.equal(run(['action.mjs'], opts).status, 2);
  assert.equal(run(['action.mjs'], { ...opts, INPUT_ARCHIVE: 'a.zip' }).status, 3);
});
test('prints CLI help and version without networking', () => {
  assert.match(run([cli, '--help']).stdout, /--repo/);
  assert.equal(run([cli, '-v']).stdout.trim(), JSON.parse(readFileSync('package.json')).version);
});

test('separates invalid options, missing files, and no supported target', () => {
  assert.equal(run([cli, '--bad-option']).status, 3);
  assert.equal(run([cli, '--ref', 'main']).status, 3);
  assert.equal(run([cli, 'does-not-exist.swift']).status, 3);
  const result = run([cli, '--json', 'test/fixtures/Unsupported.swift']);
  assert.equal(result.status, 2);
  assert.equal(JSON.parse(result.stdout).results[0].status, 'UNKNOWN');
  assert.equal(result.stderr, '');
});

test('Action generates a job summary and numeric outputs even when inconclusive', t => {
  const dir = mkdtempSync(join(tmpdir(), 'swiftguard-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const manifest = join(dir, 'Package.swift');
  writeFileSync(manifest, '.binaryTarget(name: "Example", url: myURL, checksum: "x")');
  const result = run(['action.mjs'], {
    INPUT_MANIFEST: manifest, GITHUB_OUTPUT: join(dir, 'outputs'), GITHUB_STEP_SUMMARY: join(dir, 'summary'),
  });
  assert.equal(result.status, 2);
  assert.match(readFileSync(join(dir, 'summary'), 'utf8'), /\*\*UNKNOWN\*\*.*Example/);
  assert.equal(readFileSync(join(dir, 'outputs'), 'utf8'), 'match=0\nmismatch=0\nunknown=1\nerror=0\ncode=2\n');
});

test('CLI and Action both report every explicitly requested target', t => {
  const dir = mkdtempSync(join(tmpdir(), 'swiftguard-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const manifest = 'test/fixtures/Unsupported.swift';
  const result = run([cli, manifest, '--target', 'Demo', '--target', 'Missing', '--json']);
  assert.equal(result.status, 2);
  const json = JSON.parse(result.stdout);
  assert.deepEqual(json.selectedTargets, ['Demo', 'Missing']);
  assert.equal(json.counts.UNKNOWN, 2);
  const action = run(['action.mjs'], {
    INPUT_MANIFEST: manifest, INPUT_TARGETS: 'Demo\r\nMissing\r\n',
    GITHUB_OUTPUT: join(dir, 'outputs'), GITHUB_STEP_SUMMARY: join(dir, 'summary'),
  });
  assert.equal(action.status, 2);
  assert.match(action.stdout, /Checking only Demo, Missing/);
  assert.match(readFileSync(join(dir, 'summary'), 'utf8'), /Checking only.*Demo.*Missing/);
  assert.match(readFileSync(join(dir, 'outputs'), 'utf8'), /unknown=2/);
});

test('runner logs and report tables do not interpret target text as commands or markup', () => {
  const report = {
    counts: { MATCH: 0, MISMATCH: 1, ERROR: 0, UNKNOWN: 0 },
    results: [{ target: 'a\n::warning::|<img>##[error]', repo: 'a/b', ref: 'v1', file: 'Package.swift',
      line: 12, expected: 'a'.repeat(64), actual: 'b'.repeat(64), status: 'MISMATCH' }],
  };
  const md = summary(report);
  assert.match(md, /github.com\/a\/b\/blob\/v1\/Package.swift#L12/);
  assert.match(md, /a{64}.*b{64}/);
  assert.doesNotMatch(md, /<img>|\|<img/);
  assert.doesNotMatch(terminal(report), /\n::warning|##\[/);

  const slashed = summary({
    counts: { MATCH: 1, MISMATCH: 0, ERROR: 0, UNKNOWN: 0 },
    results: [{ target: 'Kit', repo: 'a/b', ref: 'release/v1+2', file: 'SDK/Package.swift',
      line: 7, expected: 'a'.repeat(64), actual: 'a'.repeat(64), status: 'MATCH' }],
  });
  assert.match(slashed, /github\.com\/a\/b\/blob\/release\/v1%2B2\/SDK\/Package\.swift#L7/);
});

test('CLI and Action reject a missing tag or a misspelled policy instead of ignoring it', () => {
  const cliError = run([cli, '--repo', 'example/sdk', '--require-same-tag']);
  assert.equal(cliError.status, 3);
  assert.match(cliError.stderr, /Same-tag/);
  for (const value of ['true', 'treu']) {
    const result = run(['action.mjs'], { INPUT_REQUIRE_SAME_TAG: value });
    assert.equal(result.status, 3);
    assert.match(result.stderr, /Same-tag|true or false/);
  }
});

test('CLI and Action fail on the wrong tag even when the binary has the pinned digest', t => {
  const dir = mkdtempSync(join(tmpdir(), 'swiftguard-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const url = 'https://github.com/acme/sdk/releases/download/1.0.0/SDK.zip';
  const digest = 'f'.repeat(64);
  const manifest = '.binaryTarget(name: "SDK", url: "' + url + '", checksum: "' + digest + '")';
  const mock = join(dir, 'api.mjs');
  writeFileSync(mock, `
    globalThis.fetch = async endpoint => {
      if (endpoint.endsWith('/contents/Package.swift?ref=refs%2Ftags%2F1.0.1')) {
        return Response.json({type: 'file', encoding: 'base64', content: '${Buffer.from(manifest).toString('base64')}'});
      }
      if (endpoint.endsWith('/releases/tags/1.0.0')) {
        return Response.json({assets: [{state:'uploaded', browser_download_url:'${url}', digest:'sha256:${digest}'}]});
      }
      throw new Error('Unexpected API call');
    };
  `);
  const cliResult = run(['--import', pathToFileURL(mock).href, cli, '--repo', 'acme/sdk', '--ref', '1.0.1', '--require-same-tag', '--json']);
  assert.equal(cliResult.status, 1);
  assert.equal(JSON.parse(cliResult.stdout).results[0].digestMatches, true);
  const action = run(['--import', pathToFileURL(mock).href, 'action.mjs'], {
    INPUT_REPOSITORY: 'acme/sdk', INPUT_REFS: '1.0.1', INPUT_REQUIRE_SAME_TAG: 'true',
    GITHUB_STEP_SUMMARY: join(dir, 'summary'), GITHUB_OUTPUT: join(dir, 'outputs'),
  });
  assert.equal(action.status, 1);
  assert.match(readFileSync(join(dir, 'summary'), 'utf8'), /Tag mismatch.*SHA-256 matches/);
  assert.match(readFileSync(join(dir, 'outputs'), 'utf8'), /mismatch=1/);
});

test('signature verification is independent of ZIP and metadata checks', () => {
  const arg = ['--verify-signature', 'absent.xcframework'];
  for (const extra of [['--archive', 'kit.zip'], ['--verify-hosted'], ['--repo', 'a/b'],
    ['--target', 'Kit'], ['--reject-appledouble'], ['Package.swift']]) {
    assert.equal(run([cli, ...arg, ...extra]).status, 3);
  }
  const result = run([cli, ...arg, '--json']);
  assert.equal(result.status, process.platform === 'darwin' ? 3 : 2);
  const report = JSON.parse(result.stdout);
  assert.equal(report.results[0].signature, 'NOT_CHECKED');
  assert.match(summary(report), /Local bundle signature/);
  assert.match(terminal(report), /Signature NOT_CHECKED/);
  assert.equal(run(['action.mjs'], { INPUT_VERIFY_SIGNATURE: arg[1] }).status, result.status);
  assert.equal(run(['action.mjs'], { INPUT_REJECT_APPLEDOUBLE: 'tru' }).status, 3);
  assert.equal(run([cli, '--reject-appledouble']).status, 3);
});

test('macOS verifies an ad hoc signature and rejects a changed resource', {
  skip: process.platform !== 'darwin',
}, t => {
  const dir = mkdtempSync(join(tmpdir(), 'swiftguard-signature-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const bundle = join(dir, 'Example Kit.xcframework');
  mkdirSync(bundle);
  writeFileSync(join(bundle, 'Info.plist'),
    '<plist version="1.0"><dict><key>CFBundlePackageType</key><string>XFWK</string></dict></plist>');
  const resource = join(bundle, 'resource.txt');
  writeFileSync(resource, 'before');
  const sign = spawnSync('/usr/bin/codesign', ['--sign', '-', '--identifier', 'dev.swiftguard.test', bundle],
    { encoding: 'utf8' });
  assert.equal(sign.status, 0, sign.stderr);
  const result = run([cli, '--verify-signature', bundle, '--json']);
  assert.equal(result.status, 0, result.stdout + result.stderr);
  const report = JSON.parse(result.stdout);
  assert.equal(report.results[0].signature, 'VERIFIED');
  assert.match(summary(report), /codesign passed/);
  writeFileSync(resource, 'after');
  const changed = run(['action.mjs'], { INPUT_VERIFY_SIGNATURE: bundle });
  assert.equal(changed.status, 3);
  assert.match(changed.stdout, /Signature FAILED/);
});
