import test from 'node:test';
import assert from 'node:assert/strict';
import { github } from '../src/github.mjs';
import { check } from '../src/check.mjs';
import { summary, terminal } from '../src/report.mjs';

const hash = '1'.repeat(64);
const other = 'a'.repeat(64);
const base = 'https://github.com/x/y/releases/download/v1/';
const published = '2026-09-23T01:42:39Z';
const created = '2026-10-28T13:00:00Z';

function archive(name, digest) {
  return { name, digest: 'sha256:' + digest, browser_download_url: base + name, state: 'uploaded', created_at: created };
}

const source = '.binaryTarget(name: "Kit", url: "' + base + 'Kit.zip", checksum: "' + hash + '")';
const legacy = '.binaryTarget(name: "Old", url: "https://example.org/Old.zip", checksum: "' + hash + '")';

function fixture(manifests, assets) {
  const calls = [];
  const api = github({ request: async url => {
    calls.push(url);
    const ref = new URL(url).searchParams.get('ref');
    if (ref) return Response.json({ type: 'file', encoding: 'base64', content: Buffer.from(manifests[ref]).toString('base64') });
    return Response.json({ published_at: published, assets });
  } });
  const run = targets => check({ repo: 'x/y', refs: Object.keys(manifests), targets }, api);
  return { calls, run };
}

test('pin on another archive stays a mismatch and preserves both timestamps', async () => {
  const { run, calls } = fixture({ v1: source }, [
    archive('Kit.zip', other), archive('Kit-legacy.zip', hash), archive('different.zip', other),
    { ...archive('unfinished.zip', hash), state: 'starter' },
  ]);
  const report = await run();
  assert.equal(report.exitCode, 1);
  assert.equal(calls.length, 2);
  const [row] = report.results;
  assert.deepEqual(row.otherAssets, ['Kit-legacy.zip']);
  assert.equal(row.releasePublishedAt, published);
  assert.equal(row.assetCreatedAt, created);
  assert.equal(row.actual, other);
  for (const render of [terminal, summary]) {
    assert.match(render(report), /Kit-legacy\.zip/);
    assert.match(render(report), /Release published/);
    assert.match(render(report), /Asset created/);
  }
});

test('an alternate file can never stand in for a missing asset or digest', async () => {
  for (const assets of [[archive('other.zip', hash)], [archive('other.zip', hash), archive('Kit.zip', '')]]) {
    const { run } = fixture({ v1: source }, assets);
    const report = await run();
    assert.equal(report.exitCode, 2);
    assert.equal(report.results[0].status, 'UNKNOWN');
  }
});

test('multiple matching files are sorted, untrusted names are escaped, invalid dates are omitted', async () => {
  const { run } = fixture({ v1: source }, [
    { ...archive('Kit.zip', other), created_at: 'invalid' },
    archive('Z.zip', hash), archive('A|<b>\n::warning::zip', hash),
  ]);
  const report = await run();
  assert.equal(report.results[0].otherAssets[1], 'Z.zip');
  assert.doesNotMatch(terminal(report), /Asset created|\n::warning/);
  assert.doesNotMatch(summary(report), /A\|<b>/);
});

test('selected target scope appears in all reports and excludes unrelated failures', async () => {
  const { run, calls } = fixture({ v1: source + ',\n' + legacy }, [archive('Kit.zip', hash)]);
  const filtered = await run(['Kit', 'Kit']);
  assert.deepEqual(filtered.selectedTargets, ['Kit']);
  assert.equal(filtered.results.length, 1);
  assert.equal(filtered.exitCode, 0);
  assert.match(terminal(filtered), /Checking only Kit/);
  assert.match(summary(filtered), /Checking only <code>Kit/);
  const full = await run();
  assert.equal(full.exitCode, 2);
  assert.equal(full.results.length, 2);
  assert.equal('selectedTargets' in full, false);
  assert.equal(calls.filter(url => url.includes('/releases/')).length, 1);
});

test('missing targets fail per ref, including case changes and a renamed declaration', async () => {
  const { run } = fixture({ v1: source, v2: source.replace('"Kit"', '"Next"') }, [archive('Kit.zip', hash)]);
  const report = await run(['Kit', 'kit']);
  assert.equal(report.exitCode, 2);
  assert.deepEqual(report.results.map(r => [r.ref, r.target, r.status]), [
    ['v1', 'Kit', 'MATCH'], ['v1', 'kit', 'UNKNOWN'], ['v2', 'Kit', 'UNKNOWN'], ['v2', 'kit', 'UNKNOWN'],
  ]);
});

test('no release requests when no target matches and rejects invalid selectors', async () => {
  const { run, calls } = fixture({ v1: source }, []);
  assert.equal((await run(['Absent'])).exitCode, 2);
  assert.equal(calls.length, 1);
  for (const bad of ['', '  ', '(dynamic name)']) await assert.rejects(run([bad]), /target name/);
});

test('all declarations with the selected name are checked', async () => {
  const { run } = fixture({ v1: source + ',\n' + source.replace('Kit.zip', 'Alternate.zip') },
    [archive('Kit.zip', hash), archive('Alternate.zip', other)]);
  const report = await run(['Kit']);
  assert.equal(report.exitCode, 1);
  assert.deepEqual(report.results.map(r => r.status), ['MATCH', 'MISMATCH']);
});
