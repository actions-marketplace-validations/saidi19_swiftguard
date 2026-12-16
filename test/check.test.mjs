import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { github, releasePath } from '../src/github.mjs';
import { check } from '../src/check.mjs';

const records = JSON.parse(readFileSync(new URL('fixtures/digests.json', import.meta.url)));
const url = 'https://github.com/example/kit/releases/download/v1/Foo.zip';
const hash = 'a'.repeat(64);
const sample = '.binaryTarget(name: "Foo", url: "' + url + '", checksum: "' + hash + '")';
const asset = { state: 'uploaded', browser_download_url: url, digest: 'sha256:' + hash };
const file = text => Response.json({ type: 'file', encoding: 'base64', content: Buffer.from(text).toString('base64') });

for (const [ref, repo, releases, tag, count, outcome] of [
  ['0.20.36', 'RunanywhereAI/runanywhere-swift', 'RunanywhereAI/runanywhere-sdks', 'v0.20.36', 6, 'MATCH'],
  ['0.20.37', 'RunanywhereAI/runanywhere-swift', 'RunanywhereAI/runanywhere-sdks', 'v0.20.37', 6, 'MISMATCH'],
  ['4.6.1', 'airbnb/lottie-spm', 'airbnb/lottie-ios', '4.6.1', 1, 'MATCH'],
]) {
  test('replays ' + count + ' ' + repo + ' targets at ' + ref + ' with a single release lookup', async () => {
    const rows = records.filter(row => row[0] === ref);
    const base = 'https://github.com/' + releases + '/releases/download/';
    const manifest = [
      'let tag = "' + tag + '"',
      'let baseURL = "' + base + '\\(tag)"',
      'let targets: [Target] = [',
      ...rows.map(([, name, filename, checksum]) =>
        '.binaryTarget(name: "' + name + '", url: "\\(baseURL)/' + filename + '", checksum: "' + checksum + '"),'),
      ']',
    ].join('\n');
    const assets = rows.map(([, , filename, , digest]) => ({
      state: 'uploaded', browser_download_url: base + tag + '/' + filename, digest: 'sha256:' + digest,
    }));
    const calls = [];
    const api = github({ request: async (endpoint, options) => {
      calls.push([endpoint, options.redirect]);
      return calls.length === 1 ? file(manifest) : Response.json({ assets });
    } });
    const report = await check({ repo, refs: [ref, ref] }, api);
    assert.equal(report.results.length, count);
    assert.equal(report.counts[outcome], count);
    assert.equal(report.exitCode, outcome === 'MATCH' ? 0 : 1);
    assert.deepEqual(calls, [
      ['https://api.github.com/repos/' + repo + '/contents/Package.swift?ref=' + ref, 'error'],
      ['https://api.github.com/repos/' + releases + '/releases/tags/' + tag, 'error'],
    ]);
  });
}

async function run(source, release) {
  const api = github({ request: async endpoint => endpoint.includes('/contents/') ? file(source) : release() });
  return check({ repo: 'example/kit' }, api);
}

test('missing, renamed, incomplete or unverifiable assets never pass', async () => {
  for (const assets of [[], [{ ...asset, browser_download_url: url + '.bak' }],
    [{ ...asset, state: 'starter' }], [{ ...asset, digest: null }], [{ ...asset, digest: 'sha256:bad' }]]) {
    const report = await run(sample, () => Response.json({ assets }));
    assert.equal(report.exitCode, 2);
    assert.equal(report.counts.UNKNOWN, 1);
  }
});

test('missing declarations, malformed Swift and unsupported URLs are inconclusive without release requests', async () => {
  for (const source of ['', '/* missing end', '.binaryTarget(name: "L", path: "foo")',
    sample.replace(hash, 'bad'), sample.replace(url, 'https://example.org/Foo.zip')]) {
    const report = await run(source, () => { throw new Error('unexpected network'); });
    assert.equal(report.exitCode, 2);
  }
});

