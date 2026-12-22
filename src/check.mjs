import { assetKey, maxManifest, releaseInfo } from './github.mjs';
import { parseManifest } from './swift.mjs';

const sha256 = /^[a-f0-9]{64}$/i;

function timestamp(value) {
  if (typeof value !== 'string' || !/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/.test(value)) return undefined;
  return Number.isFinite(Date.parse(value)) ? value : undefined;
}

function mismatchEvidence(release, asset, expected) {
  // Another file with the pinned digest is a clue, never a substitute for the requested URL.
  const otherAssets = [];
  for (const sibling of release.assets.values()) {
    if (sibling !== asset && sibling.state === 'uploaded' &&
        typeof sibling.name === 'string' && sibling.name &&
        typeof sibling.digest === 'string' && sibling.digest.toLowerCase() === 'sha256:' + expected) {
      otherAssets.push(sibling.name);
    }
  }
  return {
    otherAssets: otherAssets.sort(),
    releasePublishedAt: timestamp(release.publishedAt),
    assetCreatedAt: timestamp(asset.created_at),
  };
}

async function checkDigest(target, path, api) {
  if (!path) return { status: 'UNKNOWN', reason: target.url ? 'Unsupported release URL' : 'Cannot resolve target URL' };
  if (!sha256.test(target.expected)) return { status: 'UNKNOWN', reason: 'Cannot resolve a 64-digit SHA-256 checksum' };
  const release = await api.release(path);
  const asset = release.assets.get(assetKey(target.url));
  if (!asset) return { status: 'UNKNOWN', reason: 'No release asset with this exact URL' };
  if (asset.state !== 'uploaded') return { status: 'UNKNOWN', reason: 'Asset upload is incomplete' };
  const actual = /^sha256:([a-f0-9]{64})$/i.exec(asset.digest)?.[1].toLowerCase();
  if (!actual) return { status: 'UNKNOWN', reason: 'GitHub does not provide a SHA-256 digest for this asset' };
  const expected = target.expected.toLowerCase();
  if (actual === expected) return { status: 'MATCH', actual };
  return { status: 'MISMATCH', actual, ...mismatchEvidence(release, asset, expected) };
}

async function checkTarget(row, api, requireSameTag) {
  const release = releaseInfo(row.url);
  let result;
  try { result = await checkDigest(row, release?.path, api); }
  catch (error) { result = { status: 'ERROR', reason: error.message }; }
  if (!requireSameTag || !release) return result;

  // Dependencies in other repositories have their own version timelines.
  const sameRepo = row.repo.toLowerCase() === release.repo.toLowerCase();
  const tagCheck = !sameRepo ? 'EXTERNAL' : row.ref === release.tag ? 'MATCH' : 'MISMATCH';
  const digestMatches = result.actual ? result.status === 'MATCH' : null;
  // A known tag difference is actionable even when GitHub has no digest.
  // Preserve request errors and their higher exit code.
  if (tagCheck === 'MISMATCH' && result.status !== 'ERROR') result.status = 'MISMATCH';
  return { ...result, releaseRepo: release.repo, releaseTag: release.tag, tagCheck, digestMatches };
}

export async function localManifest(file) {
  const { readFile, stat } = await import('node:fs/promises');
  const info = await stat(file);
  if (!info.isFile() || info.size > maxManifest) throw new Error('Expected a manifest file of at most 1 MiB');
  return readFile(file, 'utf8');
}

export async function check({ repo, refs = [], file = 'Package.swift', targets = [], requireSameTag = false }, api) {
  const results = [];
  const selected = new Set(targets);
  if (targets.some(name => !name.trim() || name === '(dynamic name)')) {
    throw new Error('Expected a non-empty, statically resolved target name');
  }
  if (requireSameTag && (!repo || !refs.length || refs.some(t => !t.trim() || t.startsWith('refs/')))) {
    throw new Error('Same-tag checks require a repository and explicit tag names without a refs/ prefix');
  }
  if (!repo && refs.length) throw new Error('--ref requires --repo');
  if (refs.length > 20) throw new Error('Check at most 20 refs per invocation');
  for (const ref of refs.length ? new Set(refs) : [null]) {
    const source = { repo: repo || null, ref, file };
    try {
      const revision = requireSameTag ? 'refs/tags/' + ref : ref;
      const text = repo ? await api.manifest(repo, revision, file) : await localManifest(file);
      let declarations;
      try { declarations = parseManifest(text); }
      catch (error) {
        results.push({ ...source, status: 'UNKNOWN', reason: error.message });
        continue;
      }
      if (!declarations.length && !selected.size) {
        results.push({ ...source, status: 'UNKNOWN', reason: 'No remote .binaryTarget declarations found' });
      }
      const missing = new Set(selected);
      for (const target of declarations) {
        if (selected.size && !selected.has(target.target)) continue;
        missing.delete(target.target);
        const row = { ...source, ...target };
        results.push({ ...row, ...await checkTarget(row, api, requireSameTag) });
      }
      for (const target of missing) {
        results.push({ ...source, target, status: 'UNKNOWN', reason: 'No remote declaration resolved to this target name' });
      }
    } catch (error) {
      results.push({ ...source, status: 'ERROR', reason: error.message });
    }
  }
  const report = reportFor(results, [...selected]);
  if (requireSameTag) report.requireSameTag = true;
  return report;
}

export function reportFor(results, selectedTargets = []) {
  const counts = { MATCH: 0, MISMATCH: 0, UNKNOWN: 0, ERROR: 0 };
  for (const result of results) counts[result.status]++;
  const exitCode = counts.ERROR ? 3 : counts.MISMATCH ? 1 : counts.UNKNOWN ? 2 : 0;
  return { counts, exitCode, results, ...(selectedTargets.length ? { selectedTargets } : {}) };
}
