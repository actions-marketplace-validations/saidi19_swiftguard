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
