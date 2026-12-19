// Contract check: every API call the app can make must match a route the server really registers
// (method + path). It reads the server's route files, so it only runs inside the full repository checkout.
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { test } from 'node:test';

process.env.EXPO_PUBLIC_API_URL = 'https://api.test/api';
const serverSrc = new URL('../../server/src/', import.meta.url);
const present = existsSync(new URL('server.js', serverSrc));

// ---- the server side: "METHOD /api/<mount>/<path>" patterns -----------------------------------------------
const serverRoutes = () => {
  const main = readFileSync(new URL('server.js', serverSrc), 'utf8');
  const files = Object.fromEntries([...main.matchAll(/import (\w+) from '\.\/routes\/(\w+)\.js'/g)].map(([, name, file]) => [name, file]));
  const out = [];
  for (const [, mount, name] of main.matchAll(/app\.use\('(\/api\/[\w/]+)',\s*(\w+)\)/g)) {
    const text = readFileSync(new URL(`routes/${files[name]}.js`, serverSrc), 'utf8');
    for (const [, variable, method, path] of text.matchAll(/(\w+)\.(get|post|put|patch|delete)\(\s*'([^']*)'/g)) {
      const prefix = variable === 'adminRouter' ? '/admin' : ''; // documentRoutes mounts its adminRouter at /admin
      out.push(`${method.toUpperCase()} ${mount}${prefix}${path === '/' ? '' : path}`);
    }
  }
  return out;
};
const toRegex = (pattern) => {
  const [method, path] = pattern.split(' ');
  return new RegExp(`^${method} ${path.replace(/:[A-Za-z]+/g, '[^/]+')}$`);
};

// ---- the app side: call every request function with dummy arguments and record what it sends -----------------
const recorded = [];
globalThis.fetch = async (url, init = {}) => {
  recorded.push(`${init.method || 'GET'} ${String(url).replace('https://api.test', '').split('?')[0]}`);
  return { ok: true, status: 200, json: async () => ({}) };
};

const NOT_REQUESTS = new Set(['buildQuery', 'fileUrl', 'thumbnailUrl', 'viewerSource', 'sendForm', 'uploadDocument', 'replaceDocumentFile', 'downloadDocument', 'downloadNotePdf', 'uploadThumbnail', 'ROLE_LABEL', 'canEdit', 'canManage', 'signup', 'default']);

test('every endpoint the app calls exists on the server (same method and path)', { skip: !present && 'server/ not found next to mobile/' }, async () => {
  const known = serverRoutes().map(toRegex);
  assert.ok(known.length > 40, `parsed ${known.length} server routes`);

  for (const file of ['admin', 'ai', 'auth', 'contact', 'documents', 'notes', 'playground', 'projects', 'resume']) {
    const mod = await import(`../services/${file}.js`);
    for (const [name, fn] of Object.entries(mod)) {
      if (typeof fn !== 'function' || NOT_REQUESTS.has(name)) continue;
      const before = recorded.length;
      try { await (name === 'ask' || name === 'report' ? fn('x', {}) : fn('x', 'y', 'z')); } catch { /* the call may reject on dummy data; only the request matters */ }
      for (const call of recorded.slice(before)) assert.ok(known.some((re) => re.test(call)), `${file}.${name} calls "${call}", which the server does not register`);
    }
  }
  // the multi-file Playground client (lib/playgroundCore.js) has its own request table: check it the same way
  const { createPlaygroundClient } = await import('../lib/playgroundCore.js');
  const playgroundCalls = [];
  const spy = createPlaygroundClient(async (path, options = {}) => { playgroundCalls.push(`${options.method || 'GET'} /api${path}`); return {}; });
  for (const [name, fn] of Object.entries(spy)) {
    const before = playgroundCalls.length;
    await fn('x', 'y', 'z');
    for (const call of playgroundCalls.slice(before)) assert.ok(known.some((re) => re.test(call)), `playground client ${name} calls "${call}", which the server does not register`);
  }
  assert.ok(playgroundCalls.length >= 14, `exercised ${playgroundCalls.length} playground calls`);

  // requests that are built outside the shared helper
  const manual = ['POST /api/auth/signup', 'POST /api/documents', 'POST /api/documents/manage/1/file', 'GET /api/documents/x/download', 'GET /api/documents/x/file', 'GET /api/documents/x/thumbnail', 'GET /api/notes/x/pdf', 'POST /api/notes/admin/thumbnail', 'GET /api/auth/google'];
  for (const call of manual) assert.ok(known.some((re) => re.test(call)), `no server route for "${call}"`);
  assert.ok(recorded.length > 50, `exercised ${recorded.length} calls`);
});
