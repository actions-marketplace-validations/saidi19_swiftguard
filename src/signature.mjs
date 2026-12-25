import { spawnSync } from 'node:child_process';
import { lstatSync } from 'node:fs';
import { resolve } from 'node:path';
import { reportFor } from './check.mjs';

// Only inspect an explicitly supplied directory. Never extract an untrusted ZIP.
export function checkSignature(path) {
  const row = { file: path, target: 'XCFramework', signature: 'NOT_CHECKED' };
  const fail = (status, reason) => reportFor([{ ...row, status, reason }]);
  if (process.platform !== 'darwin') return fail('UNKNOWN', 'Signature verification requires macOS');
  const bundle = resolve(path);
  if (!bundle.endsWith('.xcframework') || !lstatSync(bundle, { throwIfNoEntry: false })?.isDirectory()) {
    return fail('ERROR', 'Expected an existing .xcframework directory');
  }
  const result = spawnSync('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle], {
    timeout: 60000, stdio: 'ignore', env: { PATH: '/usr/bin:/bin' },
  });
  if (result.error || result.status === null) return fail('ERROR', 'Could not complete codesign verification');
  if (result.status !== 0) {
    row.signature = 'FAILED';
    return fail('ERROR', 'codesign could not verify this bundle. Check signing and local trust settings.');
  }
  return reportFor([{ ...row, status: 'MATCH', signature: 'VERIFIED' }]);
}
