import test from 'node:test';
import assert from 'node:assert/strict';
import { check } from '../src/check.mjs';
import { github } from '../src/github.mjs';
import { summary, terminal } from '../src/report.mjs';
import { runCheck } from '../src/run.mjs';

const pin = 'a'.repeat(64);
const manifest = url => '.binaryTarget(name: "SDK", url: "' + url + '", checksum: "' + pin + '")';

async function run({ tag = '1.0.1', assetTag = '1.0.0', hostRepo = 'acme/SDK',
  digest = 'sha256:' + pin, code = 200, strict = true } = {}) {
  const url = 'https://github.com/' + hostRepo + '/releases/download/' + encodeURIComponent(assetTag) + '/SDK.zip';
  const requests = [];
  const api = github({ request: async endpoint => {
    requests.push(endpoint);
    if (endpoint.includes('/contents/')) return Response.json({
      type: 'file', encoding: 'base64', content: Buffer.from(manifest(url)).toString('base64'),
    });
    return Response.json({ assets: [{ state: 'uploaded', browser_download_url: url, digest }] }, { status: code });
  } });
  const report = await check({ repo: 'Acme/sdk', refs: [tag], requireSameTag: strict }, api);
  assert.equal(requests.length, 2);
  assert.equal(new URL(requests[0]).searchParams.get('ref'), (strict ? 'refs/tags/' : '') + tag);
  assert.equal(requests[1], 'https://api.github.com/repos/' + hostRepo + '/releases/tags/' + encodeURIComponent(assetTag));
  return report;
}

test('a stale release with a correct digest only fails when same-tag checking is requested', async () => {
  const previous = await run({ strict: false });
  assert.equal(previous.exitCode, 0);
  assert.ok(!('tagCheck' in previous.results[0]));
  const report = await run();
  assert.equal(report.requireSameTag, true);
  assert.equal(report.exitCode, 1);
  assert.equal(report.counts.MISMATCH, 1);
  const [row] = report.results;
  assert.equal(row.tagCheck, 'MISMATCH');
  assert.equal(row.digestMatches, true);
  assert.equal(row.releaseTag, '1.0.0');
  assert.equal(row.actual, row.expected);
  for (const render of [summary, terminal]) {
    assert.match(render(report), /Tag mismatch.*1\.0\.1.*1\.0\.0/);
    assert.match(render(report), /SHA-256 matches/);
  }
});

test('tag names are exact and URL-decoded while repository case is ignored', async () => {
  const same = await run({ tag: 'sdk/v1+build', assetTag: 'sdk/v1+build' });
  assert.equal(same.results[0].tagCheck, 'MATCH');
  assert.equal(same.exitCode, 0);
  for (const tag of ['v1.0.0', 'V1', 'release/1']) {
    const result = await run({ tag, assetTag: tag === 'V1' ? 'v1' : '1.0.0' });
    assert.equal(result.exitCode, 1);
  }
});

test('external dependencies keep their own tags and still need a matching checksum', async () => {
  const external = await run({ hostRepo: 'acme/runtime' });
  assert.equal(external.results[0].tagCheck, 'EXTERNAL');
  assert.equal(external.exitCode, 0);
  assert.match(terminal(external), /tag comparison skipped/);
  const bad = await run({ hostRepo: 'acme/runtime', digest: 'sha256:' + 'b'.repeat(64) });
  assert.equal(bad.exitCode, 1);
  assert.equal(bad.results[0].digestMatches, false);
  assert.equal(bad.results[0].tagCheck, 'EXTERNAL');
});

test('retain missing digest and API error evidence independently of the tag comparison', async () => {
  const mismatch = await run({ digest: null });
  assert.equal(mismatch.results[0].digestMatches, null);
  assert.match(mismatch.results[0].reason, /digest/);
  assert.equal(mismatch.exitCode, 1);
  const missing = await run({ tag: '1.0.0', digest: null });
  assert.equal(missing.exitCode, 2);
  const error = await run({ code: 404 });
  assert.equal(error.exitCode, 3);
  assert.match(error.results[0].reason, /404/);
  assert.equal(error.results[0].tagCheck, 'MISMATCH');
});

test('each tag has an independent result even when sharing a release', async () => {
  const url = 'https://github.com/a/b/releases/download/v1/SDK.zip';
  const api = { manifest: async () => manifest(url), release: async () => ({
    assets: new Map([[url, { state: 'uploaded', digest: 'sha256:' + pin }]]),
  }) };
  const result = await check({ repo: 'a/b', refs: ['v1', 'v2', 'v1'], requireSameTag: true }, api);
  assert.deepEqual(result.results.map(r => [r.ref, r.status]), [['v1', 'MATCH'], ['v2', 'MISMATCH']]);
  assert.equal(result.exitCode, 1);
});

test('same-tag checking requires explicit remote tags and rejects archive mode before I/O', async () => {
  for (const fields of [{}, { repo: 'a/b' }, { repo: 'a/b', refs: ['refs/heads/main'] },
    { repo: 'a/b', refs: [' '] }, { archive: 'SDK.zip', targets: ['SDK'] }]) {
    await assert.rejects(runCheck({ ...fields, requireSameTag: true }, {}), /Same-tag/);
  }
});
