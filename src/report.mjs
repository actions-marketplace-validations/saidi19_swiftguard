import { releasePath, validRepo } from './github.mjs';

function clean(value) {
  // Keep manifest text on a single line and out of runner workflow commands.
  return String(value).replace(/[\u0000-\u001f\u007f-\u009f\u2028\u2029\u202a-\u202e\u2066-\u2069]/g, ' ')
    .replaceAll('##[', '# #[');
}

function code(value) {
  const escaped = clean(value).slice(0, 500).replace(/[^\p{L}\p{N} ._/-]/gu, c => '&#' + c.codePointAt(0) + ';');
  return '<code>' + escaped + '</code>';
}

function location(row) {
  const source = row.repo ? row.repo + '@' + (row.ref || 'HEAD') + '/' : '';
  return source + row.file + (row.line ? ':' + row.line : '');
}

function sourceLink(row) {
  const label = code(location(row));
  if (!row.repo || !validRepo(row.repo) || !row.line) return label;
  const path = [row.ref || 'HEAD', ...row.file.split('/')].map(part =>
    encodeURIComponent(part).replaceAll('(', '%28').replaceAll(')', '%29')).join('/');
  return '[' + label + '](https://github.com/' + row.repo + '/blob/' + path + '#L' + row.line + ')';
}

function totals({ counts: c }) {
  return c.MATCH + ' matched · ' + c.MISMATCH + ' mismatched · ' + c.UNKNOWN + ' unknown · ' + c.ERROR + ' errors';
}

export function terminal(report) {
  const lines = [];
  for (const row of report.results) {
    lines.push(row.status.padEnd(9) + ' ' + clean(row.target || 'Manifest') + '  ' + clean(location(row)));
    if (row.reason) lines.push('          ' + clean(row.reason));
    if (row.actual) {
      if (row.status === 'MATCH') lines.push('          sha256 ' + row.actual.slice(0, 12) + '…');
      else lines.push('          Manifest  ' + row.expected, '          GitHub    ' + row.actual);
    }
    if (row.status !== 'MATCH' && releasePath(row.url)) lines.push('          ' + clean(row.url));
  }
  lines.push('', 'SwiftGuard  ' + totals(report));
  return lines.join('\n');
}

export function summary(report) {
  const lines = ['## SwiftGuard', '', totals(report), '',
    '| Result | Target | Manifest | Details |', '| --- | --- | --- | --- |'];
  for (const row of report.results.slice(0, 100)) {
    const detail = row.reason ? code(row.reason) :
      row.status === 'MATCH' ? code(row.actual.slice(0, 12)) :
      'Manifest ' + code(row.expected) + '<br>GitHub ' + code(row.actual);
    lines.push('| **' + row.status + '** | ' + code(row.target || '—') + ' | ' + sourceLink(row) + ' | ' + detail + ' |');
  }
  if (report.results.length > 100) lines.push('', 'First 100 results shown. See the job log for all checks.');
  lines.push('', 'Compared manifest checksums with GitHub release metadata. No binary downloads.', '');
  return lines.join('\n');
}
