// The PDF upload sanitizer: real PDFs (forms with scripts, attachments, launch actions, scripts hidden in compressed
// object streams, password-protected, damaged), through BOTH engines (Ghostscript and the built-in rebuilder).
// Ghostscript tests are skipped on machines without it:  apt-get install ghostscript
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { chmodSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, beforeEach, test } from 'node:test';
import * as F from './helpers/pdfFixtures.js';
import { PdfRejected, inspectPdf } from '../src/services/pdfInspector.js';
import { findActiveContent, ghostscriptAvailable, resetSanitizerCache, sanitizePdf } from '../src/services/pdfSanitizer.js';

const HAS_GS = spawnSync('gs', ['--version']).status === 0;
const OLD_CHECK = /\/(?:JavaScript|JS|Launch|EmbeddedFiles?|RichMedia|SubmitForm|ImportData|XFA)(?![A-Za-z])/; // the rule that used to decide
const leftovers = () => readdirSync(tmpdir()).filter((name) => name.startsWith('pdfsan-'));
const textOf = async (buffer) => (await inspectPdf(buffer, { maxPages: 100, maxTextChars: 1e6 })).pageText.map((p) => p.text).join(' ');
const asString = (buffer) => buffer.toString('latin1');
const tmp = [];
const FAKE_VERSION = 'if [ "$1" = "--version" ]; then echo 10.0.0; exit 0; fi\n'; // the availability probe must succeed first
const scriptFile = (body) => { const dir = mkdtempSync(join(tmpdir(), 'fakegs-')); tmp.push(dir); const file = join(dir, 'gs'); writeFileSync(file, `#!/bin/sh\n${FAKE_VERSION}${body}\n`); chmodSync(file, 0o755); return file; };

beforeEach(() => { delete process.env.GS_PATH; delete process.env.PDF_SANITIZER; delete process.env.PDF_SANITIZE_TIMEOUT_MS; delete process.env.PDF_SANITIZE_CONCURRENCY; resetSanitizerCache(); });
after(() => { for (const dir of tmp) rmSync(dir, { recursive: true, force: true }); });

// Renders page 1 with Ghostscript and returns how different two PDFs look (0 = identical).
const renderDiff = (a, b, tolerance = 40) => {
  const render = (buffer, name) => { const dir = mkdtempSync(join(tmpdir(), 'render-')); tmp.push(dir); writeFileSync(join(dir, `${name}.pdf`), buffer); spawnSync('gs', ['-dSAFER', '-dBATCH', '-dNOPAUSE', '-dQUIET', '-sDEVICE=ppmraw', '-r60', '-dFirstPage=1', '-dLastPage=1', `-sOutputFile=${join(dir, `${name}.ppm`)}`, join(dir, `${name}.pdf`)]); return readFileSync(join(dir, `${name}.ppm`)); };
  const x = render(a, 'a'); const y = render(b, 'b');
  if (x.length !== y.length) return 100;
  let off = 0; for (let i = 20; i < x.length; i += 1) if (Math.abs(x[i] - y[i]) > tolerance) off += 1;
  return (100 * off) / x.length;
};

// ---- why the old rule was wrong ---------------------------------------------------------------------------------------------

test('the old byte search rejected harmless notes and waved dangerous ones through', async () => {
  const harmless = await F.binaryCoincidencePdf();
  const scripted = await F.formWithScriptsPdf();
  const hidden = await F.hiddenScriptPdf();
  assert.equal(OLD_CHECK.test(asString(harmless)), true, 'false alarm: binary data that merely contains "/JS "');
  assert.deepEqual(await findActiveContent(harmless), [], 'a real parse finds nothing dangerous in it');
  assert.equal(OLD_CHECK.test(asString(scripted)), false, 'the script was invisible to a text search (compressed object stream)');
  assert.equal(OLD_CHECK.test(asString(hidden)), false);
  assert.ok((await findActiveContent(scripted)).includes('javascript'));
  assert.ok((await findActiveContent(hidden)).includes('javascript'));
});

