// Saved projects: the app's real request helper and Playground engine, with only the network replaced.
import assert from 'node:assert/strict';
import { beforeEach, test } from 'node:test';

const api = await import('../services/api.js');
const core = await import('../lib/playgroundCore.js');
const client = core.createPlaygroundClient(api.default);

let calls, routes, loggedOut;
globalThis.fetch = async (url, options) => {
  const path = url.slice(api.API_URL.length);
  calls.push({ path, auth: options.headers.Authorization });
  const [status, body] = routes[path];
  return new Response(JSON.stringify(body), { status });
};

beforeEach(async () => {
  calls = [];
  loggedOut = 0;
  api.registerUnauthorizedHandler(() => { loggedOut += 1; });
  await api.tokenStore.set('token-1');
});

test('both lists are fetched with the signed-in token', async () => {
  routes = {
    '/playground/my': [200, [{ _id: 'p1', title: 'Mine' }]],
    '/playground/shared': [200, [{ _id: 'p2', title: 'Theirs', myRole: 'viewer' }]],
  };
  const lists = await core.fetchSavedProjects(client);

  assert.equal(lists.mine[0].title, 'Mine');
  assert.equal(lists.shared[0].myRole, 'viewer');
  assert.deepEqual(calls.map((c) => c.path).sort(), ['/playground/my', '/playground/shared']);
  assert.ok(calls.every((c) => c.auth === 'Bearer token-1'));
});

test('an expired session clears the token and signs the app out', async () => {
  routes = { '/playground/my': [401, { message: 'Not authorized' }], '/playground/shared': [401, { message: 'Not authorized' }] };

  await assert.rejects(core.fetchSavedProjects(client), (error) => error.status === 401);
  assert.equal(await api.tokenStore.get(), null);
  assert.ok(loggedOut >= 1);
});

test('server errors and malformed lists are reported', async () => {
  routes = { '/playground/my': [500, { message: 'Server error' }], '/playground/shared': [200, []] };
  await assert.rejects(core.fetchSavedProjects(client), /Server error/);

  routes = { '/playground/my': [200, {}], '/playground/shared': [200, []] };
  await assert.rejects(core.fetchSavedProjects(client), /unexpected project list/);
});

test('opening a saved project loads all its files and the entry file', async () => {
  routes = {
    '/playground/p1': [200, {
      _id: 'p1', title: 'Calc', language: 'python', updatedAt: '2026-12-01T10:00:00.000Z', myRole: 'owner',
      workspace: {
        entryFile: 'main.py',
        files: [
          { path: 'main.py', type: 'file', content: 'print(1)' },
          { path: 'pkg', type: 'folder' },
          { path: 'pkg/util.py', type: 'file', content: 'x = 2' },
        ],
      },
    }],
  };
  const { ws } = await core.loadWorkspace(client, 'p1');

  assert.equal(ws.projectId, 'p1');
  assert.equal(ws.name, 'Calc');
  assert.equal(ws.serverUpdatedAt, '2026-12-01T10:00:00.000Z');
  const content = Object.fromEntries(ws.nodes.filter((n) => n.type === 'file').map((n) => [n.path, n.content]));
  assert.deepEqual(content, { 'main.py': 'print(1)', 'pkg/util.py': 'x = 2' });
  assert.equal(ws.nodes.find((n) => n.id === ws.entryId).path, 'main.py');
});
