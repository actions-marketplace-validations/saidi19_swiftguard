import { readFile, stat } from 'node:fs/promises';
import { maxManifest, releasePath } from './github.mjs';
import { parseManifest } from './swift.mjs';

const sha256 = /^[a-f0-9]{64}$/i;

async function checkTarget(target, api) {
  const path = releasePath(target.url);
  if (!path) return { status: 'UNKNOWN', reason: target.url ? 'Unsupported release URL' : 'Cannot resolve target URL' };
  if (!sha256.test(target.expected)) return { status: 'UNKNOWN', reason: 'Cannot resolve a 64-digit SHA-256 checksum' };
  const asset = await api.asset(path, target.url);
  if (!asset) return { status: 'UNKNOWN', reason: 'No release asset with this exact URL' };
  if (asset.state !== 'uploaded') return { status: 'UNKNOWN', reason: 'Asset upload is incomplete' };
  const actual = /^sha256:([a-f0-9]{64})$/i.exec(asset.digest)?.[1].toLowerCase();
  if (!actual) return { status: 'UNKNOWN', reason: 'GitHub does not provide a SHA-256 digest for this asset' };
  return { status: actual === target.expected.toLowerCase() ? 'MATCH' : 'MISMATCH', actual };
}

async function localManifest(file) {
  const info = await stat(file);
  if (!info.isFile() || info.size > maxManifest) throw new Error('Expected a manifest file of at most 1 MiB');
  return readFile(file, 'utf8');
}

export async function check({ repo, refs = [], file = 'Package.swift' }, api) {
  const results = [];
  if (!repo && refs.length) throw new Error('--ref requires --repo');
  if (refs.length > 20) throw new Error('Check at most 20 refs per invocation');
  for (const ref of refs.length ? new Set(refs) : [null]) {
    const source = { repo: repo || null, ref, file };
    try {
      const text = repo ? await api.manifest(repo, ref, file) : await localManifest(file);
      let targets;
      try { targets = parseManifest(text); }
      catch (error) {
        results.push({ ...source, status: 'UNKNOWN', reason: error.message });
        continue;
      }
      if (!targets.length) {
        results.push({ ...source, status: 'UNKNOWN', reason: 'No remote .binaryTarget declarations found' });
      }
      for (const target of targets) {
        const row = { ...source, ...target };
        try { results.push({ ...row, ...await checkTarget(target, api) }); }
        catch (error) { results.push({ ...row, status: 'ERROR', reason: error.message }); }
      }
    } catch (error) {
      results.push({ ...source, status: 'ERROR', reason: error.message });
    }
  }
  const counts = { MATCH: 0, MISMATCH: 0, UNKNOWN: 0, ERROR: 0 };
  for (const result of results) counts[result.status]++;
  const exitCode = counts.ERROR ? 3 : counts.MISMATCH ? 1 : counts.UNKNOWN ? 2 : 0;
  return { counts, exitCode, results };
}
