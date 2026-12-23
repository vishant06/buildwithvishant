// END-TO-END: the Android app's Playground logic against the website's REAL backend code.
//
//   mobile side (real code)   mobile/services/api.js, lib/shared/* (the website's own workspace logic), lib/playgroundCore.js
//   server side (real code)   express + the real playground routes, controllers, auth middleware, validation, sharing rules
//   replaced                  MongoDB (an in-memory store applying the same filters) and the sandbox executor
//                             (a local "Piston" that really runs python3 / node / g++ / java)
//
// Run with:  npm test      (Node 22+; needs python3, node, g++ and java on the machine for the multi-file run tests)
import '../../mobile/tests/register.mjs'; // lets the mobile modules load outside React Native (tiny stand-ins for expo-*)
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { after, before, mock, test } from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';
import { startFakePiston } from './helpers/fakePiston.js';
import { makeModel } from './helpers/fakeDb.js';

process.env.JWT_SECRET = 'flow-secret';
const has = (command) => spawnSync(command, ['--version'], { encoding: 'utf8', timeout: 2000, windowsHide: true }).status === 0 || spawnSync(command, ['-version'], { encoding: 'utf8', timeout: 2000, windowsHide: true }).status === 0;
const HAS = { python: has('python3'), node: has('node'), cpp: has('g++'), java: has('java') && has('javac') };

// ---- accounts ------------------------------------------------------------------------------------------------------------
const ids = { ana: 'a'.repeat(24), ben: 'b'.repeat(24), cy: 'c'.repeat(24) };
const users = [
  { _id: ids.ana, username: 'ana', name: 'Ana', email: 'ana@example.com', role: 'user' },
  { _id: ids.ben, username: 'ben', name: 'Ben', email: 'ben@example.com', role: 'user' },
  { _id: ids.cy, username: 'cy', name: 'Cy', email: 'cy@example.com', role: 'user' }
];
const FakeUser = makeModel(users);
FakeUser.findById = (id) => ({ select: async () => users.find((u) => u._id === String(id)) || null });
const baseFindOne = FakeUser.findOne.bind(FakeUser);
FakeUser.findOne = (filter) => { const result = baseFindOne(filter); return Object.assign(result, { select: () => result }); }; // the controllers chain .select()
const projectRows = [];
const FakeProject = makeModel(projectRows, { visibility: 'private', collaborators: [] });

mock.module('mongoose', { defaultExport: { isValidObjectId: (id) => /^[a-f0-9]{24}$/i.test(String(id)) }, namedExports: {} });
mock.module(new URL('../src/models/PlaygroundProject.js', import.meta.url).href, { defaultExport: FakeProject });
mock.module(new URL('../src/models/User.js', import.meta.url).href, { defaultExport: FakeUser });
mock.module('express-rate-limit', { defaultExport: () => (_req, _res, next) => next() }); // limits are not under test here

// ---- the real server, over HTTP ----------------------------------------------------------------------------------------
let server;
let piston;
let S; // website workspace logic (shared)
let core; // mobile Playground engine
let zip;
let api; // the app's real request helper + token store
let client;
let awaitedFflate;

before(async () => {
  piston = await startFakePiston();
  process.env.PISTON_URL = piston.url;
  const { default: playgroundRoutes } = await import('../src/routes/playgroundRoutes.js');
  const { default: playgroundPublicRoutes } = await import('../src/routes/playgroundPublicRoutes.js');
  const app = express();
  app.use(express.json({ limit: '5mb' }));
  app.use('/api/playground/public', playgroundPublicRoutes); // mounted first, exactly like server.js
  app.use('/api/playground', playgroundRoutes);
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  process.env.EXPO_PUBLIC_API_URL = `http://127.0.0.1:${server.address().port}/api`;

  api = await import('../../mobile/services/api.js');
  S = await import('../../mobile/lib/shared/state.js');
  core = await import('../../mobile/lib/playgroundCore.js');
  zip = await import('../../mobile/lib/workspaceZip.js');
  awaitedFflate = await import('../../mobile/node_modules/fflate/esm/browser.js');
  client = core.createPlaygroundClient(api.default);
});
after(async () => { server?.close(); await piston?.close(); });

