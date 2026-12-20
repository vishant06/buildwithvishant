import { spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmod, mkdtemp, readFile, rm, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFStream } from 'pdf-lib';
import { PdfRejected, checkPdfBytes, inspectPdf, sampleText } from './pdfInspector.js';

// Every uploaded note PDF is REBUILT before it is stored, and the rebuilt file is checked again.
//
//   upload -> basic checks -> sanitize (Ghostscript, or the pure-JS rebuilder) -> structural re-check
//          -> read it with pdf.js (page count, text) -> store the CLEAN bytes
//
// Why not just look for "/JavaScript" in the bytes (what this used to do)?
//   * It rejected harmless files: compressed image data can contain "/JS " by chance, and ordinary
//     fillable forms carry formatting scripts. People got "scripts, embedded files or form actions"
//     for perfectly good lecture notes.
//   * It missed real attacks: since PDF 1.5 objects can live inside compressed object streams
//     (or use #-escaped names like /J#61vaScript), which a raw byte search cannot see.
// So: remove the dangerous features, then verify by PARSING the result and walking every object.

// ---- what counts as active / external content ---------------------------------------------------------------------------

// Action types (value of /S in an action dictionary) that run code, leave the file, or send data.
const DANGEROUS_ACTIONS = new Set(['JavaScript', 'Launch', 'SubmitForm', 'ImportData', 'GoToR', 'GoToE', 'Rendition', 'Movie', 'Sound', 'RichMediaExecute']);
// Dictionary keys that must not exist in a stored note.
const DANGEROUS_KEYS = new Map([
  ['JS', 'javascript'], ['JavaScript', 'javascript'],
  ['OpenAction', 'open-action'], ['AA', 'additional-actions'],
  ['EmbeddedFiles', 'embedded-files'], ['EF', 'embedded-files'], ['AF', 'embedded-files'],
  ['RichMedia', 'rich-media'], ['RichMediaContent', 'rich-media'], ['RichMediaSettings', 'rich-media'],
  ['XFA', 'xfa-forms'], ['AcroForm', 'interactive-form'], ['3DD', 'rich-media']
]);
// Annotation subtypes that are interactive or carry payloads. (Plain links are not kept either: see below.)
const DANGEROUS_ANNOTATIONS = new Set(['Widget', 'FileAttachment', 'Screen', 'Sound', 'Movie', 'RichMedia', '3D']);

const nameOf = (value) => (value instanceof PDFName ? value.asString().slice(1) : null);

// Loads the PDF structure (including objects stored inside compressed object streams) and lists every
// dangerous feature present, e.g. ['javascript', 'embedded-files']. Throws PdfRejected if it cannot be parsed.
export const findActiveContent = async (buffer) => {
  let doc;
  try {
    doc = await PDFDocument.load(buffer, { ignoreEncryption: false, updateMetadata: false, throwOnInvalidObject: false, capNumbers: true });
  } catch (error) {
    if (/encrypted/i.test(String(error?.message))) throw new PdfRejected('Password-protected PDFs are not supported. Remove the password and upload it again.');
    throw new PdfRejected('That file could not be read as a PDF.');
  }
  const found = new Set();
  const stack = [];
  for (const [, object] of doc.context.enumerateIndirectObjects()) stack.push([object, 0]);
  let visited = 0;
  while (stack.length) {
    const [object, depth] = stack.pop();
    if (depth > 60 || (visited += 1) > 5_000_000) throw new PdfRejected('That PDF is too complex to check safely.');
    if (object instanceof PDFStream) {
      stack.push([object.dict, depth + 1]);
    } else if (object instanceof PDFDict) {
      for (const [keyName, value] of object.entries()) {
        const key = keyName.asString().slice(1);
        if (DANGEROUS_KEYS.has(key)) found.add(DANGEROUS_KEYS.get(key));
        const valueName = nameOf(value);
        if (key === 'S' && valueName && DANGEROUS_ACTIONS.has(valueName)) found.add(valueName === 'JavaScript' ? 'javascript' : valueName === 'Launch' ? 'launch-action' : `action-${valueName}`);
        if (key === 'Type' && valueName === 'EmbeddedFile') found.add('embedded-files');
        if (key === 'Subtype' && valueName && DANGEROUS_ANNOTATIONS.has(valueName)) found.add(valueName === 'Widget' ? 'interactive-form' : valueName === 'FileAttachment' ? 'embedded-files' : `annotation-${valueName}`);
        if (value instanceof PDFDict || value instanceof PDFArray) stack.push([value, depth + 1]);
      }
    } else if (object instanceof PDFArray) {
      for (const item of object.asArray()) if (item instanceof PDFDict || item instanceof PDFArray) stack.push([item, depth + 1]);
    }
  }
  return [...found].sort();
};

