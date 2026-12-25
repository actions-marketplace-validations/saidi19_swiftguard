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
  if (!row.repo || !validRepo(row.repo) || !row.line || typeof row.file !== 'string') return label;
  const parts = [...(row.ref || 'HEAD').split('/'), ...row.file.split('/')];
  if (parts.some(part => !part || part === '.' || part === '..')) return label;
  const path = parts.map(part =>
    encodeURIComponent(part).replaceAll('(', '%28').replaceAll(')', '%29')).join('/');
  return '[' + label + '](https://github.com/' + row.repo + '/blob/' + path + '#L' + row.line + ')';
}

function totals({ counts: c }) {
  return c.MATCH + ' matched · ' + c.MISMATCH + ' mismatched · ' + c.UNKNOWN + ' unknown · ' + c.ERROR + ' errors';
}

function evidence(row, format) {
  const clues = [];
  if (row.tagCheck === 'MISMATCH') {
    clues.push('Tag mismatch · package ' + format(row.ref) + ' · release ' + format(row.releaseTag));
    if (row.digestMatches) clues.push('SHA-256 matches');
  } else if (row.tagCheck === 'EXTERNAL') {
    clues.push('External release ' + format(row.releaseRepo + '@' + row.releaseTag) + ' · tag comparison skipped');
  } else if (row.tagCheck === 'MATCH') {
    clues.push('Release tag matches ' + format(row.releaseTag));
  }
  if (row.signature) clues.push('Signature ' + format(row.signature));
  if (row.appleDoubleCount) {
    clues.push('Warning: ' + row.appleDoubleCount + ' AppleDouble file(s) inside the bundle may invalidate its signature');
  }
  if (row.archive || row.hosted) {
    if (row.archive) clues.push('Local ZIP ' + format(row.archive));
    if (row.hosted && row.url) clues.push('Hosted ZIP ' + format(row.url));
    if (row.downloadedBytes !== undefined) clues.push(row.downloadedBytes + ' bytes downloaded');
    if (row.structure) clues.push('Structure ' + format(row.structure));
    if (row.bundle) clues.push(format(row.bundle) + ' · ' + row.slices + ' library slice(s)');
    if (row.digestMatches === false) clues.push('SHA-256 differs from the manifest');
  }
  if (row.otherAssets?.length) {
    const names = row.otherAssets.slice(0, 3).map(format).join(', ');
    const more = row.otherAssets.length - 3;
    clues.push('Manifest digest also found on ' + names + (more > 0 ? ' and ' + more + ' more' : ''));
  }
  if (row.releasePublishedAt) clues.push('Release published ' + format(row.releasePublishedAt));
  if (row.assetCreatedAt) clues.push('Asset created ' + format(row.assetCreatedAt));
  return clues;
}

export function terminal(report) {
  const lines = [];
  if (report.selectedTargets) lines.push('Checking only ' + report.selectedTargets.map(clean).join(', '), '');
  for (const row of report.results) {
    lines.push(row.status.padEnd(9) + ' ' + clean(row.target || 'Manifest') + '  ' + clean(location(row)));
    if (row.reason) lines.push('          ' + clean(row.reason));
    if (row.actual) {
      if (row.status === 'MATCH' || row.digestMatches) lines.push('          sha256 ' + row.actual.slice(0, 12) + '…');
      else lines.push('          Manifest  ' + (row.expected || 'unresolved'),
        (row.archive || row.hosted ? '          ZIP       ' : '          GitHub    ') + row.actual);
    }
    if (!row.hosted && row.status !== 'MATCH' && releasePath(row.url)) lines.push('          ' + clean(row.url));
    for (const clue of evidence(row, clean)) lines.push('          ' + clue);
  }
  lines.push('', 'SwiftGuard  ' + totals(report));
  return lines.join('\n');
}

export function summary(report) {
  const lines = ['## SwiftGuard', '', totals(report), ''];
  if (report.selectedTargets) lines.push('Checking only ' + report.selectedTargets.map(code).join(', '), '');
  lines.push('| Result | Target | Manifest | Details |', '| --- | --- | --- | --- |');
  for (const row of report.results.slice(0, 100)) {
    const detail = row.signature ? code(row.reason || 'codesign passed') : row.reason ? code(row.reason) :
      row.status === 'MATCH' || row.digestMatches ? code(row.actual.slice(0, 12)) :
      'Manifest ' + code(row.expected) + (row.archive || row.hosted ? '<br>ZIP ' : '<br>GitHub ') + code(row.actual);
    const details = [detail, ...evidence(row, code)].join('<br>');
    lines.push('| **' + row.status + '** | ' + code(row.target || '—') + ' | ' + sourceLink(row) + ' | ' + details + ' |');
  }
  if (report.results.length > 100) lines.push('', 'First 100 results shown. See the job log for all checks.');
  lines.push('', report.results.some(row => row.signature)
    ? 'Local bundle signature check only. ZIP checksums and publisher identity were not checked.'
    : report.results.some(row => row.hosted)
    ? 'Public hosted ZIP verification. No Swift code or consumer build was run.'
    : report.results.some(row => row.archive)
    ? 'Local XCFramework ZIP check. No network requests or extraction.'
    : 'Compared manifest checksums with GitHub release metadata. No binary downloads.', '');
  return lines.join('\n');
}
