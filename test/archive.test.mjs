import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync, execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { runCheck } from '../src/run.mjs';
import { summary, terminal } from '../src/report.mjs';

const python = process.platform === 'win32' ? 'python' : 'python3';
const generator = String.raw`
import sys, plistlib, zipfile, stat
path, mode = sys.argv[1:]
root = ('dist/' if mode == 'nested' else '') + 'Kit.xcframework/'
with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
    z.writestr(root, '')
    if mode == 'empty': sys.exit()
    slices = [
        dict(LibraryIdentifier='ios-arm64', LibraryPath='libKit.a'),
        dict(LibraryIdentifier='macos-arm64', LibraryPath='Kit.framework',
             BinaryPath='Kit.framework/Versions/A/Kit'),
    ]
    if mode == 'duplicate': slices.append(slices[0])
    if mode.startswith('links'):
        base = root + 'macos-arm64/Kit.framework/'
        def link(path, target):
            entry = zipfile.ZipInfo(base + path)
            entry.create_system = 3
            entry.external_attr = (stat.S_IFLNK | 0o777) << 16
            z.writestr(entry, target)
        if mode != 'links-binary-path':
            slices[1].pop('BinaryPath')
        if mode == 'links-current-path':
            slices[1]['BinaryPath'] = 'Kit.framework/Versions/Current/Kit'
        link('Kit', '../Kit' if mode == 'links-wrong' else 'Versions/Current/Kit')
        if mode != 'links-dangling':
            link('Versions/Current', {
              'links-binary-path': 'B', 'links-escape': '../A', 'links-loop': 'Current',
              'links-empty': '', 'links-long': 'A'*1025, 'links-unknown': 'B',
            }.get(mode, 'A'))
        if mode == 'links-parent': link('Versions/A', 'B')
        if mode == 'links-leaf': link('Versions/A/Kit', '../../Kit')
        link('Headers', 'Versions/Current/Headers')
        link('Resources', 'Versions/Current/Resources')
    if mode == 'path': slices[1]['BinaryPath'] = '../other'
    if mode == 'no-slices': slices = []
    z.writestr(root + 'Info.plist', b'broken' if mode == 'bad-plist' else
               plistlib.dumps({'AvailableLibraries': slices}, fmt=plistlib.FMT_BINARY))
    z.writestr(root + 'ios-arm64/libKit.a', b'' if mode == 'zero' else b'fixture')
    if mode not in ('missing', 'links-leaf'):
        z.writestr(root + 'macos-arm64/Kit.framework/Versions/A/Kit', b'' if mode == 'links-zero' else b'fixture')
    if mode in ('appledouble', 'decoys'):
        header = bytes.fromhex('0005160700020000') + bytes(18)
        z.writestr('__MACOSX/' + root + '._Kit', header)
        z.writestr(root + '._notes', b'ordinary text' * 5)
        z.writestr(root + '._short', header[:4])
        if mode == 'appledouble':
            z.writestr(root + '._Info.plist', header)
            z.writestr(root + 'ios-arm64/._libKit.a', header)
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

for (const mode of ['ok', 'empty', 'links', 'missing', 'nested', 'appledouble']) {
  test('hosted ZIP uses the same structural rules and reports the actual bytes · ' + mode, async t => {
    const { options, declaration, sha } = setup(t, mode);
    const url = 'https://github.com/test/SDK/releases/download/v1/Kit.zip';
    writeFileSync(options.file, declaration.replace('https://example.org/a.zip', url));
    const local = await runCheck(options);
    const bytes = readFileSync(options.archive);
    const calls = [];
    const hosted = await runCheck({ file: options.file, targets: ['Kit'], verifyHosted: true }, null,
      async input => { calls.push(input); return new Response(bytes); });
    assert.deepEqual(calls, [url]);
    assert.equal(hosted.exitCode, local.exitCode);
    const row = hosted.results[0];
    assert.equal(row.structure, local.results[0].structure);
    assert.equal(row.appleDoubleCount, local.results[0].appleDoubleCount);
    assert.equal(row.actual, sha);
    assert.equal(row.hosted, true);
    assert.equal(row.downloadedBytes, bytes.length);
    assert.equal(row.archive, undefined);
    assert.match(terminal(hosted), /Hosted ZIP/);
    assert.match(summary(hosted), /Public hosted ZIP verification/);
    assert.doesNotMatch(summary(hosted), /No network|No binary downloads/);
  });
}

for (const mode of ['links', 'links-current-path']) {
  test('versioned framework via the conventional two ZIP symlinks · ' + mode, async t => {
    const { options } = setup(t, mode);
    const report = await runCheck(options);
    assert.equal(report.exitCode, 0);
    assert.equal(report.results[0].slices, 2);
  });
}

test('a framework symlink cannot stand in for its own final executable', async t => {
  const { options } = setup(t, 'links-leaf');
  const report = await runCheck(options);
  assert.equal(report.exitCode, 2);
  assert.equal(report.results[0].structure, 'UNSUPPORTED');
});

for (const [mode, reason] of [
  ['nested', /ZIP root/], ['links-binary-path', /disagrees/], ['links-escape', /version directory/],
  ['links-wrong', /executable symlink/], ['links-dangling', /symlink/], ['links-loop', /version directory/],
  ['links-zero', /missing or empty/], ['links-parent', /not a directory/], ['links-unknown', /missing or empty/],
  ['links-empty', /symlink/], ['links-long', /symlink/],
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
  const actionEnv = { PATH: process.env.PATH, INPUT_MANIFEST: options.file, INPUT_TARGETS: 'Kit',
    INPUT_ARCHIVE: options.archive, GITHUB_STEP_SUMMARY: summary, GITHUB_OUTPUT: output };
  if (process.platform === 'win32') {
    for (const key of ['SystemRoot', 'PATHEXT', 'TEMP', 'TMP']) {
      if (process.env[key]) actionEnv[key] = process.env[key];
    }
  }
  const action = spawnSync(process.execPath, ['action.mjs'], { encoding: 'utf8', env: actionEnv });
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

test('deceptive ZIP header sizes cannot disguise empty binaries or bypass Info.plist limits', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'swiftguard-spoof-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const archive = join(dir, 'spoof.zip');
  const file = join(dir, 'Package.swift');
  const spoof = String.raw`
