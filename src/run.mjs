import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { checkSignature } from './signature.mjs';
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
  if (options.verifySignature !== undefined) {
    if (!options.verifySignature || options.file || options.archive !== undefined || hosted ||
        options.repo || options.refs?.length || options.targets?.length || options.requireSameTag || options.rejectAppleDouble) {
      throw new Error('Use --verify-signature with only an extracted .xcframework path and optional --json');
    }
    return checkSignature(options.verifySignature);
  }
  if (options.archive === undefined && !hosted) {
    if (options.rejectAppleDouble) throw new Error('--reject-appledouble requires --archive or --verify-hosted');
    return check(options, api);
  }
  if (hosted && options.archive !== undefined) throw new Error('Choose either --archive or --verify-hosted');
  if (options.requireSameTag) throw new Error('Same-tag checks cannot be used with archive inspection');
  const { archive, file = 'Package.swift', targets = [], repo, refs = [] } = options;
  const selected = [...new Set(targets)];
  if ((!hosted && (!archive || targets.length !== 1)) || repo || refs.length ||
      !selected.length || selected.length > 10 || selected.some(t => !t.trim() || t === '(dynamic name)')) {
    throw new Error((hosted ? 'Use --verify-hosted with at least one --target (max 10)' :
      'Use --archive with one --target') + ' and a local manifest, without --repo or --ref');
  }
  const rows = selected.map(target => ({ file, repo: null, ref: null, target,
    ...(hosted ? { hosted: true } : { archive }) }));
  let source, parsed;
  try {
    source = await localManifest(file);
    parsed = parseManifest(source);
  } catch (error) {
    return reportFor(rows.map(row => ({ ...row, status: source === undefined ? 'ERROR' : 'UNKNOWN',
      reason: error.message })), selected);
  }
  // A single manifest snapshot, one temporary ZIP at a time.
  for (const row of rows) {
    await inspectTarget(row, parsed, request, options.rejectAppleDouble);
  }
  return reportFor(rows, selected);
}

async function inspectTarget(row, parsed, request, rejectAppleDouble) {
  const { hosted, archive } = row;
  try {
    const declarations = parsed.filter(t => t.target === row.target);
    if (declarations.length !== 1) {
      row.status = 'UNKNOWN';
      row.reason = 'Expected exactly one matching remote binary declaration';
      return;
    }
    Object.assign(row, declarations[0]);
    const pinned = /^[a-f0-9]{64}$/i.test(row.expected);
    if (hosted && (!pinned || !publicZip(row.url))) {
      const reason = !pinned ? 'Cannot resolve a 64-digit SHA-256 checksum' : 'Expected a public GitHub release ZIP URL';
      // Unsupported URLs may contain credentials. Do not put them in logs or reports.
      delete row.url;
      Object.assign(row, { status: 'UNKNOWN', reason });
      return;
    }
    Object.assign(row, hosted ? await inspectHosted(row.url, row.expected, inspectArchive, request) : inspectArchive(archive));
    row.digestMatches = pinned && row.actual ? row.expected.toLowerCase() === row.actual : null;
    if (row.structure === 'INVALID' || row.structure === 'ERROR') row.status = 'ERROR';
    else if (row.digestMatches === false) row.status = 'MISMATCH';
    else if (row.structure !== 'VALID' || !pinned) {
      row.status = 'UNKNOWN';
      row.reason ||= 'Cannot resolve a 64-digit SHA-256 checksum';
    } else if (rejectAppleDouble && row.appleDoubleCount) {
      row.status = 'ERROR';
      row.reason = 'AppleDouble files rejected by policy';
    } else row.status = 'MATCH';
  } catch (error) {
    row.status = 'ERROR';
    row.reason = error.message;
  }
}