// ---- engine 1: Ghostscript ---------------------------------------------------------------------------------------------

const runProcess = (command, args, { cwd, timeoutMs, env }) =>
  new Promise((resolve, reject) => {
    let stderr = '';
    let timedOut = false;
    const child = spawn(command, args, { cwd, env, stdio: ['ignore', 'ignore', 'pipe'], windowsHide: true });
    const timer = setTimeout(() => { timedOut = true; child.kill('SIGKILL'); }, timeoutMs);
    child.stderr.on('data', (chunk) => { if (stderr.length < 8000) stderr += chunk.toString('utf8'); });
    child.on('error', (error) => { clearTimeout(timer); reject(error); });
    child.on('close', (code) => { clearTimeout(timer); resolve({ code, stderr, timedOut }); });
  });

const gsCommand = () => process.env.GS_PATH || (process.platform === 'win32' ? 'gswin64c' : 'gs');
let gsAvailable; // cached: undefined | Promise<boolean>
export const ghostscriptAvailable = () => (gsAvailable ||= runProcess(gsCommand(), ['--version'], { cwd: tmpdir(), timeoutMs: 8000, env: { PATH: process.env.PATH || '' } }).then((r) => r.code === 0, () => false));
export const resetSanitizerCache = () => { gsAvailable = undefined; };

// Re-writes the document with Ghostscript's pdfwrite device. Pages are interpreted and written out again, so
// anything that is not page content (scripts, actions, attachments, form logic, document-level extras) is not
// carried over. Form fields are drawn into the page (flattened), so what the reader saw is still there.
const sanitizeWithGhostscript = async (buffer, { dir, timeoutMs }) => {
  const input = join(dir, 'in.pdf');
  const output = join(dir, 'out.pdf');
  await writeFile(input, buffer, { mode: 0o600 });
  const args = [
    '-dSAFER', '-dBATCH', '-dNOPAUSE', '-dQUIET', '-dNOPROMPT', // SAFER: no file access beyond the named input / output
    '-sDEVICE=pdfwrite', '-dCompatibilityLevel=1.7',
    '-dPreserveAnnots=false', '-dPreserveEmbeddedFiles=false', '-dPreserveMarkedContent=false', '-dPDFSTOPONERROR=false',
    '-dAutoRotatePages=/None', '-dPassThroughJPEGImages=true', '-dPassThroughJPXImages=true',
    // images: never downsampled and never re-compressed lossily (JPEGs pass through untouched, the rest stays Flate)
    '-dDownsampleColorImages=false', '-dDownsampleGrayImages=false', '-dDownsampleMonoImages=false',
    '-dAutoFilterColorImages=false', '-dColorImageFilter=/FlateEncode', '-dAutoFilterGrayImages=false', '-dGrayImageFilter=/FlateEncode',
    '-dEmbedAllFonts=true', '-dSubsetFonts=true', '-dDetectDuplicateImages=true',
    '-sColorConversionStrategy=LeaveColorUnchanged',
    `-sOutputFile=${output}`, input
  ];
  // Minimal environment: nothing from the server's own environment (database URLs, API keys...) reaches the process.
  const env = { PATH: process.env.PATH || '', HOME: dir, TMPDIR: dir, LANG: 'C' };
  let result;
  try {
    result = await runProcess(gsCommand(), args, { cwd: dir, timeoutMs, env });
  } catch (error) {
    const unavailable = new Error('Ghostscript is not available.');
    unavailable.code = 'ENGINE_UNAVAILABLE';
    unavailable.cause = error;
    throw unavailable;
  }
  if (result.timedOut) throw new PdfRejected('That PDF took too long to process. Try a smaller or simpler file.', 422);
  if (/password/i.test(result.stderr)) throw new PdfRejected('Password-protected PDFs are not supported. Remove the password and upload it again.');
  let size = 0;
  try { size = (await stat(output)).size; } catch { size = 0; }
  if (result.code !== 0 || size < 64) {
    const failure = new PdfRejected('We could not safely process this PDF. Try opening it and saving or printing it as a new PDF, then upload that file.', 422);
    failure.engineFailure = true;
    failure.detail = result.stderr.slice(0, 500);
    throw failure;
  }
  return readFile(output);
};

