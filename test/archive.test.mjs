import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runCheck } from '../src/run.mjs';

const python = process.platform === 'win32' ? 'python' : 'python3';
const generator = String.raw`
import sys, plistlib, zipfile
path, mode = sys.argv[1:]
root = 'Kit.xcframework/'
with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr(root, '')
    if mode == 'empty': sys.exit()
    slices = [
        dict(LibraryIdentifier='ios-arm64', LibraryPath='libKit.a'),
        dict(LibraryIdentifier='macos-arm64', LibraryPath='Kit.framework',
             BinaryPath='Kit.framework/Versions/A/Kit'),
    ]
    if mode == 'duplicate': slices.append(slices[0])
    if mode == 'path': slices[1]['BinaryPath'] = '../other'
    if mode == 'no-slices': slices = []
    z.writestr(root + 'Info.plist', b'broken' if mode == 'bad-plist' else
               plistlib.dumps({'AvailableLibraries': slices}, fmt=plistlib.FMT_BINARY))
    z.writestr(root + 'ios-arm64/libKit.a', b'' if mode == 'zero' else b'fixture')
    if mode != 'missing':
        z.writestr(root + 'macos-arm64/Kit.framework/Versions/A/Kit', b'fixture')
    if mode == 'relative': z.writestr('../another-file', 'test')
`;

function setup(t, mode = 'ok') {
  const dir = mkdtempSync(join(tmpdir(), 'swiftguard-archive-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const archive = join(dir, 'example file.zip');
  const file = join(dir, 'Package.swift');
  execFileSync(python, ['-I', '-B', '-c', generator, archive, mode]);
  const sha = createHash('sha256').update(readFileSync(archive)).digest('hex');
  const declaration = '.binaryTarget(name: "Kit", url: "https://example.org/a.zip", checksum: "' + sha + '")';
  writeFileSync(file, declaration);
  return { options: { archive, file, targets: ['Kit'] }, sha, declaration, dir };
}

test('valid static + versioned framework slices match the local SHA without any API', async t => {
  const { options, sha } = setup(t);
  const report = await runCheck(options);
  assert.equal(report.exitCode, 0);
  assert.equal(report.results[0].actual, sha);
  assert.equal(report.results[0].slices, 2);
  assert.equal(report.results[0].structure, 'VALID');
  assert.equal(report.results[0].digestMatches, true);
});

for (const [mode, reason] of [
  ['empty', /Info.plist/], ['missing', /binary/], ['zero', /binary/],
  ['bad-plist', /Unreadable/], ['duplicate', /Duplicate/], ['path', /BinaryPath/],
  ['no-slices', /no library/], ['relative', /entry path/],
]) {
  test('matching hash cannot hide a malformed ZIP with ' + mode, async t => {
    const { options } = setup(t, mode);
    const report = await runCheck(options);
    assert.equal(report.exitCode, 3);
    assert.equal(report.results[0].structure, 'INVALID');
    assert.equal(report.results[0].digestMatches, true);
    assert.match(report.results[0].reason, reason);
  });
}

test('an invalid archive and wrong pin are both reported', async t => {
  const { options } = setup(t);
  writeFileSync(options.archive, 'not an archive');
  const row = (await runCheck(options)).results[0];
  assert.equal(row.structure, 'INVALID');
  assert.equal(row.digestMatches, false);
  assert.equal(row.status, 'ERROR');
});

test('CLI produces a mismatch for a valid local ZIP with a wrong pin', t => {
  const { options, declaration, sha } = setup(t);
  writeFileSync(options.file, declaration.replace(sha, '0'.repeat(64)));
  const cli = spawnSync(process.execPath, ['bin/swiftguard.mjs', options.file,
    '--archive', options.archive, '--target', 'Kit', '--json'], { encoding: 'utf8' });
  assert.equal(cli.status, 1);
  const row = JSON.parse(cli.stdout).results[0];
  assert.equal(row.status, 'MISMATCH');
  assert.equal(row.structure, 'VALID');
  assert.equal(row.actual, sha);
});

test('a matching top-level pin cannot validate a ZIP when a helper passes another pin', async t => {
  const { options, sha } = setup(t);
  writeFileSync(options.file, [
    'let pin = "' + sha + '"',
    'func kit(pin: String) -> Target {',
    '  .binaryTarget(name: "Kit", url: "https://example.org/Kit.zip", checksum: pin)',
    '}',
    'let package = Package(name: "Kit", targets: [kit(pin: "' + '0'.repeat(64) + '")])',
  ].join('\n'));
  const report = await runCheck(options);
  assert.equal(report.exitCode, 2);
  assert.equal(report.results[0].digestMatches, null);
  assert.equal(report.results[0].status, 'UNKNOWN');
});

test('Action writes offline archive evidence to the step summary and outputs', t => {
  const { options, dir } = setup(t);
  const output = join(dir, 'out');
  const summary = join(dir, 'summary');
  const action = spawnSync(process.execPath, ['action.mjs'], { encoding: 'utf8',
    env: { PATH: process.env.PATH, INPUT_MANIFEST: options.file, INPUT_TARGETS: 'Kit',
      INPUT_ARCHIVE: options.archive, GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: output } });
  assert.equal(action.status, 0, action.stderr);
  assert.match(readFileSync(output, 'utf8'), /match=1/);
  assert.match(readFileSync(summary, 'utf8'), /Kit.xcframework.*2 library/);
  assert.doesNotMatch(readFileSync(summary, 'utf8'), /GitHub release metadata/);
});

test('local ZIP mode rejects remote or ambiguous input and unresolved digests', async t => {
  const { options, declaration, sha } = setup(t);
  for (const invalid of [{ targets: [] }, { targets: ['Kit', 'Other'] }, { refs: ['v1'] },
    { repo: 'owner/name' }, { archive: '' }]) {
    await assert.rejects(runCheck({ ...options, ...invalid }), /one --target/);
  }
  for (const source of ['', declaration + '\n' + declaration, declaration.replace(sha, 'bad')]) {
    writeFileSync(options.file, source);
    assert.equal((await runCheck(options)).exitCode, 2);
  }
});
