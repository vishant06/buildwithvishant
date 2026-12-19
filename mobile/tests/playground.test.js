// Pure Playground logic (no server): run planning, output formatting, drafts per account, ZIP rules, sharing helpers.
// The same code is exercised against the website's real backend in server/tests/playgroundMobileFlow.test.js.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { zipSync, strToU8 } from 'fflate';

const core = await import('../lib/playgroundCore.js');
const S = await import('../lib/shared/state.js');
const zip = await import('../lib/workspaceZip.js');

test('web projects are previewed locally; other languages produce an execute request with the entry file first', () => {
  const web = S.templateWorkspace('web', 'Site');
  const preview = core.planRun(web);
  assert.equal(preview.mode, 'preview');
  assert.match(preview.html, /<html/i);

  let py = S.templateWorkspace('python', 'App');
  py = S.addFile(py, 'lib', 'util.py', 'x = 1\n').ws;
  const plan = core.planRun(py);
  assert.equal(plan.mode, 'execute');
  assert.equal(plan.request.language, 'python');
  assert.equal(plan.request.entryFile, 'main.py');
  assert.deepEqual(plan.request.files.map((f) => f.path).sort(), ['lib/util.py', 'main.py']);
});

test('nothing to run and Java rule violations are reported before any request', () => {
  let ws = S.templateWorkspace('python', 'Empty');
  ws = S.deleteItem(ws, ws.nodes[0].id);
  const plan = core.planRun(ws);
  assert.equal(plan.mode, 'problems');
  assert.match(plan.lines[0].text, /no files to run/i);

  let java = S.templateWorkspace('java', 'J');
  java = S.addFile(java, '', 'Other.java', 'public class Different {}\n').ws;
  assert.equal(core.planRun(java).mode, 'problems');
});

test('execution results become console lines (stdout, compile output, errors, empty output)', () => {
  assert.deepEqual(core.toLines({ success: true, stdout: 'hi\n' }), [{ type: 'success', text: 'hi\n' }]);
  assert.deepEqual(core.toLines({ success: false, stderr: 'boom', compileOutput: 'warn' }).map((l) => l.text), ['warn', 'boom']);
  assert.match(core.toLines({ success: true })[0].text, /no output/i);
  assert.equal(core.toLines({ success: false, status: 'Time Limit Exceeded' })[0].text, 'Time Limit Exceeded');
});

test('runWorkspace never throws: server and network failures are shown in the console', async () => {
  const ws = S.templateWorkspace('python', 'P');
  const client = core.createPlaygroundClient(async () => { throw Object.assign(new Error('Too many run requests.'), { status: 429 }); });
  const result = await core.runWorkspace(client, ws);
  assert.equal(result.success, false);
  assert.equal(result.lines[0].text, 'Too many run requests.');
});

test('run sends stdin and a longer timeout; save sends the version it started from', async () => {
  const seen = [];
  const request = async (path, options = {}) => { seen.push({ path, ...options }); return path.endsWith('/execute') ? { success: true, stdout: 'ok' } : { _id: 'a'.repeat(24), title: 'T', updatedAt: '2026-01-02T00:00:00.000Z', visibility: 'private' }; };
  const client = core.createPlaygroundClient(request);
  await core.runWorkspace(client, S.templateWorkspace('python', 'P'), 'input here');
  assert.equal(JSON.parse(seen[0].body).stdin, 'input here');
  assert.ok(seen[0].timeoutMs >= 30_000, 'code runs get a longer timeout than normal requests');

  const { ws } = await core.saveWorkspace(client, S.templateWorkspace('python', 'P'));
  assert.equal(seen[1].method, 'POST');
  const edited = S.editFile(ws, ws.nodes[0].id, 'print(2)\n');
  await core.saveWorkspace(client, edited);
  assert.equal(seen[2].method, 'PUT');
  assert.equal(JSON.parse(seen[2].body).baseUpdatedAt, '2026-01-02T00:00:00.000Z');
  assert.equal(JSON.parse(seen[2].body).force, false);
});

test('a 409 from the server becomes a conflict error; other errors pass through unchanged', async () => {
  const ws = { ...S.templateWorkspace('python', 'P'), projectId: 'a'.repeat(24), serverUpdatedAt: '2026-01-01T00:00:00.000Z' };
  const conflicting = core.createPlaygroundClient(async () => { throw Object.assign(new Error('changed'), { status: 409, data: { code: 'CONFLICT', updatedAt: '2026-01-03' } }); });
  await assert.rejects(core.saveWorkspace(conflicting, ws), (e) => e.conflict === true && e.serverUpdatedAt === '2026-01-03');
  const forbidden = core.createPlaygroundClient(async () => { throw Object.assign(new Error('nope'), { status: 403 }); });
  await assert.rejects(core.saveWorkspace(forbidden, ws), (e) => e.status === 403 && !e.conflict);
});

