import { test, mock } from 'node:test';
import assert from 'node:assert/strict';
import { writeFile, mkdtemp } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';

import { compareDesc, inspectApk } from '../src/utils/apk.js';
import AppVersion from '../src/models/AppVersion.js';
import { publish } from '../src/controllers/appVersionController.js';

// Small uncompressed ZIP fixture, portable across operating systems.
function testApkZip() {
  const name = Buffer.from('AndroidManifest.xml');
  const data = Buffer.from('x');
  let crc = 0xffffffff;
  for (const byte of data) {
    crc ^= byte;
    for (let i = 0; i < 8; i++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  crc = (crc ^ 0xffffffff) >>> 0;
  const local = Buffer.alloc(30);
  local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4);
  local.writeUInt32LE(crc, 14); local.writeUInt32LE(data.length, 18);
  local.writeUInt32LE(data.length, 22); local.writeUInt16LE(name.length, 26);
  const central = Buffer.alloc(46);
  central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4);
  local.copy(central, 6, 4, 30);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10);
  end.writeUInt32LE(central.length + name.length, 12);
  end.writeUInt32LE(local.length + name.length + data.length, 16);
  return Buffer.concat([local, name, data, central, name, end]);
}

const makeApk = async () => {
  const dir = await mkdtemp(join(tmpdir(), 'apk-'));
  await writeFile(join(dir, 'a.apk'), testApkZip());
  return join(dir, 'a.apk');
};

test('semantic sort and APK validation', async () => {
  const sorted = ['1.9.0', '2.0.0-beta', '1.10.0', '2.0.0'].map((version) => ({ version })).sort(compareDesc);
  assert.deepEqual(sorted.map((v) => v.version), ['2.0.0', '2.0.0-beta', '1.10.0', '1.9.0']);
  assert.ok(await inspectApk(await makeApk()));
  await writeFile(join(tmpdir(), 'bad.apk'), 'not a zip');
  assert.equal(await inspectApk(join(tmpdir(), 'bad.apk')), null);
});

for (const failure of ['upload', 'database']) {
  test(`${failure} failure removes the draft release`, async () => {
    Object.assign(process.env, { GITHUB_TOKEN: 't', GITHUB_OWNER: 'o', GITHUB_REPO: 'r' });
    const path = await makeApk();
    const size = (await inspectApk(path)).size;
    const calls = [];
    mock.method(globalThis, 'fetch', async (url, options) => {
      const method = options.method || 'GET';
      calls.push(`${method} ${new URL(url).pathname}`);
      const json = (body, status = 200) => new Response(JSON.stringify(body), { status });
      if (url.includes('/releases/tags/')) return json({}, 404);
      if (url.includes('/assets?')) {
        for await (const _ of options.body);
        return failure === 'upload' ? json({}, 500) : json({ id: 2, state: 'uploaded', size });
      }
      if (method === 'DELETE') return new Response(null, { status: 204 });
      return json({ id: 1, tag_name: 'v1.1.0', assets: [{ id: 2, browser_download_url: 'https://x/a.apk' }] });
    });
    mock.method(AppVersion, 'exists', async () => null);
    mock.method(AppVersion, 'create', async () => { throw new Error('db down'); });
    let error;
    await publish({ body: { version: '1.1.0', releaseTitle: 'T' }, file: { path, originalname: 'a.apk' } }, {}, (e) => { error = e; });
    assert.ok(error);
    assert.ok(calls.includes('DELETE /repos/o/r/releases/1'), calls.join());
    mock.restoreAll();
  });
}
