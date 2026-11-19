import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

process.env.EXPO_PUBLIC_API_URL = 'https://api.test/api';
const docs = await import('../services/documents.js');
const pg = await import('../services/playground.js');
const { tokenStore } = await import('../services/api.js');

let calls;
beforeEach(async () => {
  calls = [];
  await tokenStore.set('tok');
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', headers: init.headers, body: init.body });
    return { ok: true, status: 200, json: async () => ({ ok: true }) };
  };
});

test('document list builds a safe query (trims, drops empties, encodes)', async () => {
  assert.equal(docs.buildQuery({ q: ' binary search ', subject: '', page: 2, tag: 'c++' }), '?q=binary%20search&page=2&tag=c%2B%2B');
  await docs.list({ q: 'a&b', sort: 'popular' });
  assert.equal(calls[0].url, 'https://api.test/api/documents?q=a%26b&sort=popular');
});

test('every document call carries the sign-in token and uses the website endpoints', async () => {
  await docs.getDocument('note-1-abc'); await docs.bookmark('note-1-abc'); await docs.ask('note-1-abc', { action: 'summarize' });
  await docs.admin.act('5', 'reject', { reason: 'blurry' });
  assert.deepEqual(calls.map((c) => `${c.method} ${c.url.replace('https://api.test/api', '')}`), [
    'GET /documents/note-1-abc', 'POST /documents/note-1-abc/bookmark', 'POST /documents/note-1-abc/ai', 'POST /documents/admin/documents/5/reject',
  ]);
  assert.ok(calls.every((c) => c.headers.Authorization === 'Bearer tok'));
  assert.deepEqual(JSON.parse(calls[2].body), { action: 'summarize' });
});

test('slugs are encoded, never concatenated raw', async () => {
  await docs.getDocument('../admin');
  assert.equal(calls[0].url, 'https://api.test/api/documents/..%2Fadmin');
});

test('the viewer gets the file URL plus the sign-in header (anonymous: no header)', async () => {
  const signedIn = await docs.viewerSource('n-1-abc');
  assert.deepEqual(signedIn, { url: 'https://api.test/api/documents/n-1-abc/file', headers: { Authorization: 'Bearer tok' } });
  await tokenStore.clear();
  assert.deepEqual((await docs.viewerSource('n-1-abc')).headers, {});
});

test('download requires a login and stores only under the slug', async () => {
  const fs = { cacheDirectory: 'file:///cache/', downloadAsync: async (url, target, opts) => { fs.last = { url, target, opts }; return { status: 200, uri: target }; } };
  const uri = await docs.downloadDocument('my-note-abc', fs);
  assert.equal(uri, 'file:///cache/my-note-abc.pdf');
  assert.equal(fs.last.opts.headers.Authorization, 'Bearer tok');
  await tokenStore.clear();
  await assert.rejects(docs.downloadDocument('x', fs), /Log in/);
  await tokenStore.set('tok');
  assert.equal((await docs.downloadDocument('../../etc', fs)).includes('..'), false);
});

test('upload sends multipart with the token and reports progress (XHR)', async () => {
  const sent = {};
  globalThis.FormData = class { constructor() { this.parts = []; } append(k, v) { this.parts.push([k, v]); } };
  globalThis.XMLHttpRequest = class {
    constructor() { this.upload = {}; this.headers = {}; }
    open(m, u) { sent.method = m; sent.url = u; }
    setRequestHeader(k, v) { this.headers[k] = v; }
    send(form) { sent.form = form; sent.headers = this.headers; this.upload.onprogress({ lengthComputable: true, loaded: 50, total: 100 }); this.status = 201; this.responseText = JSON.stringify({ slug: 'new', status: 'pending' }); this.onload(); }
  };
  const seen = [];
  const result = await docs.uploadDocument({ fields: { title: 'T', rightsConfirmed: true }, file: { uri: 'file:///a.pdf', name: 'a.pdf' }, onProgress: (p) => seen.push(p) });
  assert.equal(result.status, 'pending');
  assert.deepEqual(seen, [50]);
  assert.equal(sent.url, 'https://api.test/api/documents');
  assert.equal(sent.headers.Authorization, 'Bearer tok');
  assert.deepEqual(sent.form.parts.find(([k]) => k === 'rightsConfirmed'), ['rightsConfirmed', 'true']);
  assert.equal(sent.form.parts.find(([k]) => k === 'pdf')[1].type, 'application/pdf');
});

test('upload errors keep the server message, status and field errors; 5xx / network are retryable', async () => {
  globalThis.FormData = class { append() {} };
  const fail = (status, body) => { globalThis.XMLHttpRequest = class { constructor() { this.upload = {}; } open() {} setRequestHeader() {} send() { this.status = status; this.responseText = JSON.stringify(body); this.onload(); } }; };
  fail(409, { message: 'You have already uploaded this PDF.', slug: 'old-abc' });
  await assert.rejects(docs.uploadDocument({ fields: {} }), (e) => e.status === 409 && e.data.slug === 'old-abc' && e.retryable === false);
  fail(503, { message: 'down' });
  await assert.rejects(docs.uploadDocument({ fields: {} }), (e) => e.retryable === true);
});

test('playground sharing calls match the server API', async () => {
  await pg.sharedWithMe(); await pg.setVisibility('p1', 'public', { regenerate: true }); await pg.addMember('p1', 'bob', 'editor');
  await pg.setMemberRole('p1', 'u2', 'viewer'); await pg.removeMember('p1', 'u2'); await pg.leaveProject('p1'); await pg.getPublicProject('AbC123xyz');
  assert.deepEqual(calls.map((c) => `${c.method} ${c.url.replace('https://api.test/api', '')}`), [
    'GET /playground/shared', 'PATCH /playground/p1/visibility', 'POST /playground/p1/members', 'PATCH /playground/p1/members/u2',
    'DELETE /playground/p1/members/u2', 'DELETE /playground/p1/members/me', 'GET /playground/public/AbC123xyz',
  ]);
  assert.deepEqual(JSON.parse(calls[1].body), { visibility: 'public', regenerate: true });
  assert.deepEqual(JSON.parse(calls[2].body), { identifier: 'bob', role: 'editor' });
});

test('role helpers mirror the server permission model', () => {
  assert.equal(pg.canEdit('viewer'), false); assert.equal(pg.canEdit('editor'), true);
  assert.equal(pg.canManage('manager'), true); assert.equal(pg.canManage('editor'), false); assert.equal(pg.canManage('owner'), true);
});
