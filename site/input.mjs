import { validRepo } from './src/github.mjs';

export function packageInput({ repository, version = '', path = '', target = '', requireSameTag = false }) {
  if ([repository, version, path, target].some((value, i) =>
    /[\x00-\x1f\x7f]/.test(value) || value.length > [300, 255, 512, 255][i])) {
    throw new Error('Check the length and formatting of the package settings.');
  }
  const repo = repository.trim().replace(/^(?:https:\/\/)?(?:www\.)?github\.com\//i, '')
    .replace(/\/$/, '').replace(/\.git$/, '');
  if (!validRepo(repo)) throw new Error('Enter a public GitHub repository URL or owner/repository.');
  const ref = version.trim();
  if (requireSameTag && (!ref || ref.startsWith('refs/'))) {
    throw new Error('Enter a tag name such as 1.2.0 to check release tags.');
  }
  if (/[\0-\x20?#\\]/.test(ref) || (ref && ref.split('/').some(s => !s || ['.', '..'].includes(s)))) {
    throw new Error('Enter a tag, branch or commit without spaces.');
  }
  const file = path.trim() || 'Package.swift';
  if (file.split('/').some(s => !s || ['.', '..'].includes(s) || /[\s\\?#]/.test(s))) {
    throw new Error('Use a path relative to the repository root, such as SDK/Package.swift.');
  }
  return { repo, refs: ref ? [ref] : [], file, targets: target.trim() ? [target.trim()] : [],
    ...(requireSameTag ? { requireSameTag: true } : {}) };
}

export function checkLink(input) {
  const fields = new URLSearchParams({ repo: input.repo });
  if (input.refs[0]) fields.set('ref', input.refs[0]);
  if (input.file !== 'Package.swift') fields.set('path', input.file);
  if (input.targets[0]) fields.set('target', input.targets[0]);
  if (input.requireSameTag) fields.set('sameTag', '1');
  return 'https://saidi19.github.io/swiftguard/#' + fields;
}

export function sharedInput(hash) {
  if (!hash.startsWith('#')) return null;
  const fields = new URLSearchParams(hash.slice(1));
  if (!fields.has('repo')) return null;
  if (fields.has('sameTag') && (fields.get('sameTag') !== '1' || fields.getAll('sameTag').length !== 1)) {
    throw new Error('Invalid same-tag setting');
  }
  return packageInput({ repository: fields.get('repo'), version: fields.get('ref') || '',
    path: fields.get('path') || '', target: fields.get('target') || '', requireSameTag: fields.has('sameTag') });
}

export function shareText(input, counts, checkedAt) {
  const link = checkLink(input);
  const image = 'https://saidi19.github.io/swiftguard/check.svg';
  const totals = counts.MATCH + ' matched, ' + counts.MISMATCH + ' mismatched, ' +
    counts.UNKNOWN + ' unknown, ' + counts.ERROR + ' errors';
  return {
    link, badge: '[![Check SwiftPM checksums](' + image + ')](' + link + ')',
    report: 'SwiftGuard · ' + input.repo + ' · ' + checkedAt + '\n' + totals +
      '\n' + (input.targets.length ? 'Single target. ' : '') +
      (input.requireSameTag ? 'Same-repository tag check enabled. ' : '') + 'Repeat this check ' + link,
  };
}

export function sourceLink({ repo, ref, file, line }) {
  if (!validRepo(repo) || !Number.isInteger(line) || line < 1 || typeof file !== 'string') return null;
  const parts = [...(ref || 'HEAD').split('/'), ...file.split('/')];
  if (parts.some(part => !part || part === '.' || part === '..')) return null;
  const path = parts.map(encodeURIComponent).join('/');
  return 'https://github.com/' + repo + '/blob/' + path + '#L' + line;
}
