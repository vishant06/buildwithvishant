import { createReadStream } from 'fs';

const fail = (message, status = 502) => Object.assign(new Error(message), { status });

const config = () => {
  const { GITHUB_TOKEN: token, GITHUB_OWNER: owner, GITHUB_REPO: repo } = process.env;
  if (!token || !owner || !repo) throw fail('GitHub is not configured on the server (GITHUB_TOKEN, GITHUB_OWNER, GITHUB_REPO).', 503);
  return { token, base: `/repos/${owner}/${repo}` };
};

async function call(path, { host = 'https://api.github.com', headers, ...options } = {}) {
  const { token, base } = config();
  const res = await fetch(`${host}${base}${path}`, {
    signal: AbortSignal.timeout(30_000),
    ...options,
    headers: { Accept: 'application/vnd.github+json', Authorization: `Bearer ${token}`, 'X-GitHub-Api-Version': '2022-11-28', ...headers },
  });
  if (res.status === 204) return null;
  const data = await res.json().catch(() => ({}));
  if (res.ok) return data;
  if (res.status === 429 || res.headers.get('x-ratelimit-remaining') === '0') throw fail('GitHub rate limit reached. Try again later.', 429);
  if (res.status === 401 || res.status === 403) throw fail('GitHub rejected the token. Check that it has Contents: read and write access.');
  if (res.status === 404) throw fail('GitHub release or repository not found.', 404);
  throw fail(`GitHub error ${res.status}: ${data.message || 'request failed'}`, res.status === 422 ? 409 : 502);
}

const ignore404 = (error) => { if (error.status !== 404) throw error; };

export const findByTag = (tag) => call(`/releases/tags/${tag}`).catch(ignore404);
export const getRelease = (id) => call(`/releases/${id}`);
export const createDraft = (body) => call('/releases', { method: 'POST', body: JSON.stringify({ ...body, draft: true }) });
export const updateRelease = (id, body) => call(`/releases/${id}`, { method: 'PATCH', body: JSON.stringify(body) });

export const uploadAsset = (releaseId, name, filePath, size) => call(`/releases/${releaseId}/assets?name=${encodeURIComponent(name)}`, {
  host: 'https://uploads.github.com',
  method: 'POST',
  headers: { 'Content-Type': 'application/vnd.android.package-archive', 'Content-Length': String(size) },
  body: createReadStream(filePath), // streamed from disk, never held in memory
  duplex: 'half',
  signal: AbortSignal.timeout(20 * 60_000),
});

// Deletes exactly one release by id, and its tag only if the release still carries that tag.
export async function deleteRelease(id, tag) {
  const release = await getRelease(id).catch(ignore404);
  if (!release) return;
  if (release.tag_name !== tag) throw fail('GitHub release tag does not match this record; nothing was deleted.', 409);
  await call(`/releases/${id}`, { method: 'DELETE' });
  await call(`/git/refs/tags/${tag}`, { method: 'DELETE' }).catch((e) => { if (![404, 409].includes(e.status)) console.error('Tag cleanup failed:', e.message); });
}