import sys, struct, plistlib, zipfile
path, mode = sys.argv[1:]
with zipfile.ZipFile(path, 'w', zipfile.ZIP_DEFLATED) as z:
    if mode == 'plist-large':
        z.writestr('Kit.xcframework/Info.plist', b'A' * (1024 * 1024 + 64))
    else:
        slices = [dict(LibraryIdentifier='ios-arm64', LibraryPath='libKit.a')]
        z.writestr('Kit.xcframework/Info.plist', plistlib.dumps({'AvailableLibraries': slices}, fmt=plistlib.FMT_BINARY))
        z.writestr('Kit.xcframework/ios-arm64/libKit.a', b'')
if mode != 'plist-large':
    data = bytearray(open(path, 'rb').read())
    target = b'Kit.xcframework/ios-arm64/libKit.a'
    cd = data.rfind(b'PK\x01\x02')
    while cd != -1:
        name_len = struct.unpack_from('<H', data, cd + 28)[0]
        if bytes(data[cd + 46:cd + 46 + name_len]) == target:
            struct.pack_into('<I', data, cd + 24, 100)
            break
        cd = data.rfind(b'PK\x01\x02', 0, cd)
    open(path, 'wb').write(data)
`;
  for (const [mode, expectedStructure, expectedCode, reason] of [
    ['empty-forged', 'INVALID', 3, /size mismatch/],
    ['plist-large', 'UNSUPPORTED', 2, /1 MiB/],
  ]) {
    execFileSync(python, ['-I', '-B', '-c', spoof, archive, mode]);
    const sha = createHash('sha256').update(readFileSync(archive)).digest('hex');
    writeFileSync(file, '.binaryTarget(name: "Kit", url: "https://example.org/a.zip", checksum: "' + sha + '")');
    const report = await runCheck({ archive, file, targets: ['Kit'] });
    assert.equal(report.exitCode, expectedCode);
    assert.equal(report.results[0].structure, expectedStructure);
    assert.match(report.results[0].reason, reason);
  }
});

test('embedded AppleDouble warnings preserve checksum truth and can fail CI', async t => {
  const { options } = setup(t, 'appledouble');
  const report = await runCheck(options);
  assert.equal(report.exitCode, 0);
  assert.equal(report.results[0].appleDoubleCount, 2);
  for (const render of [terminal, summary]) assert.match(render(report), /2 AppleDouble/);
  const strict = await runCheck({ ...options, rejectAppleDouble: true });
  assert.equal(strict.exitCode, 3);
  assert.equal(strict.results[0].digestMatches, true);
  const cli = spawnSync(process.execPath, ['bin/swiftguard.mjs', options.file, '--target', 'Kit',
    '--archive', options.archive, '--reject-appledouble', '--json'], { encoding: 'utf8' });
  assert.equal(cli.status, 3);
  assert.equal(JSON.parse(cli.stdout).results[0].appleDoubleCount, 2);
  const action = spawnSync(process.execPath, ['action.mjs'], { encoding: 'utf8', env: {
    ...process.env, GITHUB_OUTPUT: '', GITHUB_STEP_SUMMARY: '', INPUT_MANIFEST: options.file,
    INPUT_ARCHIVE: options.archive, INPUT_TARGETS: 'Kit', INPUT_REJECT_APPLEDOUBLE: 'true',
  } });
  assert.equal(action.status, 3);
  assert.match(action.stdout, /2 AppleDouble/);
});

test('ignore sibling metadata, normal dot files and truncated headers', async t => {
  const { options } = setup(t, 'decoys');
  const report = await runCheck({ ...options, rejectAppleDouble: true });
  assert.equal(report.exitCode, 0);
  assert.equal(report.results[0].appleDoubleCount, 0);
  assert.doesNotMatch(terminal(report), /Warning/);
});

test('hosted batch checks explicit targets once without a REST client and retains failures', async t => {
  const { options, declaration } = setup(t, 'appledouble');
  const base = 'https://github.com/test/SDK/releases/download/v1/';
  const first = declaration.replace('https://example.org/a.zip', base + 'Kit.zip');
  writeFileSync(options.file, first + ',\n' + first.replaceAll('Kit', 'Two'));
  const calls = [];
  const report = await runCheck({ file: options.file, targets: ['Kit', 'Two', 'Kit', 'Missing'],
    verifyHosted: true, rejectAppleDouble: true }, null, async url => {
    calls.push(url);
    return new Response(url.endsWith('Kit.zip') ? 'different' : readFileSync(options.archive));
  });
  assert.deepEqual(calls, [base + 'Kit.zip', base + 'Two.zip']);
  assert.deepEqual(report.results.map(r => r.status), ['MISMATCH', 'ERROR', 'UNKNOWN']);
  assert.equal(report.results[1].appleDoubleCount, 2);
  assert.equal(report.exitCode, 3);
});