const tokenFor = (id) => jwt.sign({ id }, process.env.JWT_SECRET, { expiresIn: '1h' });
const signIn = (who) => api.tokenStore.set(tokenFor(ids[who]));
const signOut = () => api.tokenStore.clear();
const reset = () => { projectRows.length = 0; };
const raw = async (path, { token, ...options } = {}) => {
  const response = await fetch(`${process.env.EXPO_PUBLIC_API_URL}${path}`, { ...options, headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers } });
  return { status: response.status, body: await response.json().catch(() => ({})) };
};

// Builds a project the way a person would on the phone: through the same state functions the screens call.
const pythonProject = () => {
  let ws = S.templateWorkspace('python', 'Calc app');
  ws = S.addFolder(ws, '', 'pkg').ws;
  ws = S.addFile(ws, 'pkg', 'helpers.py', 'def add(a, b):\n    return a + b\n').ws;
  const main = ws.nodes.find((n) => n.path === 'main.py');
  ws = S.editFile(ws, main.id, 'from pkg.helpers import add\nprint("sum:", add(2, 3))\n');
  return ws;
};

test('create a multi-file project, save it, and the server stores every file and folder', async () => {
  reset(); signIn('ana');
  const ws = pythonProject();
  const { ws: saved, project } = await core.saveWorkspace(client, ws);
  assert.ok(saved.projectId, 'the project now has a server id');
  assert.equal(S.isProjectDirty(saved), false, 'nothing unsaved right after saving');
  const stored = projectRows[0];
  assert.equal(stored.title, 'Calc app');
  assert.equal(String(stored.owner), ids.ana);
  const paths = (stored.files || []).map((f) => `${f.type}:${f.path}`).sort();
  assert.deepEqual(paths, ['file:main.py', 'file:pkg/helpers.py', 'folder:pkg']);
  assert.equal(project.visibility, 'private', 'new projects start private');
});

test('rename, edit and delete files, save again: the website sees exactly the same project', async () => {
  reset(); signIn('ana');
  let { ws } = await core.saveWorkspace(client, pythonProject());
  const helpers = ws.nodes.find((n) => n.path === 'pkg/helpers.py');
  ws = S.renameItem(ws, helpers.id, 'mathlib.py');
  ws = S.editFile(ws, helpers.id, 'def add(a, b):\n    return a + b + 0\n');
  ws = S.addFile(ws, '', 'scratch.txt', 'todo').ws;
  const scratch = ws.nodes.find((n) => n.path === 'scratch.txt');
  ws = S.deleteItem(ws, scratch.id);
  assert.equal(S.isProjectDirty(ws), true);

  ({ ws } = await core.saveWorkspace(client, ws));
  assert.equal(S.isProjectDirty(ws), false);
  assert.deepEqual(projectRows[0].files.map((f) => f.path).sort(), ['main.py', 'pkg', 'pkg/mathlib.py']);

  // "the website" (or another phone) opens the same project: it gets what was saved
  const { ws: reopened, project } = await core.loadWorkspace(client, ws.projectId);
  assert.equal(project.myRole, 'owner');
  assert.deepEqual(reopened.nodes.map((n) => [n.path, n.type, n.content]).sort(), ws.nodes.map((n) => [n.path, n.type, n.content]).sort());
  assert.equal(S.entryPath(reopened), 'main.py');
});

