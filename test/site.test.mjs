import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';

execFileSync(process.execPath, ['scripts/build-site.mjs']);
const { packageInput, sourceLink } = await import('../_site/input.mjs');
const { check } = await import('../_site/src/check.mjs');
const { github } = await import('../_site/src/github.mjs');

test('the built site publishes only the checker and three shared modules', () => {
  assert.deepEqual(readdirSync('_site').sort(),
    ['app.mjs', 'index.html', 'input.mjs', 'mark.svg', 'package.svg', 'src', 'styles.css']);
  assert.deepEqual(readdirSync('_site/src').sort(), ['check.mjs', 'github.mjs', 'swift.mjs']);
  for (const name of readdirSync('_site/src')) {
    assert.deepEqual(readFileSync('_site/src/' + name), readFileSync('src/' + name));
  }
  assert.match(readFileSync('_site/index.html', 'utf8'), /connect-src https:\/\/api.github.com;/);
});

test('the form accepts public GitHub repo links and exact selectors', () => {
  for (const repository of ['https://github.com/a/b.git', 'github.com/a/b/', 'a/b']) {
    assert.deepEqual(packageInput({ repository }), { repo: 'a/b', refs: [], file: 'Package.swift', targets: [] });
  }
  assert.deepEqual(packageInput({ repository: 'a/b', version: 'release/v1', path: 'SDK/Package.swift', target: 'Kit' }),
    { repo: 'a/b', refs: ['release/v1'], file: 'SDK/Package.swift', targets: ['Kit'] });
  assert.equal(sourceLink({ repo: 'a/b', ref: 'v1', file: 'SDK/Package.swift', line: 4 }),
    'https://github.com/a/b/blob/v1/SDK/Package.swift#L4');
});

test('bad domains, URL credentials and paths cannot become API endpoints', () => {
  for (const repository of ['https://example.com/a/b', 'https://github.com@evil.test/a/b', 'a/b?token=abc', 'https://github.com/u/r/tree/main', 'a/..']) {
    assert.throws(() => packageInput({ repository }), /public GitHub/);
  }
  assert.throws(() => packageInput({ repository: 'a/b', path: '../Package.swift' }), /relative/);
  assert.throws(() => packageInput({ repository: 'a/b', version: 'v1?ref=foo' }), /commit/);
});

test('anonymous web check decodes UTF-8 and compares metadata without retrieving archives', async () => {
  const url = 'https://github.com/a/b/releases/download/v1/kit.zip';
  const digest = '4'.repeat(64);
  const manifest = '.binaryTarget(name: "বাংলা", url: "' + url + '", checksum: "' + digest + '")';
  const calls = [];
  const api = github({ signal: new AbortController().signal, request: async (endpoint, options) => {
    calls.push([endpoint, options.credentials, options.headers.Authorization]);
    if (calls.length === 1) return Response.json({ type: 'file', encoding: 'base64', content: Buffer.from(manifest).toString('base64') });
    return Response.json({ assets: [{ state: 'uploaded', digest: 'sha256:' + digest, browser_download_url: url }] });
  } });
  const report = await check(packageInput({ repository: 'https://github.com/a/b' }), api);
  assert.equal(report.exitCode, 0);
  assert.equal(report.results[0].target, 'বাংলা');
  assert.deepEqual(calls, [
    ['https://api.github.com/repos/a/b/contents/Package.swift', 'omit', undefined],
    ['https://api.github.com/repos/a/b/releases/tags/v1', 'omit', undefined],
  ]);
});