// ---- stage 2 / fallback engine: pure-JavaScript page rebuild (no external program needed) --------------------------------------
// It builds a NEW document and copies in only the pages: their content streams, fonts and images. Annotations (links,
// widgets, attachments), page actions and every catalog-level feature (OpenAction, Names/JavaScript, EmbeddedFiles,
// AcroForm, XFA) are never copied.
//   * Always runs AFTER Ghostscript too: Ghostscript 10 still carries a document-level OpenAction script over (it writes it
//     under the key /A, where viewers ignore it, but it is still a script), so no single tool is trusted on its own.
//   * It is the whole sanitizer when Ghostscript is not installed (for example on a plain Node host).
const PAGE_KEYS_TO_DROP = ['Annots', 'AA', 'B', 'Dur', 'Trans', 'PresSteps', 'PieceInfo', 'SeparationInfo', 'AF', 'StructParents'];

const rebuildWithPdfLib = async (buffer) => {
  let source;
  try {
    source = await PDFDocument.load(buffer, { ignoreEncryption: false, updateMetadata: false, throwOnInvalidObject: false, capNumbers: true });
  } catch (error) {
    if (/encrypted/i.test(String(error?.message))) throw new PdfRejected('Password-protected PDFs are not supported. Remove the password and upload it again.');
    throw new PdfRejected('That file could not be read as a PDF.');
  }
  // Fillable fields: draw what the reader sees into the page first (their appearance is kept; the logic is not).
  try { source.getForm().flatten({ updateFieldAppearances: false }); } catch { /* damaged or empty form: its widgets are dropped below anyway */ }
  for (const page of source.getPages()) for (const key of PAGE_KEYS_TO_DROP) page.node.delete(PDFName.of(key));

  const rebuilt = await PDFDocument.create({ updateMetadata: false });
  const copied = await rebuilt.copyPages(source, source.getPageIndices());
  copied.forEach((page) => rebuilt.addPage(page));
  const title = source.getTitle();
  if (title) rebuilt.setTitle(title.slice(0, 300));
  rebuilt.setProducer('BuildWithVishant');
  return Buffer.from(await rebuilt.save({ useObjectStreams: false }));
};

// Ghostscript redraws text with fonts of its own making, and for some files (certain embedded TrueType subsets) the result
// looks identical but its text can no longer be selected, searched or read by the AI assistant. So the cleaned file's text is
// compared with the original's; if readable text was lost, Ghostscript's output is not used and the original is rebuilt instead.
const readableCount = (text) => (text.match(/[\p{L}\p{N}]/gu) || []).length;
const textSurvived = async (before, after) => {
  const expected = readableCount(await sampleText(before));
  if (expected < 40) return true; // a scan or a nearly empty file: nothing to lose
  return readableCount(await sampleText(after)) >= expected * 0.9;
};

// ---- orchestration --------------------------------------------------------------------------------------------------------------

const settings = () => ({
  mode: (process.env.PDF_SANITIZER || 'auto').toLowerCase(), // auto | ghostscript | pdf-lib
  timeoutMs: Number.parseInt(process.env.PDF_SANITIZE_TIMEOUT_MS, 10) || 45_000,
  concurrency: Math.max(1, Number.parseInt(process.env.PDF_SANITIZE_CONCURRENCY, 10) || 2)
});