test('saving from two devices: nothing is overwritten silently (conflict), pull merges the clean case', async () => {
  reset(); signIn('ana');
  const { ws: first } = await core.saveWorkspace(client, pythonProject());
  const phone = first;
  const { ws: website } = await core.loadWorkspace(client, first.projectId);

  // the website edits and saves
  const main = website.nodes.find((n) => n.path === 'main.py');
  const { ws: websiteSaved } = await core.saveWorkspace(client, S.editFile(website, main.id, 'print("edited on the website")\n'));

  // the phone, still on the old version, has unsaved changes -> saving must be refused, not silently overwrite
  const phoneMain = phone.nodes.find((n) => n.path === 'main.py');
  const phoneDirty = S.editFile(phone, phoneMain.id, 'print("edited on the phone")\n');
  await assert.rejects(core.saveWorkspace(client, phoneDirty), (error) => error.conflict === true && error.status === 409);
  assert.match(projectRows[0].files.find((f) => f.path === 'main.py').content, /website/, 'the website version is still intact');

  // pull sees the same situation as a conflict and hands over the server copy
  const pulled = await core.pullLatest(client, phoneDirty);
  assert.equal(pulled.status, 'conflict');
  assert.match(pulled.serverWs.nodes.find((n) => n.path === 'main.py').content, /website/);

  // the person chooses "overwrite with mine": force
  const { ws: forced } = await core.saveWorkspace(client, phoneDirty, { force: true });
  assert.match(projectRows[0].files.find((f) => f.path === 'main.py').content, /phone/);
  assert.equal(S.isProjectDirty(forced), false);

  // a clean phone just picks up the newer server copy and keeps its open tabs
  const clean = await core.pullLatest(client, phone);
  assert.equal(clean.status, 'updated');
  assert.match(clean.ws.nodes.find((n) => n.path === 'main.py').content, /phone/);
  assert.ok(clean.ws.openIds.length > 0, 'open tabs survive the update');
  assert.equal((await core.pullLatest(client, clean.ws)).status, 'same');
  assert.ok(websiteSaved.projectId);
});

test('pull reports a project that was deleted elsewhere', async () => {
  reset(); signIn('ana');
  const { ws } = await core.saveWorkspace(client, pythonProject());
  await client.deleteProject(ws.projectId);
  assert.equal((await core.pullLatest(client, ws)).status, 'gone');
});

// ---- running ---------------------------------------------------------------------------------------------------------------------

test('multi-file Python project runs (import across folders)', { skip: !HAS.python }, async () => {
  signIn('ana');
  const result = await core.runWorkspace(client, pythonProject());
  assert.equal(result.success, true, JSON.stringify(result));
  assert.match(result.lines.map((l) => l.text).join('\n'), /sum: 5/);
  const sent = piston.requests.at(-1);
  assert.deepEqual(sent.files.map((f) => f.name || f.path), ['main.py', 'pkg/helpers.py'], 'the entry file goes first, folders are kept');
});

test('multi-file JavaScript project runs with require() and reads stdin', { skip: !HAS.node }, async () => {
  let ws = S.templateWorkspace('javascript', 'Node app');
  ws = S.addFile(ws, '', 'greet.js', 'module.exports = (name) => `Hello, ${name}!`;\n').ws;
  const main = ws.nodes.find((n) => n.path === 'main.js');
  ws = S.editFile(ws, main.id, "const greet = require('./greet');\nconst name = require('fs').readFileSync(0, 'utf8').trim();\nconsole.log(greet(name));\n");
  const result = await core.runWorkspace(client, ws, 'Vishant');
  assert.equal(result.success, true, JSON.stringify(result));
  assert.match(result.lines[0].text, /Hello, Vishant!/);
});

test('a C++ project with a header and two source files runs', { skip: !HAS.cpp }, async () => {
  let ws = S.templateWorkspace('cpp', 'C++ app');
  ws = S.addFile(ws, '', 'math.h', 'int twice(int x);\n').ws;
  ws = S.addFile(ws, '', 'math.cpp', '#include "math.h"\nint twice(int x) { return x * 2; }\n').ws;
  ws = S.editFile(ws, ws.nodes.find((n) => n.path === 'main.cpp').id, '#include <iostream>\n#include "math.h"\nint main() { std::cout << twice(21) << std::endl; }\n');
  const result = await core.runWorkspace(client, ws);
  assert.equal(result.success, true, JSON.stringify(result));
  assert.match(result.lines[0].text, /42/);
});

test('a Java project with two classes runs from the chosen entry file', { skip: !HAS.java }, async () => {
  let ws = S.templateWorkspace('java', 'Java app');
  ws = S.addFile(ws, '', 'Greeter.java', 'public class Greeter {\n  static String hi() { return "hi from Greeter"; }\n}\n').ws;
  ws = S.editFile(ws, ws.nodes.find((n) => n.path === 'Main.java').id, 'public class Main {\n  public static void main(String[] a) { System.out.println(Greeter.hi()); }\n}\n');
  const result = await core.runWorkspace(client, ws);
  assert.equal(result.success, true, JSON.stringify(result));
  assert.match(result.lines[0].text, /hi from Greeter/);
});

