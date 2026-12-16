const repoPattern = /^[A-Za-z0-9-]+\/[A-Za-z0-9_.-]+$/;
const isSegment = s => s && s !== '.' && s !== '..' && !/[\x00-\x20\\\x7f]/.test(s);
export const maxManifest = 1024 * 1024;

export function validRepo(repo) {
  return repoPattern.test(repo) && repo.split('/').every(isSegment);
}

// Only GitHub API paths are requested. Release assets themselves are never fetched.
export function releaseInfo(url) {
  if (!url || /[\s\\?#]/.test(url)) return null;
  const parts = /^https:\/\/github\.com\/([^/]+\/[^/]+)\/releases\/download\/([^/]+)\/([^/]+)$/.exec(url);
  if (!parts || !validRepo(parts[1])) return null;
  try {
    const tag = decodeURIComponent(parts[2]);
    const filename = decodeURIComponent(parts[3]);
    if (!tag.split('/').every(isSegment) || /[\x00-\x1f/\\\x7f]/.test(filename) ||
        ['.', '..'].includes(filename)) return null;
    return { repo: parts[1], tag, path: '/repos/' + parts[1] + '/releases/tags/' + encodeURIComponent(tag) };
  } catch {
    return null;
  }
}

export function releasePath(url) {
  return releaseInfo(url)?.path ?? null;
}

// GitHub treats owner and repository names case-insensitively in download URLs.
// Tags and filenames stay exact.
export function assetKey(url) {
  if (typeof url !== 'string') return url;
  const parts = /^https:\/\/github\.com\/([^/]+\/[^/]+)(\/releases\/download\/.+)$/.exec(url);
  return parts ? 'https://github.com/' + parts[1].toLowerCase() + parts[2] : url;
}

export function github({ token, request = fetch, signal } = {}) {
  const cache = new Map();
  async function get(path) {
    const headers = {
      'Accept': 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2026-03-10',
    };
    if (typeof window === 'undefined') headers['User-Agent'] = 'SwiftGuard';
    if (token) headers.Authorization = 'Bearer ' + token;
    let response;
    try {
      const timeout = AbortSignal.timeout(20000);
      response = await request('https://api.github.com' + path, {
        headers, redirect: 'error', credentials: 'omit',
        signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
      });
    } catch (error) {
      const detail = error.name === 'TimeoutError' ? 'timeout' : error.cause?.code ?? 'request failed';
      throw new Error('GitHub API unavailable (' + detail + ')');
    }
    if (!response.ok) {
      const status = response.status;
      const limited = status === 429 || (status === 403 && response.headers.get('x-ratelimit-remaining') === '0');
      const reason = limited ? 'rate limited, retry later or provide a token'
        : status === 404 ? 'ref or release missing or inaccessible'
        : status === 403 || status === 401 ? 'check token and contents read permission'
        : 'request failed';
      throw new Error('GitHub API ' + status + ' — ' + reason);
    }
    try { return await response.json(); }
    catch { throw new Error('Invalid GitHub API response'); }
  }
  return {
    async manifest(repo, ref, file) {
      if (!validRepo(repo)) throw new Error('Expected repository in owner/name form');
      const segments = file.split('/');
      if (!segments.every(isSegment)) throw new Error('Expected a relative manifest path with no dot segments');
      const path = segments.map(encodeURIComponent).join('/');
      const data = await get('/repos/' + repo + '/contents/' + path + (ref ? '?ref=' + encodeURIComponent(ref) : ''));
      if (data?.type !== 'file' || data.encoding !== 'base64' || typeof data.content !== 'string' ||
          data.size > maxManifest) throw new Error('Expected a manifest file of at most 1 MiB');
      const bytes = Uint8Array.from(atob(data.content), c => c.charCodeAt(0));
      if (bytes.length > maxManifest) throw new Error('Manifest exceeds 1 MiB');
      return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    },
    async release(path) {
      if (!cache.has(path)) {
        if (cache.size >= 50) throw new Error('Limit of 50 distinct release lookups reached');
        cache.set(path, get(path).then(data => {
          if (!Array.isArray(data?.assets)) throw new Error('GitHub response has no asset list');
          return {
            publishedAt: data.published_at,
            assets: new Map(data.assets.map(asset => [assetKey(asset.browser_download_url), asset])),
          };
        }));
      }
      return cache.get(path);
    },
  };
}