test('findActiveContent names every kind of active content it finds', async () => {
  assert.deepEqual(await findActiveContent(await F.normalPdf()), []);
  assert.deepEqual(await findActiveContent(await F.formWithScriptsPdf()), ['additional-actions', 'interactive-form', 'javascript', 'open-action']);
  assert.deepEqual(await findActiveContent(await F.attachmentPdf()), ['embedded-files']);
  assert.deepEqual(await findActiveContent(await F.launchPdf()), ['action-SubmitForm', 'launch-action']);
});

// ---- both engines ------------------------------------------------------------------------------------------------------------------

for (const engine of ['pdf-lib', 'ghostscript']) {
  const skip = engine === 'ghostscript' && !HAS_GS && 'Ghostscript is not installed';
  const run = async (buffer, options = { maxBytes: 15 * 1024 * 1024 }) => { process.env.PDF_SANITIZER = engine; resetSanitizerCache(); return sanitizePdf(buffer, options); };

  test(`[${engine}] a normal note keeps its pages, text and look`, { skip }, async () => {
    const original = await F.normalPdf();
    const { buffer, removed } = await run(original);
    assert.deepEqual(removed, []);
    assert.deepEqual(await findActiveContent(buffer), []);
    const info = await inspectPdf(buffer, { maxPages: 10, maxTextChars: 1e5 });
    assert.equal(info.pages, 2);
    assert.match(await textOf(buffer), /Binary search halves the search space.*Recursion always needs a base case/);
    if (HAS_GS) assert.ok(renderDiff(original, buffer) < 0.05, 'page 1 (text, drawing, image) looks the same');
  });

  test(`[${engine}] a richer note (embedded font, vector art, image, link, bookmarks) keeps text and look; links and bookmarks are dropped`, { skip }, async () => {
    const original = await F.complexPdf();
    const { buffer, engine: used } = await run(original);
    // Ghostscript 10.02 makes this file's text unreadable; the fidelity guard then rebuilds the original instead
    if (engine === 'ghostscript' && HAS_GS) assert.match(used, /^(rebuild|ghostscript\+rebuild)$/);
    assert.equal((await inspectPdf(buffer, { maxPages: 10, maxTextChars: 1e5 })).pages, 3);
    assert.equal(await textOf(buffer), await textOf(original), 'every word is still there, in the same order');
    if (HAS_GS) assert.ok(renderDiff(original, buffer) < 0.05);
    assert.doesNotMatch(asString(buffer), /example\.com\/os/, 'external links are not carried over');
  });

  test(`[${engine}] a form with JavaScript, an OpenAction and a document script is flattened and cleaned`, { skip }, async () => {
    const original = await F.formWithScriptsPdf();
    const { buffer, removed } = await run(original);
    assert.ok(removed.includes('javascript') && removed.includes('open-action') && removed.includes('interactive-form'));
    assert.deepEqual(await findActiveContent(buffer), []);
    assert.doesNotMatch(asString(buffer), /app\.alert|AFNumber|this\.print|\/JavaScript|\/AcroForm|\/OpenAction/);
    assert.match(await textOf(buffer), /Enrolment form.*Alice Student/, 'what the student typed is still readable');
    if (HAS_GS) assert.ok(renderDiff(original, buffer) < 0.05, 'the filled-in form looks the same');
  });

  test(`[${engine}] attachments are removed: neither the file nor its name survives`, { skip }, async () => {
    const { buffer } = await run(await F.attachmentPdf());
    assert.deepEqual(await findActiveContent(buffer), []);
    assert.doesNotMatch(asString(buffer), /tool\.exe|MZ pretend|EmbeddedFile/);
    assert.match(await textOf(buffer), /Binary search/);
  });

  test(`[${engine}] launch, submit-form and link actions are removed`, { skip }, async () => {
    const { buffer } = await run(await F.launchPdf());
    assert.deepEqual(await findActiveContent(buffer), []);
    assert.doesNotMatch(asString(buffer), /cmd\.exe|evil\.example|SubmitForm|\/Launch|\/Annots/);
  });

  test(`[${engine}] scripts hidden in object streams are removed`, { skip }, async () => {
    const { buffer, removed } = await run(await F.hiddenScriptPdf());
    assert.ok(removed.includes('javascript'));
    assert.deepEqual(await findActiveContent(buffer), []);
    assert.doesNotMatch(asString(buffer), /app\.alert/);
  });

  test(`[${engine}] a harmless PDF whose bytes merely look like "/JS" is accepted`, { skip }, async () => {
    const { buffer } = await run(await F.binaryCoincidencePdf());
    assert.match(await textOf(buffer), /Binary search/);
  });

  test(`[${engine}] images are never re-compressed lossily (a random-noise image renders exactly the same)`, { skip: skip || (!HAS_GS && 'needs Ghostscript to render') }, async () => {
    const original = await F.noiseImagePdf();
    const { buffer } = await run(original);
    assert.equal(renderDiff(original, buffer, 2), 0);
  });

  test(`[${engine}] image-only scans are accepted (no text)`, { skip }, async () => {
    const original = await F.scannedPdf();
    const { buffer } = await run(original);
    const info = await inspectPdf(buffer, { maxPages: 10, maxTextChars: 1e5 });
    assert.equal(info.hasText, false);
    if (HAS_GS) assert.ok(renderDiff(original, buffer) < 0.05, 'the scanned image is still on the page');
  });

  test(`[${engine}] malformed, truncated, empty and fake PDFs are refused safely and leave no temp files`, { skip }, async () => {
    const before = leftovers().length;
    const good = await F.normalPdf();
    const cases = [Buffer.alloc(0), Buffer.from('MZ not a pdf at all, just some text pretending'), F.truncated(good), F.garbage(), Buffer.concat([Buffer.from('xx'), good])];
    for (const bad of cases) await assert.rejects(run(bad), (error) => error instanceof PdfRejected && error.status >= 400 && error.status < 500);
    assert.equal(leftovers().length, before, 'temporary files were cleaned up');
  });

  test(`[${engine}] password-protected PDFs get a clear message`, { skip: skip || (!HAS_GS && 'needs Ghostscript to create the fixture') }, async () => {
    const encrypted = await F.encryptedPdf();
    assert.ok(encrypted, 'fixture created');
    await assert.rejects(run(encrypted), /Password-protected/);
  });

  test(`[${engine}] the size limit applies to the cleaned file`, { skip }, async () => {
    await assert.rejects(run(await F.normalPdf(), { maxBytes: 500 }), /larger than/);
  });
}