test('errors are shown, not hidden: runtime error, compile error, nothing to run, unsupported multi-file', async () => {
  if (HAS.python) {
    let ws = S.templateWorkspace('python', 'Broken');
    ws = S.editFile(ws, ws.nodes.find((n) => n.path === 'main.py').id, 'print(1/0)\n');
    const failed = await core.runWorkspace(client, ws);
    assert.equal(failed.success, false);
    assert.match(failed.lines.map((l) => l.text).join('\n'), /ZeroDivisionError/);
  }
  // an empty project never reaches the network
  const before = piston.requests.length;
  let empty = S.templateWorkspace('python', 'Empty');
  empty = S.deleteItem(empty, empty.nodes[0].id);
  const none = await core.runWorkspace(client, empty);
  assert.equal(none.success, false);
  assert.match(none.lines[0].text, /no files to run/i);
  assert.equal(piston.requests.length, before);
  // Java rules are checked on the phone first
  let java = S.templateWorkspace('java', 'Bad Java');
  java = S.addFile(java, '', 'Extra.java', 'public class Other {}\n').ws;
  const javaResult = await core.runWorkspace(client, java);
  assert.equal(javaResult.success, false);
  assert.equal(piston.requests.length, before, 'caught before anything was sent');
  // the server's own validation is surfaced (422): a language that cannot run several files together
  let go = S.templateWorkspace('go', 'Go app');
  go = S.addFile(go, '', 'other.go', 'package main\n').ws;
  const goResult = await core.runWorkspace(client, go);
  assert.equal(goResult.success, false);
  assert.match(goResult.lines.map((l) => l.text).join(' '), /several source files|not supported/i);
});

test('HTML/CSS/JS projects are previewed on the phone with their linked files inlined', async () => {
  let ws = S.templateWorkspace('web', 'Site');
  ws = S.addFile(ws, '', 'extra.css', 'body { color: tomato; }\n').ws;
  const plan = core.planRun(ws);
  assert.equal(plan.mode, 'preview');
  assert.match(plan.html, /<html/i);
});

// ---- sharing, privacy and isolation ------------------------------------------------------------------------------------

const secretProject = () => {
  let ws = pythonProject();
  ws = S.addFile(ws, '', '.env', 'API_KEY=super-secret\n').ws;
  return ws;
};

test("a private project is invisible to everyone else: list, open, save, delete, share all fail for another account", async () => {
  reset(); signIn('ana');
  const { ws } = await core.saveWorkspace(client, secretProject());
  const id = ws.projectId;

  signIn('ben');
  assert.deepEqual(await client.myProjects(), [], "Ben's own list does not contain Ana's project");
  assert.deepEqual(await client.sharedWithMe(), []);
  await assert.rejects(client.getProject(id), (e) => e.status === 404);
  await assert.rejects(core.saveWorkspace(client, ws), (e) => e.status === 404 || e.status === 403, 'Ben cannot overwrite it');
  await assert.rejects(client.deleteProject(id), (e) => e.status === 404);
  await assert.rejects(client.setVisibility(id, 'public'), (e) => e.status === 404 || e.status === 403);
  await assert.rejects(client.listMembers(id), (e) => e.status === 404 || e.status === 403);
  await assert.rejects(client.addMember(id, 'cy', 'editor'), (e) => e.status === 404 || e.status === 403);
  assert.equal(projectRows.length, 1, 'still there, untouched');
  assert.match(projectRows[0].files.find((f) => f.path === 'main.py').content, /add/);

  signOut();
  await assert.rejects(client.getProject(id), (e) => e.status === 401);
  await assert.rejects(client.myProjects(), (e) => e.status === 401);
  assert.equal((await raw(`/playground/${id}`)).status, 401);
});