test('unavailable GitHub API reports errors, caches failed lookups and never returns MATCH', async () => {
  for (const response of [
    () => new Response('', { status: 404 }),
    () => new Response('', { status: 403, headers: { 'x-ratelimit-remaining': '0' } }),
    () => { throw new Error('offline'); },
    () => Response.json({}),
  ]) {
    let calls = 0;
    const report = await run(sample + ',\n' + sample, () => { calls++; return response(); });
    assert.equal(calls, 1);
    assert.equal(report.counts.ERROR, 2);
    assert.equal(report.exitCode, 3);
  }
});

test('keeps checking after a missing ref, preserves per-ref results and encodes paths', async () => {
  const paths = [];
  const api = github({ request: async endpoint => {
    paths.push(endpoint);
    if (endpoint.includes('old')) return new Response('', { status: 404 });
    return endpoint.includes('/contents/') ? file(sample) : Response.json({ assets: [asset] });
  } });
  const report = await check({ repo: 'a/b', file: 'sdk/Package.swift', refs: ['old', 'release/2'] }, api);
  assert.match(paths[1], /sdk\/Package.swift\?ref=release%2F2$/);
  assert.deepEqual(report.results.map(r => r.status), ['ERROR', 'MATCH']);
  assert.equal(report.exitCode, 3);
});

test('mismatches remain visible alongside unsupported URLs', async () => {
  const report = await run(sample + ',\n' + sample.replace(url, 'dynamic'), () =>
    Response.json({ assets: [{ ...asset, digest: 'sha256:' + 'b'.repeat(64) }] }));
  assert.equal(report.exitCode, 1);
  assert.deepEqual(report.counts, { MATCH: 0, MISMATCH: 1, UNKNOWN: 1, ERROR: 0 });
});

test('restricts lookup paths to GitHub releases and checks relative manifest paths', async () => {
  for (const invalid of ['http://github.com/x/y/releases/download/a/b', url + '?raw=1',
    url.replace('github.com', 'github.com.example.org'), url.replace('/v1/', '/%2e%2e/'),
    url.replace('/kit/', '/../'), url.replace('v1', '%zz')]) {
    assert.equal(releasePath(invalid), null);
  }
  assert.equal(releasePath(url.replace('v1', 'ios%2Fv1')), '/repos/example/kit/releases/tags/ios%2Fv1');
  await assert.rejects(github().manifest('x/y', 'a', '../foo'), /relative manifest/);
  await assert.rejects(github().manifest('x/..', 'a', 'foo'), /repository/);
  await assert.rejects(check({ refs: ['bad'] }, {}), /requires/);
});

test('a helper argument with the same name as a constant never produces an online match', async () => {
  const manifest = [
    'let pin = "' + 'a'.repeat(64) + '"',
    'func kit(pin: String) -> Target {',
    '  .binaryTarget(name: "Kit", url: "https://github.com/a/b/releases/download/v1/Kit.zip", checksum: pin)',
    '}',
    'let package = Package(name: "Kit", targets: [kit(pin: "' + '0'.repeat(64) + '")])',
  ].join('\n');
  let calls = 0;
  const report = await check({ repo: 'a/b' }, {
    manifest: async () => manifest,
    release: async () => { calls++; throw new Error('unexpected network lookup'); },
  });
  assert.equal(calls, 0);
  assert.equal(report.exitCode, 2);
  assert.equal(report.results[0].status, 'UNKNOWN');
});

test('owner and repository case differences still match while tags and filenames stay exact', async () => {
  const manifest = sample.replace('example/kit', 'Example/Kit');
  const matched = await run(manifest, () => Response.json({ assets: [asset] }));
  assert.equal(matched.exitCode, 0);
  assert.equal(matched.results[0].status, 'MATCH');
  for (const changed of [sample.replace('/v1/', '/V1/'), sample.replace('Foo.zip', 'foo.zip')]) {
    const report = await run(changed, () => Response.json({ assets: [asset] }));
    assert.equal(report.exitCode, 2);
    assert.match(report.results[0].reason, /exact URL/);
  }
});
