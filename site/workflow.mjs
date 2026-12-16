import { validRepo } from './src/github.mjs';

const action = 'saidi19/swiftguard@7ba62cee69b4832f80635217029610d4f6b6e962 # v0.5.1';

// GitHub evaluates expressions even in quoted YAML. Keep user input on a
// single line and only generate the two expressions written here.
function literal(value) {
  if (value.includes('${{') || /[\x00-\x1f\x7f-\x9f\u2028\u2029\u202a-\u202e\u2066-\u2069\ufeff]/u.test(value)) {
    throw new Error('Remove expression markers or control characters from the settings to export a workflow.');
  }
  return "'" + value.replaceAll("'", "''") + "'";
}

export function workflowFor(input, mode = 'manual') {
  const { repo, refs, file, targets, requireSameTag } = input;
  if (!validRepo(repo) || refs.length > 1 || targets.length > 1 || (requireSameTag && !refs[0])) {
    throw new Error('Choose one public package, one version and at most one target.');
  }
  const lines = ['name: SwiftGuard', '', 'on:'];
  if (mode === 'manual') {
    const label = requireSameTag ? 'Exact package tag' : 'Tag, branch or commit (leave blank for the default branch)';
    lines.push('  workflow_dispatch:', '    inputs:', '      version:',
      '        description: ' + label, '        type: string', '        required: ' + Boolean(requireSameTag));
    if (refs[0]) lines.push('        default: ' + literal(refs[0]));
  } else if (mode === 'release') {
    lines.push('  release:', '    types: [published]');
  } else {
    throw new Error('Choose a workflow trigger.');
  }
  lines.push('', 'permissions:', '  contents: read', '', 'jobs:', '  verify:');
  // A release belongs to the workflow's host. Never check another package
  // with that tag if someone adds the file to a different repository.
  if (mode === 'release') lines.push('    if: github.repository == ' + literal(repo));
  lines.push('    runs-on: ubuntu-latest', '    timeout-minutes: 5', '    steps:',
    '      - uses: ' + action, '        with:', '          repository: ' + literal(repo),
    '          refs: ' + (mode === 'release' ? '${{ github.event.release.tag_name }}' : '${{ inputs.version }}'));
  if (requireSameTag) lines.push('          require_same_tag: true');
  if (file !== 'Package.swift') lines.push('          manifest: ' + literal(file));
  if (targets[0]) lines.push('          targets: ' + literal(targets[0]));
  return lines.join('\n') + '\n';
}
