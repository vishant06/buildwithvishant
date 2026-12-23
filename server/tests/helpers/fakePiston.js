// A tiny Piston-compatible executor for tests: it REALLY runs the submitted files with the interpreters installed on
// this machine (python3, node, g++, java), in a throw-away folder. It exists so the Playground's multi-file runs can
// be tested end to end without the production sandbox. Never use it outside tests (it is not sandboxed).
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const run = (command, args, cwd, input) => {
  const started = Date.now();
  const result = spawnSync(command, args, { cwd, input, encoding: 'utf8', timeout: 20_000, windowsHide: true });
  return { stdout: result.stdout || '', stderr: result.stderr || '', code: result.status ?? 1, signal: result.signal || null, wall_time: Date.now() - started };
};

export const startFakePiston = async () => {
  const requests = [];
  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      const body = JSON.parse(raw || '{}');
      requests.push(body);
      const dir = mkdtempSync(join(tmpdir(), 'fake-piston-'));
      try {
        const files = body.files || [];
        for (const file of files) {
          const name = file.name || file.path;
          mkdirSync(dirname(join(dir, name)), { recursive: true });
          writeFileSync(join(dir, name), file.content ?? '');
        }
        const entry = files[0].name || files[0].path; // the executor convention: the entry file is listed first
        const names = files.map((f) => f.name || f.path);
        let compile;
        let outcome;
        switch (body.language) {
          case 'python': outcome = run('python3', [entry], dir, body.stdin); break;
          case 'javascript': outcome = run('node', [entry], dir, body.stdin); break;
          case 'c++': {
            compile = run('g++', ['-o', 'app', ...names.filter((n) => /\.(cpp|cc|cxx)$/.test(n))], dir);
            if (compile.code === 0) outcome = run(process.platform === 'win32' ? './app.exe' : './app', [], dir, body.stdin);
            break;
          }
          case 'java': {
            compile = run('javac', names.filter((n) => n.endsWith('.java')), dir);
            if (compile.code === 0) outcome = run('java', ['-cp', '.', body.main_class || entry.replace(/\.java$/, '').split('/').pop()], dir, body.stdin);
            break;
          }
          default:
            res.writeHead(400, { 'Content-Type': 'application/json' });
            return res.end(JSON.stringify({ message: `fake executor: ${body.language} is not available in tests` }));
        }
        res.writeHead(200, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ language: body.language, compile: compile ? { stdout: compile.stdout, stderr: compile.stderr, output: compile.stderr || compile.stdout, code: compile.code } : undefined, run: outcome }));
      } finally {
        rmSync(dir, { recursive: true, force: true });
      }
    });
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  return { url: `http://127.0.0.1:${server.address().port}`, requests, close: () => new Promise((resolve) => server.close(resolve)) };
};
