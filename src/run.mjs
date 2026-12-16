import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { check, localManifest, reportFor } from './check.mjs';
import { parseManifest } from './swift.mjs';
import { inspectHosted, publicZip } from './hosted.mjs';

function inspectArchive(path) {
  const helper = fileURLToPath(new URL('./inspect_archive.py', import.meta.url));
  const python = process.platform === 'win32' ? 'python' : 'python3';
  const env = { PATH: process.env.PATH };
  if (process.platform === 'win32') {
    for (const key of ['SystemRoot', 'PATHEXT', 'TEMP', 'TMP']) {
      if (process.env[key]) env[key] = process.env[key];
    }
  }
  try {
    const data = execFileSync(python, ['-I', '-B', helper, path], {
      env,
      stdio: ['ignore', 'pipe', 'pipe'], timeout: 90000, maxBuffer: 65536,
    });
    return JSON.parse(data);
  } catch (error) {
    if (error.code === 'ETIMEDOUT') throw new Error('Archive inspection timed out');
    throw new Error('Archive inspection failed. Check that Python 3.9+ is on PATH.');
  }
}

// Both archive modes require a local manifest. Only the explicit hosted mode downloads bytes.
export async function runCheck(options, api, request) {
  const hosted = options.verifyHosted === true;
  if (options.archive === undefined && !hosted) return check(options, api);
  if (hosted && options.archive !== undefined) throw new Error('Choose either --archive or --verify-hosted');
  if (options.requireSameTag) throw new Error('Same-tag checks cannot be used with archive inspection');
  const { archive, file = 'Package.swift', targets = [], repo, refs = [] } = options;
  if ((!hosted && !archive) || repo || refs.length || targets.length !== 1 || !targets[0].trim() ||
      targets[0] === '(dynamic name)') {
    throw new Error('Use ' + (hosted ? '--verify-hosted' : '--archive') +
      ' with one --target and a local manifest, without --repo or --ref');
  }
  const row = { file, repo: null, ref: null, target: targets[0], ...(hosted ? { hosted: true } : { archive }) };
  try {
    const source = await localManifest(file);
    let declarations;
    try {
      declarations = parseManifest(source).filter(t => t.target === row.target);
    } catch (error) {
      return reportFor([{ ...row, status: 'UNKNOWN', reason: error.message }], targets);
    }
    if (declarations.length !== 1) {
      return reportFor([{ ...row, status: 'UNKNOWN', reason: 'Expected exactly one matching remote binary declaration' }], targets);
    }
    Object.assign(row, declarations[0]);
    const pinned = /^[a-f0-9]{64}$/i.test(row.expected);
    if (hosted && (!pinned || !publicZip(row.url))) {
      const reason = !pinned ? 'Cannot resolve a 64-digit SHA-256 checksum' : 'Expected a public GitHub release ZIP URL';
      // Unsupported URLs may contain credentials. Do not put them in logs or reports.
      delete row.url;
      return reportFor([{ ...row, status: 'UNKNOWN', reason }], targets);
    }
    Object.assign(row, hosted ? await inspectHosted(row.url, row.expected, inspectArchive, request) : inspectArchive(archive));
    row.digestMatches = pinned && row.actual ? row.expected.toLowerCase() === row.actual : null;
    if (row.structure === 'INVALID' || row.structure === 'ERROR') row.status = 'ERROR';
    else if (row.digestMatches === false) row.status = 'MISMATCH';
    else if (row.structure !== 'VALID' || !pinned) {
      row.status = 'UNKNOWN';
      row.reason ||= 'Cannot resolve a 64-digit SHA-256 checksum';
    } else row.status = 'MATCH';
  } catch (error) {
    row.status = 'ERROR';
    row.reason = error.message;
  }
  return reportFor([row], targets);
}