// At most N PDFs are processed at once, so a burst of uploads cannot exhaust a small server.
let running = 0;
const waiting = [];
const acquire = () => new Promise((resolve) => { const grant = () => { running += 1; resolve(); }; if (running < settings().concurrency) grant(); else waiting.push(grant); });
const release = () => { running -= 1; waiting.shift()?.(); };

const unavailable = (detail) => {
  console.error('PDF sanitizer unavailable:', detail);
  return new PdfRejected('PDF processing is temporarily unavailable. Please try again later.', 503);
};

// Returns { buffer, engine, removed } where `buffer` is a rebuilt PDF that passed the structural re-check.
export const sanitizePdf = async (original, { maxBytes } = {}) => {
  checkPdfBytes(original);
  const { mode, timeoutMs } = settings();
  const removed = await findActiveContent(original).catch((error) => { if (error instanceof PdfRejected && /Password/.test(error.message)) throw error; return null; }); // null: could not be parsed by the checker (Ghostscript may still repair it)

  await acquire();
  const dir = await mkdtemp(join(tmpdir(), 'pdfsan-'));
  try {
    await chmod(dir, 0o700);
    let clean;
    let engine;
    const useGhostscript = mode === 'ghostscript' || (mode === 'auto' && (await ghostscriptAvailable()));
    if (mode === 'ghostscript' && !(await ghostscriptAvailable())) throw unavailable('PDF_SANITIZER=ghostscript but the Ghostscript binary was not found (set GS_PATH).');
    if (useGhostscript) {
      try {
        clean = await sanitizeWithGhostscript(original, { dir, timeoutMs });
        engine = 'ghostscript';
        if (!(await textSurvived(original, clean))) {
          console.warn('Ghostscript output lost readable text; rebuilding the original instead.');
          clean = null;
          engine = undefined;
        }
      } catch (error) {
        if (error.code === 'ENGINE_UNAVAILABLE') {
          if (mode === 'ghostscript') throw unavailable(error.cause?.message || error.message);
        } else if (error.engineFailure && mode === 'auto') {
          console.warn('Ghostscript could not process an upload; trying the built-in rebuilder:', error.detail);
        } else {
          throw error; // timeout, password, ...
        }
      }
    }
    // Stage 2 (or the only stage): rebuild from the pages alone.
    const source = clean || original;
    clean = await rebuildWithPdfLib(source).catch((error) => {
      if (error instanceof PdfRejected) throw error;
      throw new PdfRejected('We could not safely process this PDF. Try opening it and saving or printing it as a new PDF, then upload that file.', 422);
    });
    engine = engine ? `${engine}+rebuild` : 'rebuild';

    // Verify the result. Anything dangerous that survived means the upload is refused, never stored.
    checkPdfBytes(clean);
    const remaining = await findActiveContent(clean);
    if (remaining.length) {
      console.error('PDF sanitizer: features survived cleaning:', remaining.join(', '), `(engine ${engine})`);
      throw new PdfRejected('This PDF contains active content that could not be removed safely, so it cannot be uploaded.', 422);
    }
    if (maxBytes && clean.length > maxBytes) throw new PdfRejected(`After cleaning, the PDF is larger than the ${Math.round(maxBytes / 1024 / 1024)} MB limit. Try a smaller file.`);
    return { buffer: clean, engine, removed: removed || [] };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => null); // temp files never outlive the request
    release();
  }
};

// The one call the upload controllers make: sanitize, read the clean file, and report both.
// `sha256` is the hash of the ORIGINAL upload so "you already uploaded this PDF" still works; `size` is the stored size.
export const preparePdf = async (original, { maxPages, maxTextChars, maxBytes }) => {
  const sanitized = await sanitizePdf(original, { maxBytes });
  const inspected = await inspectPdf(sanitized.buffer, { maxPages, maxTextChars });
  return {
    buffer: sanitized.buffer,
    size: sanitized.buffer.length,
    inspected: { ...inspected, sha256: createHash('sha256').update(original).digest('hex') },
    engine: sanitized.engine,
    removed: sanitized.removed
  };
};
