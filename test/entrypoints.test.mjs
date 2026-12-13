import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { summary, terminal } from '../src/report.mjs';

function run(args, env = {}) {
  return spawnSync(process.execPath, args, { encoding: 'utf8', env: { PATH: process.env.PATH, ...env } });
}

const cli = 'bin/swiftguard.mjs';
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
});
