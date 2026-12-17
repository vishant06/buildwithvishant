// GET /api/contact/messages holds other people's names, emails and messages: administrators only.
// Runs the REAL route wiring and the REAL protect / authorize middleware; only express, jsonwebtoken, the User model and
// the controller are replaced (no database, no network). Run with:  npm test
import assert from 'node:assert/strict';
import { before, mock, test } from 'node:test';

const routes = []; // { method, path, handlers }
const fakeRouter = () => {
  const add = (method) => (path, ...handlers) => routes.push({ method, path, handlers });
  return { get: add('GET'), post: add('POST') };
};
mock.module('express', { defaultExport: { Router: fakeRouter }, namedExports: { Router: fakeRouter } });

// a token is just the user id here: "admin-token" / "user-token"
mock.module('jsonwebtoken', {
  defaultExport: { verify: (token) => { if (!/^(admin|user)-token$/.test(token)) throw new Error('bad token'); return { id: token.split('-')[0] }; } }
});
const USERS = { admin: { _id: 'admin', role: 'admin' }, user: { _id: 'user', role: 'user' } };
mock.module(new URL('../src/models/User.js', import.meta.url).href, {
  defaultExport: { findById: (id) => ({ select: async () => USERS[id] || null }) }
});

let controllerCalls = 0;
mock.module(new URL('../src/controllers/contactController.js', import.meta.url).href, {
  namedExports: {
    createMessage: async (_req, res) => res.status(201).json({ ok: true }),
    getMessages: async (_req, res) => { controllerCalls += 1; res.json([{ name: 'Visitor', email: 'v@example.com', message: 'hi' }]); }
  }
});

before(async () => { await import('../src/routes/contactRoutes.js'); });

// Runs a handler chain the way express would, and reports what the client would get.
const run = async (handlers, headers = {}) => {
  const out = { status: 200, body: undefined, reachedController: false };
  const res = { status(code) { out.status = code; return this; }, json(body) { out.body = body; return this; } };
  const req = { headers, body: {} };
  for (const [index, handler] of handlers.entries()) {
    const last = index === handlers.length - 1;
    if (last) out.reachedController = true; // the last handler is the controller; it answers instead of calling next()
    let advanced = false;
    await handler(req, res, () => { advanced = true; });
    if (!advanced) return out;
  }
  return out;
};
const messagesRoute = () => routes.find((r) => r.method === 'GET' && r.path === '/messages');

test('GET /messages is registered behind protect AND authorize (three handlers)', () => {
  assert.ok(messagesRoute(), 'route exists');
  assert.equal(messagesRoute().handlers.length, 3, 'protect, authorize("admin"), controller');
});

test('anonymous visitors get 401 and never reach the controller', async () => {
  controllerCalls = 0;
  const out = await run(messagesRoute().handlers);
  assert.equal(out.status, 401);
  assert.equal(controllerCalls, 0);
});

test('an invalid token gets 401', async () => {
  const out = await run(messagesRoute().handlers, { authorization: 'Bearer forged' });
  assert.equal(out.status, 401);
  assert.equal(controllerCalls, 0);
});

test('an ordinary signed-in user gets 403 and never reaches the controller', async () => {
  const out = await run(messagesRoute().handlers, { authorization: 'Bearer user-token' });
  assert.equal(out.status, 403);
  assert.equal(out.body.message, 'You are not authorized for this action');
  assert.equal(controllerCalls, 0);
});

test('an administrator can read the messages', async () => {
  const out = await run(messagesRoute().handlers, { authorization: 'Bearer admin-token' });
  assert.equal(out.status, 200);
  assert.equal(out.reachedController, true);
  assert.equal(controllerCalls, 1);
  assert.equal(out.body.length, 1);
});

test('the public contact form (POST /) stays open to everyone', async () => {
  const post = routes.find((r) => r.method === 'POST' && r.path === '/');
  assert.equal(post.handlers.length, 1, 'no auth middleware on the public form');
  const out = await run(post.handlers);
  assert.equal(out.status, 201);
});
