// Read declarations only. Never load a Package.swift into a Swift runtime.
const identifier = /^[a-zA-Z_][a-zA-Z_0-9]*$/;
const pairs = new Map([['(', ')'], ['[', ']'], ['{', '}']]);

function tokenize(source) {
  const tokens = [];
  const stack = [];
  const word = /[a-zA-Z_][a-zA-Z_0-9]*/y;
  let i = 0, line = 1;
  function advance(n = 1) {
    while (n-- > 0) if (source[i++] === '\n') line++;
  }
  while (i < source.length) {
    if (/\s/.test(source[i])) {
      advance();
      continue;
    }
    if (source.startsWith('//', i)) {
      while (i < source.length && source[i] !== '\n') advance();
      continue;
    }
    if (source.startsWith('/*', i)) {
      advance(2);
      let depth = 1;
      while (depth && i < source.length) {
        if (source.startsWith('/*', i)) { depth++; advance(2); }
        else if (source.startsWith('*/', i)) { depth--; advance(2); }
        else advance();
      }
      if (depth) throw new Error('Unclosed block comment');
      continue;
    }
    const start = i, startLine = line;
    let kind = 'symbol';
    while (source[i] === '#') i++;
    const hashes = i - start;
    if (source[i] === '"') {
      const quote = source.startsWith('"""', i) ? '"""' : '"';
      const end = quote + '#'.repeat(hashes);
      kind = hashes || quote.length === 3 ? 'unsupported' : 'string';
      advance(quote.length);
      while (i < source.length && !source.startsWith(end, i)) {
        if (source[i] === '\n' && quote.length === 1) throw new Error('Unclosed string on line ' + startLine);
        if (!hashes && source[i] === '\\') advance();
        advance();
      }
      if (i >= source.length) throw new Error('Unclosed string on line ' + startLine);
      advance(end.length);
    } else if (!hashes) {
      word.lastIndex = i;
      const match = word.exec(source);
      advance(match ? match[0].length : 1);
    }
    const value = source.slice(start, i);
    const token = { value, line: startLine, kind, depth: stack.length };
    if (pairs.has(value)) stack.push(tokens.length);
    else if ([')', ']', '}'].includes(value)) {
      const open = tokens[stack.pop()];
      if (!open || pairs.get(open.value) !== value) throw new Error('Unbalanced delimiters on line ' + line);
      open.end = tokens.length;
    }
    tokens.push(token);
  }
  if (stack.length) throw new Error('Unclosed delimiter on line ' + tokens[stack.at(-1)].line);
  return tokens;
}

function evaluate(tokens, constants) {
  // Only constant strings, simple interpolation and string concatenation.
  // A partial evaluation could easily verify the wrong release.
  if (!tokens.length || tokens.length % 2 === 0) return null;
  let value = '';
  for (const [i, token] of tokens.entries()) {
    if (i % 2) {
      if (token.value !== '+') return null;
      continue;
    }
    if (token.kind === 'string') {
      const literal = token.value.slice(1, -1);
      const pattern = /\\\(\s*([a-zA-Z_][a-zA-Z_0-9]*)\s*\)/g;
      let offset = 0;
      for (const match of literal.matchAll(pattern)) {
        const part = constants.get(match[1]);
        if (part == null || part.length + value.length > 8192) return null;
        value += literal.slice(offset, match.index) + part;
        offset = match.index + match[0].length;
      }
      value += literal.slice(offset);
    } else {
      const resolved = constants.get(token.value);
      if (resolved == null) return null;
      value += resolved;
    }
    if (value.length > 8192 || value.includes('\\')) return null;
  }
  return value;
}

function readConstant(tokens, index, constants) {
  const name = tokens[index + 1]?.value;
  if (!identifier.test(name ?? '')) return;
  const at = i => tokens[i]?.value;
  let start = index + 2;
  if (at(start) === ':' && at(start + 1) === 'String') start += 2;
  if (tokens[index].depth || at(index) !== 'let' || at(start) !== '=' || constants.has(name)) {
    constants.set(name, null);
    return;
  }
  start++;
  let end = start;
  while (end < tokens.length && at(end) !== ';') {
    if (end > start && tokens[end].line > tokens[end - 1].line &&
        at(end - 1) !== '+' && at(end) !== '+' && !['.', '?', '!'].includes(at(end))) break;
    if (tokens[end].end != null) break;
    end++;
  }
  const expression = tokens[end]?.end != null ? [] : tokens.slice(start, end);
  constants.set(name, evaluate(expression, constants));
}

function readArguments(tokens, open, constants) {
  const args = new Map();
  let start = open + 1;
  const end = tokens[open].end;
  for (let i = start; i <= end; i++) {
    if (tokens[i].end != null) { i = tokens[i].end; continue; }
    if (i !== end && tokens[i].value !== ',') continue;
    if (i > start) {
      const name = tokens[start].value;
      if (args.has(name) || tokens[start + 1]?.value !== ':') return new Map();
      args.set(name, { value: evaluate(tokens.slice(start + 2, i), constants), line: tokens[start].line });
    }
    start = i + 1;
  }
  return args;
}

export function parseManifest(source) {
  const tokens = tokenize(source.replace(/\r\n?/g, '\n'));
  const constants = new Map();
  const noBindings = new Map();
  const targets = [];
  let conditionals = 0;
  let blockDepth = 0;
  for (const [i, token] of tokens.entries()) {
    if (token.value === '{') blockDepth++;
    if (token.value === '}') blockDepth--;
    if (token.value === '#') {
      if (tokens[i + 1]?.value === 'if') conditionals++;
      if (tokens[i + 1]?.value === 'endif') conditionals--;
    }
    if (!blockDepth && ['let', 'var'].includes(token.value)) {
      if (conditionals) constants.set(tokens[i + 1]?.value, null);
      else readConstant(tokens, i, constants);
    }
    if (token.value !== 'binaryTarget' || tokens[i - 1]?.value !== '.') continue;
    // Parameters, closure captures and other local names can shadow a global
    // constant. Only resolve literal strings inside brace-delimited scopes.
    const bindings = blockDepth ? noBindings : constants;
    const args = tokens[i + 1]?.value === '(' ? readArguments(tokens, i + 1, bindings) : new Map();
    if (args.has('path') && !args.has('url') && !args.has('checksum')) continue;
    targets.push({
      target: args.get('name')?.value ?? '(dynamic name)',
      line: args.get('checksum')?.line ?? token.line,
      url: args.get('url')?.value ?? null,
      expected: args.get('checksum')?.value ?? null,
    });
  }
  return targets;
}