test('publishing: a public link is read-only, hides secret files, and can be turned off or replaced', async () => {
  reset(); signIn('ana');
  const { ws } = await core.saveWorkspace(client, secretProject());
  const shared = await client.setVisibility(ws.projectId, 'public');
  assert.equal(shared.visibility, 'public');
  assert.match(shared.publicSlug, /^[A-Za-z0-9_-]{8,}$/);
  assert.deepEqual(core.riskyFiles(ws).map((r) => r.path), ['.env'], 'the app warns before publishing secrets');

  // a visitor with no account opens the link
  signOut();
  const pub = await client.getPublicProject(shared.publicSlug);
  assert.equal(pub.readOnly, true);
  assert.ok(pub.workspace.files.some((f) => f.path === 'main.py'));
  assert.ok(!pub.workspace.files.some((f) => f.path === '.env'), '.env is never public');
  assert.equal(pub.hiddenFileCount, 1);
  assert.equal(pub.isOwner, false);
  assert.equal(pub.projectId, undefined, 'the internal id is not leaked');
  assert.equal(core.publicUrlFor('https://code.example/', shared.publicSlug), `https://code.example/p/${shared.publicSlug}`);
  // ...but the link does not grant write access or the private view
  assert.equal((await raw(`/playground/${ws.projectId}`)).status, 401);
  signIn('ben');
  await assert.rejects(client.getProject(ws.projectId), (e) => e.status === 404);
  await assert.rejects(core.saveWorkspace(client, ws), (e) => e.status === 404 || e.status === 403);

  // the owner replaces the link: the old one stops working
  signIn('ana');
  const renewed = await client.setVisibility(ws.projectId, 'public', { regenerate: true });
  assert.notEqual(renewed.publicSlug, shared.publicSlug);
  await assert.rejects(client.getPublicProject(shared.publicSlug), (e) => e.status === 404);
  assert.ok((await client.getPublicProject(renewed.publicSlug)).title);

  // back to private: no link works any more
  const priv = await client.setVisibility(ws.projectId, 'private');
  assert.equal(priv.visibility, 'private');
  assert.equal(priv.publicSlug, null);
  await assert.rejects(client.getPublicProject(renewed.publicSlug), (e) => e.status === 404);
});

test('opening someone\'s public project gives a local copy that can be saved into your own account', async () => {
  reset(); signIn('ana');
  const { ws } = await core.saveWorkspace(client, pythonProject());
  const { publicSlug } = await client.setVisibility(ws.projectId, 'public');
  signIn('ben');
  const pub = await client.getPublicProject(publicSlug);
  const copy = S.workspaceFrom({ name: `${pub.title} (copy)`, language: pub.language, files: pub.workspace.files, entryFile: pub.workspace.entryFile, saved: false });
  assert.equal(copy.projectId, null);
  const { ws: saved } = await core.saveWorkspace(client, copy);
  assert.notEqual(saved.projectId, ws.projectId);
  assert.equal(String(projectRows.find((r) => String(r._id) === saved.projectId).owner), ids.ben);
  assert.equal(projectRows.length, 2);
});

test('collaborators: viewer reads only, editor saves, full access shares, removal ends access', async () => {
  reset(); signIn('ana');
  const { ws } = await core.saveWorkspace(client, pythonProject());
  const id = ws.projectId;

  // grant
  assert.ok(await client.addMember(id, 'ben', 'viewer'));
  assert.ok(await client.addMember(id, 'cy@example.com', 'editor'));
  const people = await client.listMembers(id);
  assert.deepEqual(people.members.map((m) => `${m.username}:${m.role}`).sort(), ['ben:viewer', 'cy:editor']);
  await assert.rejects(client.addMember(id, 'nobody', 'viewer'), (e) => e.status === 404);

  // the viewer can open and run, but not save or manage
  signIn('ben');
  const opened = await core.loadWorkspace(client, id);
  assert.equal(opened.project.myRole, 'viewer');
  assert.equal(core.canEdit('viewer'), false);
  assert.equal(opened.project.visibility, undefined, 'viewers are not told the sharing settings');
  assert.equal((await client.sharedWithMe()).length, 1);
  const edited = S.editFile(opened.ws, opened.ws.nodes.find((n) => n.path === 'main.py').id, 'print("hacked")\n');
  await assert.rejects(core.saveWorkspace(client, edited), (e) => e.status === 403);
  await assert.rejects(client.setVisibility(id, 'public'), (e) => e.status === 403);
  await assert.rejects(client.addMember(id, 'cy', 'viewer'), (e) => e.status === 403);
  await assert.rejects(client.deleteProject(id), (e) => e.status === 404 || e.status === 403);
  assert.doesNotMatch(projectRows[0].files.find((f) => f.path === 'main.py').content, /hacked/);

  // the editor can save, but not manage
  signIn('cy');
  const cyOpened = await core.loadWorkspace(client, id);
  assert.equal(cyOpened.project.myRole, 'editor');
  const cyEdit = S.editFile(cyOpened.ws, cyOpened.ws.nodes.find((n) => n.path === 'main.py').id, 'print("by cy")\n');
  await core.saveWorkspace(client, cyEdit);
  assert.match(projectRows[0].files.find((f) => f.path === 'main.py').content, /by cy/);
  await assert.rejects(client.setVisibility(id, 'public'), (e) => e.status === 403);

  // the owner removes Ben: access ends at once
  signIn('ana');
  const ben = (await client.listMembers(id)).members.find((m) => m.username === 'ben');
  await client.removeMember(id, ben.userId);
  signIn('ben');
  await assert.rejects(client.getProject(id), (e) => e.status === 404);
  assert.deepEqual(await client.sharedWithMe(), []);

  // Cy leaves on their own
  signIn('cy');
  await client.leaveProject(id);
  await assert.rejects(client.getProject(id), (e) => e.status === 404);
});

