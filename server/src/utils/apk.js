import { createHash } from 'crypto';
import { createReadStream } from 'fs';
import { open, stat } from 'fs/promises';

// An APK is a ZIP whose central directory lists AndroidManifest.xml.
export async function inspectApk(path) {
  const { size } = await stat(path);
  const file = await open(path, 'r');
  try {
    const head = Buffer.alloc(4);
    await file.read(head, 0, 4, 0);
    const length = Math.min(size, 65557);
    const tail = Buffer.alloc(length);
    await file.read(tail, 0, length, size - length);
    const end = tail.lastIndexOf(Buffer.from('PK\x05\x06'));
    if (head.toString('latin1') !== 'PK\x03\x04' || end < 0 || end + 22 > length) return null;
    const dirSize = tail.readUInt32LE(end + 12);
    const dirStart = tail.readUInt32LE(end + 16);
    if (!dirSize || dirSize > 20e6 || dirStart + dirSize > size) return null;
    const dir = Buffer.alloc(dirSize);
    await file.read(dir, 0, dirSize, dirStart);
    if (!dir.includes('AndroidManifest.xml')) return null;
  } finally {
    await file.close();
  }
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(path)) hash.update(chunk);
  return { size, sha256: hash.digest('hex') };
}

const parts = (v) => { const [core, ...pre] = v.split('-'); return [core.split('.').map(Number), pre.join('-')]; };

// Newest first; 1.10.0 > 1.9.0 and 2.0.0 > 2.0.0-beta.
export function compareDesc(a, b) {
  const [x, xp] = parts(a.version); const [y, yp] = parts(b.version);
  for (let i = 0; i < 3; i += 1) if (x[i] !== y[i]) return y[i] - x[i];
  if (!xp || !yp) return xp ? 1 : yp ? -1 : 0;
  return yp.localeCompare(xp, 'en', { numeric: true });
}
