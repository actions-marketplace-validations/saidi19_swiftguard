import test, { after } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';

const out = mkdtempSync(join(tmpdir(), 'swiftguard-site-'));
after(() => rmSync(out, { recursive: true, force: true }));
execFileSync(process.execPath, ['scripts/build-site.mjs', out]);
const html = readFileSync(join(out, 'index.html'), 'utf8');
const folder = html.match(/src="\.\/(assets\/[a-f0-9]{20})\/app\.mjs"/)[1];
const build = join(out, folder);
const loadModule = name => import(pathToFileURL(join(build, name)));
const { packageInput, sourceLink, sharedInput, shareText } = await loadModule('input.mjs');
const { check } = await loadModule('src/check.mjs');
const { github } = await loadModule('src/github.mjs');
const { workflowFor } = await loadModule('workflow.mjs');

test('manual workflow uses an editable checked version, the exact selectors and a pinned Action', () => {
  const input = packageInput({ repository: 'a/b', version: '1.20', path: 'SDK/Package.swift',
    target: "Kit's library: macOS", requireSameTag: true });
  const yaml = workflowFor(input);
  assert.match(yaml, /on:\n  workflow_dispatch:\n/);
  assert.match(yaml, /required: true\n        default: '1.20'/);
  assert.match(yaml, /uses: saidi19\/swiftguard@[a-f0-9]{40} # v0\.6\.0/);
  assert.match(yaml, /permissions:\n  contents: read\n/);
  assert.ok(yaml.includes('refs: ${{ inputs.version }}'));
  assert.ok(yaml.includes("repository: 'a/b'"));
  assert.ok(yaml.includes("manifest: 'SDK/Package.swift'"));
  assert.ok(yaml.includes("targets: 'Kit''s library: macOS'"));
  assert.ok(yaml.includes("require_same_tag: true"));
  assert.doesNotMatch(yaml, /run:|write|checkout|secrets|release:/);
});

test('default branch and no target are preserved without a fake version', () => {
  const yaml = workflowFor(packageInput({ repository: 'a/b' }));
  assert.match(yaml, /required: false/);
  assert.doesNotMatch(yaml, /default:|manifest:|targets:|require_same_tag:/);
});

test('publishing checks only the host repo and reads the new release tag', () => {
  const input = packageInput({ repository: 'a/b', version: 'v1', requireSameTag: true });
  const yaml = workflowFor(input, 'release');
  assert.ok(yaml.includes('release:\n    types: [published]'));
  assert.ok(yaml.includes("if: github.repository == 'a/b'"));
  assert.ok(yaml.includes('refs: ${{ github.event.release.tag_name }}'));
  assert.ok(yaml.includes('require_same_tag: true'));
  assert.doesNotMatch(yaml, /workflow_dispatch|v1|inputs\.|run:|write/);
  assert.throws(() => workflowFor(input, 'push'), /trigger/);
});

test('shared settings cannot insert expressions, hidden lines or invisible direction changes into YAML', () => {
  for (const [key, value] of [['target', '${{ github.actor }}'], ['path', '${{x}}.swift'],
    ['version', 'v${{x}}'], ['target', 'A\u0085B'], ['target', 'A\u2028B'], ['target', 'A\u202eB']]) {
    const input = sharedInput('#repo=a%2Fb&' + (key === 'version' ? 'ref' : key) + '=' + encodeURIComponent(value));
    assert.throws(() => workflowFor(input), /markers or control/);
    if (key !== 'version') assert.throws(() => workflowFor(input, 'release'), /markers or control/);
  }
});

test('the built site publishes only the checker and three shared modules', () => {
  assert.deepEqual(readdirSync(out).sort(), [
    'assets', 'check.svg', 'checksum-mismatch.html', 'index.html', 'mark.svg',
    'missing-digest.html', 'package.svg', 'sitemap.xml', 'xcframework-zip.html',
  ]);
  assert.ok(html.includes('href="./' + folder + '/styles.css"'));
  assert.deepEqual(readdirSync(build).sort(), ['app.mjs', 'input.mjs', 'local.mjs', 'src', 'styles.css', 'workflow.mjs']);
  assert.deepEqual(readdirSync(build + '/src').sort(), ['check.mjs', 'github.mjs', 'swift.mjs']);
  for (const name of readdirSync(build + '/src')) {
    assert.deepEqual(readFileSync(build + '/src/' + name), readFileSync('src/' + name));
  }
  assert.match(html, /connect-src https:\/\/api.github.com;/);
  execFileSync(process.execPath, ['scripts/build-site.mjs', out]);
  assert.equal(readdirSync(join(out, 'assets')).length, 1);
});

test('share links carry only inputs and the README badge never promises a passing check', () => {
  const input = packageInput({ repository: 'acme/pkg', version: 'release/v1', path: 'SDK/Package.swift', target: 'Kit) [a](url)' });
  const share = shareText(input, { MATCH: 1, MISMATCH: 2, UNKNOWN: 0, ERROR: 0 }, '2026-12-13');
  assert.deepEqual(sharedInput(new URL(share.link).hash), input);
  assert.match(share.report, /2 mismatched/);
  assert.doesNotMatch(share.badge, /pass|matched|Kit\)/i);
  assert.doesNotMatch(share.link, /2026|MATCH/);
  assert.equal(sharedInput('#guide'), null);
  assert.throws(() => sharedInput('#repo=github.com%40example.com/x/y'));
  assert.throws(() => sharedInput('#repo=a/b&path=..%2Ffoo'));
  assert.throws(() => sharedInput('#repo=a/b&target=%0a'));
  assert.throws(() => sharedInput('#repo=a/b&target=' + 'a'.repeat(256)));
});