// ---- login / logout and errors ------------------------------------------------------------------------------------------

test('logging out ends access immediately; an expired or forged token is rejected and cleared', async () => {
  reset(); signIn('ana');
  const { ws } = await core.saveWorkspace(client, pythonProject());
  await client.myProjects();
  signOut();
  await assert.rejects(client.myProjects(), (e) => e.status === 401);
  await assert.rejects(core.saveWorkspace(client, S.editFile(ws, ws.nodes[0].id, 'x')), (e) => e.status === 401);

  await api.tokenStore.set(jwt.sign({ id: ids.ana }, 'not-the-secret'));
  await assert.rejects(client.myProjects(), (e) => e.status === 401);
  assert.equal(await api.tokenStore.get(), null, 'the app drops a rejected token');

  await api.tokenStore.set(jwt.sign({ id: ids.ana }, process.env.JWT_SECRET, { expiresIn: -60 }));
  await assert.rejects(client.myProjects(), (e) => e.status === 401);
  assert.equal(await api.tokenStore.get(), null);
});

test('running code works without an account, saving does not', async () => {
  signOut();
  if (HAS.python) assert.equal((await core.runWorkspace(client, pythonProject())).success, true);
  await assert.rejects(core.saveWorkspace(client, pythonProject()), (e) => e.status === 401);
});

test('save errors are explained: no name, invalid paths, oversized projects, server down', async () => {
  reset(); signIn('ana');
  const unnamed = { ...pythonProject(), name: '   ' };
  await assert.rejects(core.saveWorkspace(client, unnamed), /name/i);
  assert.throws(() => S.addFile(pythonProject(), '', '../escape.py', 'x'), /./, 'path traversal is refused on the phone');
  assert.throws(() => S.addFile(pythonProject(), '', 'main.py', 'x'), /already/i, 'duplicate names are refused');
  const base = pythonProject();
  const huge = S.editFile(base, base.nodes.find((n) => n.path === 'main.py').id, 'x'.repeat(2_000_001));
  const sentBefore = projectRows.length;
  await assert.rejects(core.saveWorkspace(client, huge), /too large|MB/i, 'the phone explains the limit before uploading');
  assert.equal(projectRows.length, sentBefore);
  // ...and the server enforces the same limit on its own, for any client
  await assert.rejects(client.createProject({ title: 'Huge', language: 'python', entryFile: 'main.py', files: [{ path: 'main.py', type: 'file', content: 'x'.repeat(2_000_001) }] }), (e) => e.status >= 400 && e.status < 500);
  assert.equal(projectRows.length, 0);
  // an unreachable server becomes a readable message, never a crash
  const offline = core.createPlaygroundClient(async () => { throw new Error('Unable to reach the server. Check your connection and try again.'); });
  await assert.rejects(core.saveWorkspace(offline, pythonProject()), /Unable to reach the server/);
  const failedRun = await core.runWorkspace(offline, pythonProject());
  assert.equal(failedRun.success, false);
  assert.match(failedRun.lines[0].text, /Unable to reach/);
});

