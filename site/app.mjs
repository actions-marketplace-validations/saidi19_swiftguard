import { setupLocal } from './local.mjs';
import { check } from './src/check.mjs';
import { github } from './src/github.mjs';
import { packageInput, sourceLink, sharedInput, shareText } from './input.mjs';
import { workflowFor } from './workflow.mjs';

const id = name => document.getElementById(name);
setupLocal(id);
const examples = {
  Lottie: ['airbnb/lottie-spm', '4.6.1'],
  MapLibre: ['maplibre/maplibre-gl-native-distribution', '7.1.0'],
  Sentry: ['getsentry/sentry-cocoa', '9.37.0'],
};
const labels = { MATCH: 'Matched', MISMATCH: 'Mismatch', UNKNOWN: 'Unknown', ERROR: 'Error' };
let controller;
let current;
let sharing;

function element(tag, text) {
  const el = document.createElement(tag);
  if (text !== undefined) el.textContent = text;
  return el;
}

function badge(status, prefix = '') {
  const el = element('span', prefix + labels[status]);
  el.className = 'tag';
  el.dataset.status = status;
  return el;
}

function targetDetails(row) {
  const item = element('details');
  item.open = row.status !== 'MATCH';
  const header = element('summary', row.target || 'Manifest');
  header.append(badge(row.status));
  item.append(header);
  if (row.tagCheck === 'MISMATCH') {
    item.append(element('p', 'Package tag ' + row.ref + ' points to release ' + row.releaseTag + '.' +
      (row.digestMatches ? ' The SHA-256 values agree.' : '')));
  } else if (row.tagCheck === 'EXTERNAL') {
    item.append(element('p', 'External release ' + row.releaseRepo + '@' + row.releaseTag + '. Tag comparison skipped.'));
  } else if (row.tagCheck === 'MATCH') {
    item.append(element('p', 'Release tag matches ' + row.releaseTag));
  }
  if (row.reason) {
    const reason = row.reason.includes('rate limited') ?
      'GitHub’s anonymous request limit was reached. Open Run in GitHub Actions below to check with a read-only job token, or try again later.' :
      row.reason.includes('API 404') ? 'Check the public repository, version, manifest path and release tag. GitHub could not find one of them.' :
      row.reason;
    item.append(element('p', reason));
  }
  if (row.status !== 'MATCH') {
    const link = element('a', row.status === 'MISMATCH' ? 'Check the ZIP and manifest →' : 'Troubleshoot an incomplete check →');
    link.href = row.status === 'MISMATCH' ? 'checksum-mismatch.html' : 'missing-digest.html';
    item.append(link);
  }
  if (row.url) item.append(element('code', row.url));
  if (row.expected) item.append(element('code', 'Manifest SHA-256  ' + row.expected));
  if (row.actual) item.append(element('code', 'GitHub SHA-256  ' + row.actual));
  if (row.otherAssets?.length) item.append(element('p', 'Manifest digest also found on ' + row.otherAssets.join(', ')));
  if (row.releasePublishedAt) item.append(element('p', 'Release published ' + row.releasePublishedAt));
  if (row.assetCreatedAt) item.append(element('p', 'Asset created ' + row.assetCreatedAt));
  const href = sourceLink(row);
  if (href) {
    const link = element('a', 'View manifest line ' + row.line + ' on GitHub ↗');
    link.href = href;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    item.append(link);
  }
  return item;
}

function options(open) {
  id('extra').hidden = !open;
  id('toggle').setAttribute('aria-expanded', String(open));
}

function updateWorkflow() {
  if (!sharing) return;
  const { input } = sharing;
  const mode = id('trigger').value;
  id('copy-status').textContent = '';
  id('copy-fallback').hidden = true;
  id('yaml').textContent = '';
  id('workflow-preview').hidden = true;
  sharing = { ...sharing, workflow: null };
  try {
    const content = workflowFor(input, mode);
    const location = element('code', '.github/workflows/swiftguard.yml');
    id('install').replaceChildren('Save as ', location, mode === 'release'
      ? ' in ' + input.repo + ' on the default branch. Attach files before publishing. Each release checks its own tag. Other repositories skip this job.'
      : ' on your default branch. Open Actions → SwiftGuard → Run workflow. You can change the version on each run.');
    id('yaml').textContent = content;
    sharing.workflow = content;
    id('workflow-preview').hidden = false;
  } catch (err) {
    id('install').textContent = err.message;
  }
}
id('trigger').addEventListener('change', updateWorkflow);