test('roles: viewers cannot edit, only owner and full access manage sharing', () => {
  assert.equal(core.canEdit('viewer'), false);
  assert.equal(core.canEdit('editor'), true);
  assert.deepEqual(['owner', 'manager', 'editor', 'viewer'].map(core.canManage), [true, true, false, false]);
});

test('files that look like secrets are flagged before publishing', () => {
  let ws = S.templateWorkspace('python', 'P');
  ws = S.addFile(ws, '', '.env', 'TOKEN=abc\n').ws;
  ws = S.addFile(ws, '', 'notes.txt', '-----BEGIN RSA PRIVATE KEY-----\nabc\n').ws;
  assert.deepEqual(core.riskyFiles(ws).map((r) => r.path).sort(), ['.env', 'notes.txt']);
  assert.deepEqual(core.riskyFiles(S.templateWorkspace('python', 'clean')), []);
});

test('drafts are stored per account and survive damaged data', async () => {
  const disk = new Map();
  const backend = { get: (k) => disk.get(k) ?? null, set: (k, v) => void disk.set(k, v), remove: (k) => void disk.delete(k) };
  const a = core.createDraftStore(backend, core.namespaceFor({ _id: 'a'.repeat(24) }));
  const b = core.createDraftStore(backend, core.namespaceFor({ id: 'b'.repeat(24) }));
  await a.save(S.templateWorkspace('python', 'Mine'));
  assert.equal((await a.load()).name, 'Mine');
  assert.equal(await b.load(), null);
  assert.equal(core.namespaceFor(undefined), 'guest');
  disk.set([...disk.keys()][0], '{broken');
  assert.equal(await a.load(), null);
  const failing = core.createDraftStore({ get: () => { throw new Error('disk'); }, set: () => { throw new Error('disk'); }, remove: () => { throw new Error('disk'); } }, 'guest');
  assert.equal(await failing.load(), null);
  assert.equal(await failing.save(S.templateWorkspace('web')), false);
});

test('ZIP export then import returns the same files; hostile or binary entries are skipped', () => {
  let ws = S.templateWorkspace('javascript', 'Round trip');
  ws = S.addFolder(ws, '', 'src').ws;
  ws = S.addFile(ws, 'src', 'a.js', 'export const a = "é✓";\n').ws;
  const bytes = zip.exportZip(ws.name, ws.nodes);
  const back = zip.readUploads([{ name: 'x.zip', bytes }]);
  assert.equal(back.name, 'Round trip');
  assert.deepEqual(Object.fromEntries(back.files.map((f) => [f.path, f.content])), Object.fromEntries(ws.nodes.filter((n) => n.type === 'file').map((n) => [n.path, n.content])));

  const evil = zipSync({ '../../outside.txt': strToU8('x'), 'good/main.py': strToU8('print(1)'), '.git/config': strToU8('x'), 'img.png': new Uint8Array([137, 80, 78, 71, 0, 0]) });
  const result = zip.readUploads([{ name: 'evil.zip', bytes: evil }]);
  assert.deepEqual(result.files.map((f) => f.path), ['main.py']);
  assert.equal(result.skipped.length, 3);
  assert.throws(() => zip.readUploads([{ name: 'broken.zip', bytes: new Uint8Array([0, 1, 2]) }]), /valid ZIP/i);
});

test('single imported files must be text and within the size limit', () => {
  const ok = zip.readUploads([{ name: 'a.py', bytes: strToU8('print(1)') }, { name: 'b.bin', bytes: new Uint8Array([0, 1, 2]) }]);
  assert.deepEqual(ok.files.map((f) => f.name), ['a.py']);
  assert.equal(ok.skipped.length, 1);
  assert.throws(() => zip.readUploads([{ name: 'big.txt', bytes: new Uint8Array(2_000_001).fill(97) }]), /too large/i);
});

test('public links look like the website\'s', () => {
  assert.equal(core.publicUrlFor('https://code.buildwithvishant.in/', 'AbC123xy'), 'https://code.buildwithvishant.in/p/AbC123xy');
});