test('the form accepts public GitHub repo links and exact selectors', () => {
  for (const repository of ['https://github.com/a/b.git', 'https://www.github.com/a/b', 'github.com/a/b/', 'a/b']) {
    assert.deepEqual(packageInput({ repository }), { repo: 'a/b', refs: [], file: 'Package.swift', targets: [] });
  }
  assert.deepEqual(packageInput({ repository: 'a/b', version: 'release/v1', path: 'SDK/Package.swift', target: 'Kit' }),
    { repo: 'a/b', refs: ['release/v1'], file: 'SDK/Package.swift', targets: ['Kit'] });
  assert.deepEqual(sharedInput('#ref=4.6.1&repo=airbnb%2Flottie-spm'),
    { repo: 'airbnb/lottie-spm', refs: ['4.6.1'], file: 'Package.swift', targets: [] });
  assert.equal(sourceLink({ repo: 'a/b', ref: 'v1', file: 'SDK/Package.swift', line: 4 }),
    'https://github.com/a/b/blob/v1/SDK/Package.swift#L4');
  assert.equal(sourceLink({ repo: 'a/b', ref: 'release/v1+2', file: 'SDK/Package.swift', line: 4 }),
    'https://github.com/a/b/blob/release/v1%2B2/SDK/Package.swift#L4');
  assert.equal(sourceLink({ repo: 'a/b', ref: 'a/../b', file: 'Package.swift', line: 4 }), null);
});

test('bad domains, URL credentials and paths cannot become API endpoints', () => {
  for (const repository of ['https://example.com/a/b', 'https://github.com@evil.test/a/b', 'a/b?token=abc', 'https://github.com/u/r/tree/main', 'a/..']) {
    assert.throws(() => packageInput({ repository }), /public GitHub/);
  }
  assert.throws(() => packageInput({ repository: 'a/b', path: '../Package.swift' }), /relative/);
  for (const version of ['v1?ref=foo', '/v1', 'a//b']) {
    assert.throws(() => packageInput({ repository: 'a/b', version }), /commit/);
  }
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

test('the explicit release tag check survives shared links and reports', () => {
  const input = packageInput({ repository: 'acme/sdk', version: '1.2.0', requireSameTag: true });
  const share = shareText(input, { MATCH: 0, MISMATCH: 1, UNKNOWN: 0, ERROR: 0 }, '2026-12-13');
  assert.match(share.report, /tag check enabled/);
  assert.match(share.link, /sameTag=1/);
  assert.deepEqual(sharedInput(new URL(share.link).hash), input);
  assert.throws(() => sharedInput('#repo=acme/sdk&sameTag=1'), /tag name/);
  assert.throws(() => sharedInput('#repo=acme/sdk&ref=v1&sameTag=false'), /same-tag/);
  assert.throws(() => sharedInput('#repo=acme/sdk&ref=v1&sameTag=1&sameTag=1'), /same-tag/);
});

test('local comparisons use the original bytes and reject large files before reading', async () => {
  const { sha256, compare } = await loadModule('local.mjs');
  const digest = await sha256(new Blob(['abc']));
  assert.equal(digest, 'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
  assert.equal(compare(digest, ' ' + digest.toUpperCase()), 'Match');
  assert.equal(compare(digest, '0'.repeat(64)), 'Mismatch');
  assert.match(compare(digest, 'z'.repeat(64)), /hexadecimal/);
  assert.match(compare(digest, ''), /Paste/);
  await assert.rejects(sha256(new Blob()), /nonempty/);
  await assert.rejects(sha256({ size: 50 * 1024 ** 2 + 1 }), /exceeds/);
});

test('each guide is discoverable with its own title, description and canonical URL', () => {
  const read = name => readFileSync(join(out, name), 'utf8');
  const sitemap = read('sitemap.xml');
  const titles = new Set(), descriptions = new Set();
  const pages = ['index', 'checksum-mismatch', 'missing-digest', 'xcframework-zip'];
  assert.equal(sitemap.match(/<loc>/g).length, pages.length);
  for (const page of pages) {
    const body = read(page + '.html');
    const url = 'https://saidi19.github.io/swiftguard/' + (page === 'index' ? '' : page + '.html');
    assert.ok(sitemap.includes('<loc>' + url + '</loc>'));
    assert.ok(body.includes('rel="canonical" href="' + url + '"'));
    assert.ok(body.includes('property="og:url" content="' + url + '"'));
    assert.ok(read('index.html').includes('href="' + (page === 'index' ? './' : page + '.html') + '"'));
    assert.doesNotMatch(body, /@(url|description|title|body)\b/);
    titles.add(body.match(/<title>([^<]+)</)[1]);
    descriptions.add(body.match(/name="description" content="([^"]+)"/)[1]);
  }
  assert.equal(titles.size, pages.length);
  assert.equal(descriptions.size, pages.length);
});
