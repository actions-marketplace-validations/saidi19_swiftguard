import test from 'node:test';
import assert from 'node:assert/strict';
import { parseManifest } from '../src/swift.mjs';

test('resolves typed constants, comments, multiline concatenation and interpolation', () => {
  const source = [
    'let version: String = "1.2.3"',
    'let base =',
    '   "https://github.com/x/y/releases/download/v\\(version)"',
    'let checksum = "abc" +',
    '    "def"',
    'let target = Target.binaryTarget(',
    '    name: "Example", // .binaryTarget()',
    '    url: base + "/app.zip",',
    '    checksum: /* old, /* nested */ ) */ checksum,',
    ')',
  ].join('\r\n');
  assert.deepEqual(parseManifest(source), [{
    target: 'Example', line: 9, expected: 'abcdef',
    url: 'https://github.com/x/y/releases/download/v1.2.3/app.zip',
  }]);
});

test('skips comments, text, and local binaries', () => {
  assert.deepEqual(parseManifest([
    '// .binaryTarget(name: "fake")',
    '/* .binaryTarget() */',
    'let docs = ".binaryTarget()"',
    'let notes = #".binaryTarget()"#',
    'let more = """\n.binaryTarget()\n"""',
    '.binaryTarget(name: "Local", path: "local.xcframework")',
  ].join('\n')), []);
});

test('does not guess unresolved expressions or drop later declarations', () => {
  const manifest = [
    'var v = "1.0"',
    'let base = "https://example.org/\\(v)"',
    '.binaryTarget(name: name, url: base, checksum: hash(1, nested(x: 2))),',
    '.binaryTarget(name: "Two", url: "a", checksum: "b")',
  ].join('\n');
  const [first, second] = parseManifest(manifest);
  assert.equal(first.url, null);
  assert.equal(first.expected, null);
  assert.equal(second.target, 'Two');
  assert.equal(second.expected, 'b');
});

for (const [kind, definition] of [
  ['function', 'let version = "1".uppercased()'],
  ['duplicate', 'let version = "1"\nlet version = "2"'],
  ['runtime', 'let version = ProcessInfo.processInfo.environment["TAG"]'],
  ['conditional', '#if os(macOS)\nlet version = "1"\n#endif'],
  ['ternary', 'let version = condition ? "1" : "2"'],
  ['multiline method', 'let version = "1"\n  .replacingOccurrences(of: "1", with: "2")'],
]) {
  test('leaves ' + kind + ' unresolved', () => {
    const [target] = parseManifest(definition + '\nlet t = Target.binaryTarget(name: "A", url: "\\(version)", checksum: "x")');
    assert.equal(target.url, null);
  });
}

test('rejects malformed source instead of validating a partial manifest', () => {
  for (const input of ['/* unfinished', '"unfinished', '.binaryTarget(', '.binaryTarget(]']) {
    assert.throws(() => parseManifest(input), /Unclosed|Unbalanced/);
  }
});

test('a helper parameter or closure binding cannot inherit the top-level checksum or URL', () => {
  const [helper, closure, direct] = parseManifest([
    'let pin = "global"',
    'let tag = "v1"',
    'func makeKit(pin: String) -> Target {',
    '  .binaryTarget(name: "Demo", url: "https://example.org/Demo.zip", checksum: pin)',
    '}',
    'let kits = tags.map { tag in',
    '  Target.binaryTarget(name: "Kit", url: "https://example.org/\\(tag)/a.zip", checksum: "literal")',
    '}',
    'let remote = Target.binaryTarget(name: "Direct", url: "https://example.org/\\(tag)/a.zip", checksum: pin)',
  ].join('\n'));
  assert.equal(helper.expected, null);
  assert.equal(helper.url, 'https://example.org/Demo.zip');
  assert.equal(closure.url, null);
  assert.equal(closure.expected, 'literal');
  assert.equal(direct.expected, 'global');
  assert.equal(direct.url, 'https://example.org/v1/a.zip');
});

test('nested literal declarations still resolve and local names do not replace later constants', () => {
  const [inner, outer] = parseManifest([
    'let name = "Outer"',
    'func factory() -> Target {',
    '  let name = "Different"',
    '  return Target.binaryTarget(name: "Inner", url: "a" + "b", checksum: "inner")',
    '}',
    'let t = Target.binaryTarget(name: name, url: "x", checksum: "outer")',
  ].join('\n'));
  assert.equal(inner.target, 'Inner');
  assert.equal(inner.url, 'ab');
  assert.equal(outer.target, 'Outer');
});

test('a constant followed by a next-line bracketed statement still resolves', () => {
  const [target] = parseManifest([
    'let pin = "' + 'a'.repeat(64) + '"',
    '[1, 2].forEach { _ in }',
    '.binaryTarget(name: "Kit", url: "https://example.org/Kit.zip", checksum: pin)',
  ].join('\n'));
  assert.equal(target.expected, 'a'.repeat(64));
});