// ---- failure handling and safety ----------------------------------------------------------------------------------------------------

test('a PDF that still contains active content after cleaning is refused, never stored', async () => {
  process.env.PDF_SANITIZER = 'pdf-lib';
  await assert.rejects(sanitizePdf(await F.smuggledScriptPdf()), (error) => error instanceof PdfRejected && error.status === 422 && /active content/.test(error.message));
});

test('Ghostscript failing: auto mode falls back to the built-in rebuilder; strict mode refuses', { skip: process.platform === 'win32' && 'Uses a POSIX shell executable' }, async () => {
  process.env.GS_PATH = scriptFile('echo "Error: /undefined in garbage" >&2; exit 1');
  process.env.PDF_SANITIZER = 'auto';
  const result = await sanitizePdf(await F.formWithScriptsPdf());
  assert.equal(result.engine, 'rebuild');
  assert.deepEqual(await findActiveContent(result.buffer), []);
  process.env.PDF_SANITIZER = 'ghostscript';
  resetSanitizerCache();
  await assert.rejects(sanitizePdf(await F.normalPdf()), (error) => error.status === 422 && /could not safely process/.test(error.message));
});

test('no single tool is trusted: a "Ghostscript" that copies the file unchanged still yields a clean result', { skip: process.platform === 'win32' && 'Uses a POSIX shell executable' }, async () => {
  process.env.GS_PATH = scriptFile('for last; do :; done; for a in "$@"; do case "$a" in -sOutputFile=*) out="${a#-sOutputFile=}";; esac; done; cp "$last" "$out"');
  process.env.PDF_SANITIZER = 'ghostscript';
  const original = await F.formWithScriptsPdf();
  const result = await sanitizePdf(original);
  assert.equal(result.engine, 'ghostscript+rebuild');
  assert.deepEqual(await findActiveContent(result.buffer), []);
  assert.doesNotMatch(asString(result.buffer), /app\.alert/);
});

