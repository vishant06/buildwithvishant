// Admin-only routes, tested over real HTTP with the REAL express, jsonwebtoken, multer and authMiddleware.
// Only the database model (User) and the two controllers' side effects (email / Cloudinary / MongoDB) are replaced.
//   GET  /api/contact/messages  -> other people's names, emails and messages
//   POST /api/resume/upload     -> replaces the resume shown on the website
import assert from 'node:assert/strict';
import { after, before, mock, test } from 'node:test';
import express from 'express';
import jwt from 'jsonwebtoken';

process.env.JWT_SECRET = 'test-secret';
const USERS = {
  admin: { _id: 'admin', role: 'admin' },
  user: { _id: 'user', role: 'user' }
};
mock.module(new URL('../src/models/User.js', import.meta.url).href, {
  defaultExport: { findById: (id) => ({ select: async () => USERS[id] || null }) }
});

const calls = { messages: 0, upload: 0, contactPost: 0 };
mock.module(new URL('../src/controllers/contactController.js', import.meta.url).href, {
  namedExports: {
    createMessage: async (_req, res) => { calls.contactPost += 1; res.status(201).json({ ok: true }); },
    getMessages: async (_req, res) => { calls.messages += 1; res.json([{ name: 'Visitor', email: 'v@example.com', message: 'hi' }]); }
  }
});
mock.module(new URL('../src/controllers/resumeController.js', import.meta.url).href, {
  namedExports: {
    getLatestResume: async (_req, res) => res.json({ fileUrl: 'https://files.example/resume.pdf' }),
    uploadLatestResume: async (req, res) => { calls.upload += 1; res.status(201).json({ fileUrl: 'https://files.example/new.pdf', bytes: req.file?.size }); }
  }
});

mock.module(new URL('../src/controllers/adminController.js', import.meta.url).href, {
  namedExports: { deleteUser: () => {}, stats: () => {}, updateUser: () => {}, updateUserRole: () => {}, users: () => {} }
});
mock.module(new URL('../src/controllers/projectController.js', import.meta.url).href, {
  namedExports: Object.fromEntries(['createProject', 'deleteProject', 'getProjects', 'updateProject'].map(
    name => [name, (_req, res) => res.json({ ok: true })]
  ))
});

let server;
let base;
before(async () => {
  const { default: contactRoutes } = await import('../src/routes/contactRoutes.js');
  const { default: resumeRoutes } = await import('../src/routes/resumeRoutes.js');
  const { default: adminRoutes } = await import('../src/routes/adminRoutes.js');
  const app = express();
  app.use(express.json());
  app.use('/api/admin', adminRoutes);
  app.use('/api/contact', contactRoutes);
  app.use('/api/resume', resumeRoutes);
  // same shape as the real error handler: multer / validation errors carry a status
  app.use((error, _req, res, _next) => res.status(error.status || 500).json({ message: error.message }));
  await new Promise((resolve) => { server = app.listen(0, '127.0.0.1', resolve); });
  base = `http://127.0.0.1:${server.address().port}/api`;
});
after(() => server?.close());

const sign = (id, secret = process.env.JWT_SECRET, options = {}) => jwt.sign({ id }, secret, { expiresIn: '1h', ...options });
const auth = (token) => (token ? { Authorization: `Bearer ${token}` } : {});
const pdfForm = () => {
  const form = new FormData();
  form.append('resume', new Blob(['%PDF-1.4 test'], { type: 'application/pdf' }), 'resume.pdf');
  return form;
};

const tokens = {
  anonymous: undefined,
  forged: () => sign('admin', 'a-different-secret'),
  expired: () => sign('admin', process.env.JWT_SECRET, { expiresIn: -10 }),
  deletedUser: () => sign('ghost'),
  ordinaryUser: () => sign('user')
};

// ---- GET /contact/messages --------------------------------------------------------------------------------

for (const [name, make] of Object.entries(tokens)) {
  const expected = name === 'ordinaryUser' ? 403 : 401;
  test(`contact messages: ${name} gets ${expected} and the controller never runs`, async () => {
    calls.messages = 0;
    const response = await fetch(`${base}/contact/messages`, { headers: auth(typeof make === 'function' ? make() : make) });
    assert.equal(response.status, expected);
    assert.equal(calls.messages, 0);
  });
}

test('contact messages: an administrator can read them', async () => {
  calls.messages = 0;
  const response = await fetch(`${base}/contact/messages`, { headers: auth(sign('admin')) });
  assert.equal(response.status, 200);
  assert.equal((await response.json()).length, 1);
  assert.equal(calls.messages, 1);
});

test('the public contact form stays open to visitors', async () => {
  const response = await fetch(`${base}/contact`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: 'A', email: 'a@b.co', message: 'hello' }) });
  assert.equal(response.status, 201);
});

// ---- POST /resume/upload ---------------------------------------------------------------------------------

for (const [name, make] of Object.entries(tokens)) {
  const expected = name === 'ordinaryUser' ? 403 : 401;
  test(`resume upload: ${name} gets ${expected}; nothing is parsed or uploaded`, async () => {
    calls.upload = 0;
    const response = await fetch(`${base}/resume/upload`, { method: 'POST', headers: auth(make?.()), body: pdfForm() });
    assert.equal(response.status, expected);
    assert.equal(calls.upload, 0);
  });
}

test('resume upload: an administrator can replace the resume', async () => {
  calls.upload = 0;
  const response = await fetch(`${base}/resume/upload`, { method: 'POST', headers: auth(sign('admin')), body: pdfForm() });
  assert.equal(response.status, 201);
  assert.equal(calls.upload, 1);
  assert.ok((await response.json()).bytes > 0, 'the file reached the controller');
});

test('resume upload: even an administrator cannot upload a non-PDF', async () => {
  calls.upload = 0;
  const form = new FormData();
  form.append('resume', new Blob(['hi'], { type: 'text/plain' }), 'x.txt');
  const response = await fetch(`${base}/resume/upload`, { method: 'POST', headers: auth(sign('admin')), body: form });
  assert.equal(response.status, 400);
  assert.equal(calls.upload, 0);
});

test('reading the latest resume stays public', async () => {
  const response = await fetch(`${base}/resume/latest`);
  assert.equal(response.status, 200);
});

test('portfolio management requires an administrator for every action', async () => {
  for (const [method, path] of [['GET', '/portfolio'], ['POST', '/portfolio'], ['PUT', '/portfolio/id'], ['DELETE', '/portfolio/id']]) {
    for (const [token, status] of [[undefined, 401], [sign('user'), 403], [sign('admin'), 200]]) {
      const response = await fetch(base + '/admin' + path, { method, headers: auth(token) });
      assert.equal(response.status, status, method + ' ' + path);
    }
  }
});
