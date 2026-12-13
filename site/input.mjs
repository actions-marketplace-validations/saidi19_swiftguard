import { validRepo } from './src/github.mjs';

export function packageInput({ repository, version = '', path = '', target = '' }) {
  const repo = repository.trim().replace(/^(?:https:\/\/)?github\.com\//i, '')
    .replace(/\/$/, '').replace(/\.git$/, '');
  if (!validRepo(repo)) throw new Error('Enter a public GitHub repository URL or owner/repository.');
  const ref = version.trim();
  if (/[\0-\x20?#\\]/.test(ref) || ref.split('/').some(s => ['.', '..'].includes(s))) {
    throw new Error('Enter a tag, branch or commit without spaces.');
  }
  const file = path.trim() || 'Package.swift';
  if (file.split('/').some(s => !s || ['.', '..'].includes(s) || /[\s\\?#]/.test(s))) {
    throw new Error('Use a path relative to the repository root, such as SDK/Package.swift.');
  }
  return { repo, refs: ref ? [ref] : [], file, targets: target.trim() ? [target.trim()] : [] };
}

export function sourceLink({ repo, ref, file, line }) {
  if (!validRepo(repo) || !Number.isInteger(line) || line < 1) return null;
  const path = [ref || 'HEAD', ...file.split('/')].map(encodeURIComponent).join('/');
  return 'https://github.com/' + repo + '/blob/' + path + '#L' + line;
}