test('a Ghostscript that hangs is killed after the timeout and its temp files are removed', { skip: process.platform === 'win32' && 'Uses a POSIX shell executable' }, async () => {
  const before = leftovers().length;
  process.env.GS_PATH = scriptFile('exec sleep 30');
  process.env.PDF_SANITIZER = 'ghostscript';
  process.env.PDF_SANITIZE_TIMEOUT_MS = '600';
  const started = Date.now();
  await assert.rejects(sanitizePdf(await F.normalPdf()), (error) => error.status === 422 && /took too long/.test(error.message));
  assert.ok(Date.now() - started < 5000, 'gave up promptly');
  assert.equal(leftovers().length, before);
});

test('required Ghostscript missing: the upload is refused with a retry-later error (503), not stored unchecked', async () => {
  process.env.GS_PATH = '/nonexistent/gs';
  process.env.PDF_SANITIZER = 'ghostscript';
  const original = console.error; console.error = () => {};
  try { await assert.rejects(sanitizePdf(await F.normalPdf()), (error) => error.status === 503 && /temporarily unavailable/.test(error.message)); } finally { console.error = original; }
  assert.equal(await ghostscriptAvailable(), false);
});

test('auto mode without Ghostscript still sanitizes (built-in rebuilder)', async () => {
  process.env.GS_PATH = '/nonexistent/gs';
  const result = await sanitizePdf(await F.attachmentPdf());
  assert.equal(result.engine, 'rebuild');
  assert.doesNotMatch(asString(result.buffer), /tool\.exe/);
});

test('uploads are processed a few at a time and all complete', { skip: process.platform === 'win32' && 'Uses a POSIX shell executable' }, async () => {
  process.env.PDF_SANITIZE_CONCURRENCY = '1';
  const files = await Promise.all([F.normalPdf(), F.formWithScriptsPdf(), F.attachmentPdf(), F.launchPdf(), F.complexPdf(), F.scannedPdf()]);
  const results = await Promise.all(files.map((file) => sanitizePdf(file)));
  assert.equal(results.length, 6);
  for (const result of results) assert.deepEqual(await findActiveContent(result.buffer), []);
  assert.equal(leftovers().length, 0);
});

test('Ghostscript runs without the server\'s secrets in its environment', { skip: process.platform === 'win32' && 'Uses a POSIX shell executable' }, async () => {
  process.env.SECRET_FOR_TEST = 'do-not-leak';
  process.env.GS_PATH = scriptFile('env > "$TMPDIR/env.txt"; cp "$TMPDIR/env.txt" /tmp/gs-env-dump.txt; exit 1');
  process.env.PDF_SANITIZER = 'auto';
  await sanitizePdf(await F.normalPdf());
  const dump = readFileSync('/tmp/gs-env-dump.txt', 'utf8');
  rmSync('/tmp/gs-env-dump.txt');
  delete process.env.SECRET_FOR_TEST;
  assert.doesNotMatch(dump, /SECRET_FOR_TEST|do-not-leak|JWT_SECRET/);
  assert.match(dump, /TMPDIR=/);
});
