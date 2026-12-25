import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { inspectHosted, publicZip } from '../src/hosted.mjs';
import { runCheck } from '../src/run.mjs';
import { terminal, summary } from '../src/report.mjs';

const url = 'https://github.com/test/kit/releases/download/v1.0/Kit.zip';
const cdn = 'https://release-assets.githubusercontent.com/assets/123?signature=temporary';
const bytes = Buffer.from('test contents');
const digest = createHash('sha256').update(bytes).digest('hex');
const redirect = location => new Response(null, { status: 302, headers: { location } });
function prepare(t, link = url, hash = digest) {
  const dir = mkdtempSync(join(tmpdir(), 'hosted-test-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const file = join(dir, 'Package.swift');
  writeFileSync(file, '.binaryTarget(name: "Kit", url: "' + link + '", checksum: "' + hash + '")');
  return { file, targets: ['Kit'], verifyHosted: true };
}

test('downloads only the declared public asset and removes its private temporary copy', async () => {
  const calls = [];
  let path;
  const result = await inspectHosted(url, digest.toUpperCase(), file => {
    path = file;
    assert.deepEqual(readFileSync(file), bytes);
    return { actual: digest, structure: 'VALID' };
  }, async (link, options) => {
    calls.push([link, options.credentials, options.redirect, Object.keys(options.headers).sort()]);
    return link === url ? redirect(cdn) : new Response(bytes);
  });
  assert.equal(result.actual, digest);
  assert.equal(existsSync(path), false);
  assert.deepEqual(calls, [url, cdn].map(link => [link, 'omit', 'manual', ['Accept-Encoding', 'User-Agent']]));
});

test('mismatched bytes never reach the archive parser', async t => {
  const report = await runCheck(prepare(t, url, '0'.repeat(64)), null, async () => new Response(bytes));
  assert.equal(report.exitCode, 1);
  assert.equal(report.results[0].structure, 'NOT_CHECKED');
  assert.equal(report.results[0].digestMatches, false);
  assert.equal(report.results[0].actual, digest);
  assert.match(terminal(report), /ZIP +[a-f0-9]{64}/);
});

test('bad pins and unsupported URLs do not cause a download or echo credentials', async t => {
  let calls = 0;
  const base = 'https://github.com/test/kit/releases/download/';
  for (const bad of ['http://github.com/test/kit/releases/download/v1/Kit.zip',
    'https://example.org/Kit.zip', url + '?secret=token', url + '.txt', base + 'v1.0/%2E%2E',
    'https://user:secret@github.com/test/kit/releases/download/v1.0/Kit.zip', base + '../Kit.zip']) {
    assert.equal(publicZip(bad), false);
    const report = await runCheck(prepare(t, bad), null, async () => calls++);
    assert.equal(report.exitCode, 2);
    assert.doesNotMatch(JSON.stringify(report) + terminal(report) + summary(report), /secret/);
  }
  assert.equal((await runCheck(prepare(t, url, 'bad'), null, async () => calls++)).exitCode, 2);
  assert.equal(calls, 0);
});

test('redirects stay on the release CDN, stop at the hop limit and never leak signed URLs', async t => {
  for (const location of ['https://example.org/token', 'http://objects.githubusercontent.com/token',
    'https://objects.githubusercontent.com:4000/token', 'https://user@objects.githubusercontent.com/token', '/relative']) {
    let calls = 0;
    const report = await runCheck(prepare(t), null, async () => { calls++; return redirect(location); });
    assert.equal(calls, 1);
    assert.equal(report.exitCode, 3);
    assert.doesNotMatch(JSON.stringify(report), /token/);
  }
  const loop = await runCheck(prepare(t), null, async () => redirect(cdn));
  assert.match(loop.results[0].reason, /Too many/);
  const failed = await runCheck(prepare(t), null, async link => {
    if (link === url) return redirect(cdn);
    throw new Error('failed to read ' + link);
  });
  assert.equal(failed.exitCode, 3);
  assert.doesNotMatch(JSON.stringify(failed), /signature/);
});

test('partial responses, wrong lengths, oversized streams and transfer encodings fail closed', async () => {
  for (const [response, reason] of [
    [new Response(bytes, { status: 206 }), /HTTP 206/],
    [new Response(null, { status: 404 }), /HTTP 404/],
    [new Response(bytes, { headers: { 'content-length': 1 } }), /length/],
    [new Response(bytes, { headers: { 'content-length': 'abc' } }), /length/],
    [new Response(bytes, { headers: { 'content-length': 100 } }), /limit/],
    [new Response(bytes, { headers: { 'content-encoding': 'gzip' } }), /encoding/],
    [new Response(Buffer.alloc(32)), /limit/],
  ]) {
    await assert.rejects(inspectHosted(url, digest, assert.fail, async () => response, 16), reason);
  }
  const ok = await inspectHosted(url, digest, () => ({ actual: digest, structure: 'VALID' }),
    async () => new Response(bytes, { headers: { 'content-encoding': 'IDENTITY' } }));
  assert.equal(ok.structure, 'VALID');
});

test('inspection errors propagate cleanly without masking Python or timeout diagnostics', async () => {
  await assert.rejects(
    inspectHosted(url, digest, () => { throw new Error('Archive inspection failed. Check that Python 3.9+ is on PATH.'); },
      async () => new Response(bytes)),
    /Python 3\.9\+/
  );
});

test('hosted verification requires 1 to 10 explicit targets and an unambiguous source', async t => {
  const input = prepare(t);
  for (const change of [{ targets: [] }, { targets: Array.from({ length: 11 }, (_, i) => String(i)) }, { repo: 'a/b' }, { refs: ['v1'] },
    { archive: 'Kit.zip' }, { requireSameTag: true }]) {
    await assert.rejects(runCheck({ ...input, ...change }), /one --target|either|Same-tag/);
  }
  writeFileSync(input.file, readFileSync(input.file), { flag: 'a' });
  assert.equal((await runCheck(input, null, assert.fail)).exitCode, 2);
});