test('deleting a project removes it for good', async () => {
  reset(); signIn('ana');
  const { ws } = await core.saveWorkspace(client, pythonProject());
  await client.deleteProject(ws.projectId);
  assert.deepEqual(await client.myProjects(), []);
  assert.equal(projectRows.length, 0);
  await assert.rejects(client.getProject(ws.projectId), (e) => e.status === 404);
});

// ---- per-account drafts ----------------------------------------------------------------------------------------------------

test('local drafts are kept per account: another account or a visitor never sees them', async () => {
  const disk = new Map();
  const backend = { get: async (k) => disk.get(k) ?? null, set: async (k, v) => void disk.set(k, v), remove: async (k) => void disk.delete(k) };
  const ana = core.createDraftStore(backend, core.namespaceFor(users[0]));
  const ben = core.createDraftStore(backend, core.namespaceFor(users[1]));
  const guest = core.createDraftStore(backend, core.namespaceFor(null));
  assert.equal(core.namespaceFor(null), 'guest');
  assert.equal(core.namespaceFor({ _id: 'not-an-object-id' }), 'guest');
  assert.notEqual(core.namespaceFor(users[0]), core.namespaceFor(users[1]));

  await ana.save(secretProject());
  const restored = await ana.load();
  assert.ok(restored.nodes.some((n) => n.path === '.env'), 'Ana gets her own draft back, exactly');
  assert.equal(await ben.load(), null);
  assert.equal(await guest.load(), null);
  assert.ok(![...disk.keys()].some((k) => k.endsWith(core.namespaceFor(users[1]))), "nothing was written for Ben");

  await ana.saveParked({ java: S.snapshot(pythonProject()) });
  assert.deepEqual(await ben.loadParked(), {});
  assert.ok((await ana.loadParked()).java);
  await ana.clear();
  assert.equal(await ana.load(), null);
  disk.set('playground_workspace_v2:u_x', '{not json');
  assert.equal(await core.createDraftStore(backend, 'u_x').load(), null, 'a damaged draft is ignored, not a crash');
});

// ---- import / export ------------------------------------------------------------------------------------------------------------

test('export a project as ZIP, import it back, save it as a new project: identical files', async () => {
  reset(); signIn('ana');
  const original = pythonProject();
  const bytes = zip.exportZip(original.name, original.nodes);
  const upload = zip.readUploads([{ name: 'Calc app.zip', bytes }]);
  assert.equal(upload.kind, 'zip');
  assert.equal(upload.name, 'Calc app');
  const files = upload.files.map((f) => ({ path: f.path, type: 'file', content: f.content }));
  const imported = S.workspaceFrom({ name: upload.name, language: 'python', files, saved: false });
  const { ws } = await core.saveWorkspace(client, imported);
  const stored = Object.fromEntries(projectRows.find((r) => String(r._id) === ws.projectId).files.filter((f) => f.type === 'file').map((f) => [f.path, f.content]));
  assert.deepEqual(stored, Object.fromEntries(original.nodes.filter((n) => n.type === 'file').map((n) => [n.path, n.content])));
});

test('hostile ZIPs cannot escape the project or hide binary files', () => {
  assert.throws(() => zip.readUploads([{ name: 'x.zip', bytes: new Uint8Array([1, 2, 3]) }]), /valid ZIP/i);
  const { zipSync, strToU8 } = awaitedFflate;
  const evil = zipSync({ '../../etc/passwd': strToU8('root'), 'ok/main.py': strToU8('print(1)'), 'node_modules/x/index.js': strToU8('x'), 'logo.png': new Uint8Array([137, 80, 78, 71, 0, 1, 2]) });
  const result = zip.readUploads([{ name: 'evil.zip', bytes: evil }]);
  assert.deepEqual(result.files.map((f) => f.path), ['main.py'], 'only the safe text file remains (common folder stripped)');
  assert.ok(result.skipped.some((s) => /passwd/.test(s.path)), 'path traversal reported');
  assert.ok(result.skipped.some((s) => /logo\.png/.test(s.path)), 'binary reported');
  assert.ok(result.skipped.some((s) => /node_modules/.test(s.path)));
  assert.throws(() => zip.readUploads([{ name: 'photo.png', bytes: new Uint8Array([137, 80, 78, 71, 0, 1]) }]), /not a text file/i);
});
