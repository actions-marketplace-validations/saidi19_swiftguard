import { createHash } from 'node:crypto';
import { createWriteStream } from 'node:fs';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pipeline } from 'node:stream/promises';
import { releaseInfo } from './github.mjs';

const maxBytes = 1024 * 1024 * 1024;
const assetHosts = new Set(['release-assets.githubusercontent.com', 'objects.githubusercontent.com']);

class DownloadError extends Error {}

export function publicZip(url) {
  if (!releaseInfo(url) || !/\.zip$/i.test(url)) return false;
  try {
    return new URL(url).href === url;
  } catch { return false; }
}

async function fetchZip(url, request, signal) {
  // Do not use the authenticated metadata client or follow arbitrary redirects.
  for (let hop = 0; hop <= 3; hop++) {
    const response = await request(url, {
      redirect: 'manual', credentials: 'omit', signal,
      headers: { 'Accept-Encoding': 'identity', 'User-Agent': 'SwiftGuard' },
    });
    if (response.status === 200 && response.body) return response;
    await response.body?.cancel();
    if (![301, 302, 303, 307, 308].includes(response.status)) {
      throw new DownloadError('Public ZIP request returned HTTP ' + response.status);
    }
    const location = response.headers.get('location');
    if (!location || !URL.canParse(location)) throw new DownloadError('Invalid public ZIP redirect');
    const next = new URL(location);
    if (next.protocol !== 'https:' || !assetHosts.has(next.hostname) || next.port ||
        next.username || next.password || next.hash) {
      throw new DownloadError('Unexpected public ZIP redirect');
    }
    url = next.href;
  }
  throw new DownloadError('Too many public ZIP redirects');
}

export async function inspectHosted(url, expected, inspect, request = fetch, limit = maxBytes) {
  if (!publicZip(url) || !/^[a-f0-9]{64}$/i.test(expected)) {
    throw new DownloadError('Expected a public GitHub release ZIP and a resolved checksum');
  }
  const dir = await mkdtemp(join(tmpdir(), 'swiftguard-'));
  const path = join(dir, 'download.zip');
  const signal = AbortSignal.timeout(120000);
  try {
    let actual, downloadedBytes;
    try {
      const response = await fetchZip(url, request, signal);
      const length = response.headers.get('content-length');
      const expectedLength = length === null ? null : /^\d+$/.test(length.trim()) ? Number(length) : NaN;
      const encoding = response.headers.get('content-encoding')?.toLowerCase() ?? null;
      if ((expectedLength !== null && !Number.isSafeInteger(expectedLength)) || expectedLength > limit ||
          !['identity', null].includes(encoding)) {
        await response.body.cancel();
        throw new DownloadError(expectedLength !== null && !Number.isSafeInteger(expectedLength)
          ? 'Public ZIP length differs from the response header'
          : 'Public ZIP exceeds the download limit or uses content encoding');
      }
      downloadedBytes = 0;
      const hash = createHash('sha256');
      await pipeline(response.body, async function* (chunks) {
        for await (const chunk of chunks) {
          downloadedBytes += chunk.length;
          if (downloadedBytes > limit) throw new DownloadError('Public ZIP exceeds the download limit');
          hash.update(chunk);
          yield chunk;
        }
      }, createWriteStream(path, { flags: 'wx', mode: 0o600 }), { signal });
      if (expectedLength !== null && downloadedBytes !== expectedLength) {
        throw new DownloadError('Public ZIP length differs from the response header');
      }
      actual = hash.digest('hex');
    } catch (error) {
      // Network errors can contain a signed redirect URL. Report only our own messages.
      if (signal.aborted) throw new Error('Public ZIP download timed out');
      if (error instanceof DownloadError) throw error;
      throw new Error('Public ZIP download failed');
    }
    if (actual !== expected.toLowerCase()) return { actual, downloadedBytes, structure: 'NOT_CHECKED' };
    const result = inspect(path);
    if (result.actual && result.actual !== actual) throw new Error('Public ZIP changed during inspection');
    return { ...result, actual, downloadedBytes };
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