function render(input, report) {
  current = report;
  sharing = { input, ...shareText(input, report.counts, new Date().toISOString()) };
  id('trigger').value = 'manual';
  id('automation').open = false;
  updateWorkflow();
  if (sharing.workflow && report.results.some(row => row.reason?.includes('rate limited'))) {
    id('automation').open = true;
  }
  const tagMismatch = report.results.some(row => row.tagCheck === 'MISMATCH');
  id('result-heading').textContent = report.counts.ERROR ? 'Check failed' :
    tagMismatch ? 'Release tag mismatch' : report.counts.MISMATCH ? 'Checksum mismatch' :
    report.exitCode === 0 ? 'Checksums match' : 'Check incomplete';
  id('source').textContent = [input.repo, input.refs[0] || 'default branch', input.file,
    input.requireSameTag ? 'Same-repository tag check enabled' : '',
    input.targets.length ? 'Only ' + input.targets[0] : ''].filter(Boolean).join(' · ');
  id('counts').replaceChildren(...Object.entries(report.counts).filter(([, n]) => n)
    .map(([status, count]) => badge(status, count + ' ')));
  const sorted = [...report.results].sort((a, b) => Number(a.status === 'MATCH') - Number(b.status === 'MATCH'));
  id('rows').replaceChildren(...sorted.slice(0, 100).map(targetDetails));
  if (sorted.length > 100) id('rows').append(element('p', 'Showing 100 results. Save JSON for the full report.'));
  id('results').hidden = false;
  id('result-heading').focus({ preventScroll: true });
  if (id('results').getBoundingClientRect().top > innerHeight * 0.7) id('results').scrollIntoView({ block: 'start' });
}

function reset() {
  controller?.abort();
  controller = null;
  current = null;
  sharing = null;
  id('copy-status').textContent = '';
  id('copy-fallback').hidden = true;
  id('notice').textContent = '';
  id('results').hidden = true;
  id('run').disabled = false;
  id('run').replaceChildren('Check package ', element('span', '→'));
}

id('toggle').addEventListener('click', () => options(id('extra').hidden));
function loadShared() {
  try {
    const input = sharedInput(window.location.hash);
    if (!input) return;
    reset();
    id('repo').value = input.repo;
    id('ref').value = input.refs[0] || '';
    id('manifest').value = input.file;
    id('target').value = input.targets[0] || '';
    id('same-tag').checked = Boolean(input.requireSameTag);
    options(true);
    id('notice').dataset.error = 'false';
    id('notice').textContent = 'Shared check loaded. Review the settings and select Check package to get current results.';
  } catch {
    reset();
    id('notice').dataset.error = 'true';
    id('notice').textContent = 'Invalid shared link. Enter a public repository to start a new check.';
  }
}
window.addEventListener('hashchange', loadShared);
loadShared();

for (const button of document.querySelectorAll('[data-copy]')) {
  button.addEventListener('click', async () => {
    if (!sharing) return;
    const snapshot = sharing;
    const text = snapshot[button.dataset.copy];
    if (!text) return;
    id('copy-fallback').hidden = true;
    try {
      await navigator.clipboard.writeText(text);
      if (snapshot === sharing) id('copy-status').textContent = button.dataset.done;
    } catch {
      if (snapshot !== sharing) return;
      id('copy-status').textContent = 'Select and copy the text below.';
      const box = id('copy-fallback');
      box.value = text;
      box.hidden = false;
      box.select();
    }
  });
}
id('checker').addEventListener('input', reset);
id('repo').addEventListener('input', () => {
  if (id('extra').hidden) {
    id('same-tag').checked = false;
    for (const key of ['ref', 'manifest', 'target']) id(key).value = '';
  }
});

id('checker').addEventListener('submit', async event => {
  event.preventDefault();
  reset();
  const task = controller = new AbortController();
  try {
    const input = packageInput({
      repository: id('repo').value, version: id('ref').value,
      path: id('manifest').value, target: id('target').value,
      requireSameTag: id('same-tag').checked,
    });
    id('notice').dataset.error = 'false';
    id('notice').textContent = 'Checking ' + input.repo + ' on GitHub…';
    id('run').disabled = true;
    id('run').textContent = 'Checking…';
    const report = await check(input, github({ signal: task.signal }));
    if (task.signal.aborted) return;
    id('notice').textContent = '';
    render(input, report);
  } catch (err) {
    if (task.signal.aborted) return;
    id('notice').dataset.error = 'true';
    id('notice').textContent = err.message;
  } finally {
    if (!task.signal.aborted) {
      id('run').disabled = false;
      id('run').replaceChildren('Check package ', element('span', '→'));
    }
  }
});

for (const button of document.querySelectorAll('[data-example]')) {
  button.addEventListener('click', () => {
    reset();
    const [repo, ref] = examples[button.dataset.example];
    id('repo').value = repo;
    id('ref').value = ref;
    id('target').value = id('manifest').value = '';
    id('same-tag').checked = false;
    options(true);
    id('checker').requestSubmit();
  });
}
function download(name, text, type) {
  const file = new Blob([text], { type });
  const link = element('a');
  link.href = URL.createObjectURL(file);
  link.download = name;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 30000);
}
id('download').addEventListener('click', () => {
  if (current) download('swiftguard-report.json', JSON.stringify(current, null, 2), 'application/json');
});
id('save-workflow').addEventListener('click', () => {
  if (sharing?.workflow) download('swiftguard.yml', sharing.workflow, 'application/yaml');
});
