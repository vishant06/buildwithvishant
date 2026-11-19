import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { build } from '../scripts/syncShared.mjs';
import * as S from '../lib/shared/state.js';
import { languages } from '../lib/shared/languages.js';
import { classifySyncPath, buildIgnore } from '../lib/shared/rules.js';

test('the shared copies are current (run "npm run sync:shared" after changing the website sources)', () => {
  const dir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../lib/shared');
  for (const { to, text } of build()) assert.equal(fs.readFileSync(path.join(dir, to), 'utf8'), text, `${to} is out of date`);
});

test('the phone uses the website\'s exact language list', () => {
  const ids = languages.map((l) => l.id);
  for (const id of ['web', 'javascript', 'typescript', 'python', 'java', 'c', 'cpp', 'csharp', 'go', 'rust', 'ruby', 'php', 'kotlin']) assert.ok(ids.includes(id), id);
  assert.ok(languages.length >= 20);
});

test('workspace rules work on the phone: new project, files, rename, limits', () => {
  let ws = S.templateWorkspace('python');
  assert.equal(S.entryPath(ws).endsWith('.py'), true);
  const added = S.addFile(ws, '', 'helpers.py', 'x = 1');
  ws = added.ws;
  assert.ok(ws.nodes.some((n) => n.path === 'helpers.py'));
  ws = S.renameItem(ws, ws.nodes.find((n) => n.path === 'helpers.py').id, 'utils.py');
  assert.ok(ws.nodes.some((n) => n.path === 'utils.py'));
  assert.throws(() => S.addFile(ws, '', '../evil.py', ''), /./);
});

test('sensitive and ignored files are protected by the same rules as the website', () => {
  const ig = buildIgnore({ gitignore: 'secret.txt\n' });
  assert.equal(classifySyncPath('.env', { ignore: ig }).kind, 'sensitive');
  assert.equal(classifySyncPath('node_modules/x/y.js', { ignore: ig }).kind, 'ignored');
  assert.equal(classifySyncPath('src/app.js', { ignore: ig }).sync, true);
});
