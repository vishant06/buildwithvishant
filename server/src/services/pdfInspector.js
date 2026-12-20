import { createHash } from 'node:crypto';

// Decides whether an uploaded buffer really is an acceptable PDF, and pulls out what the
// rest of the system needs (page count, per-page text for the AI assistant, a hash).
//
// Nothing the client says is trusted: not the file name, not the MIME type, not the size
// header. The bytes themselves are checked.
export class PdfRejected extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
    this.name = 'PdfRejected';
  }
}

// Scripts, launch actions, attachments and form logic are NOT detected here any more. A search through the raw bytes
// both rejected harmless files (binary image data can contain "/JS" by chance) and missed real ones (objects inside
// compressed object streams are invisible to it). Instead every upload is rebuilt and then verified by parsing the
// result: see services/pdfSanitizer.js. This function only checks that the bytes look like a complete PDF.

let pdfjsPromise;
const loadPdfjs = () => (pdfjsPromise ||= import('pdfjs-dist/legacy/build/pdf.mjs'));

const withTimeout = (promise, ms, message) => {
  let timer;
  return Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new PdfRejected(message)), ms); })]).finally(() => clearTimeout(timer));
};

export const checkPdfBytes = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 16) throw new PdfRejected('That file is empty or too small to be a PDF.');
  // Must START with the PDF header (no leading junk), which also stops "polyglot" files.
  if (buffer.subarray(0, 5).toString('latin1') !== '%PDF-') throw new PdfRejected('That file is not a valid PDF.');
  if (!buffer.subarray(Math.max(0, buffer.length - 2048)).toString('latin1').includes('%%EOF')) throw new PdfRejected('That PDF looks truncated or damaged.');
};

export const inspectPdf = async (buffer, { maxPages, maxTextChars, timeoutMs = 25_000 }) => {
  checkPdfBytes(buffer);
  const pdfjs = await loadPdfjs();
  let doc;
  try {
    const task = pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, useSystemFonts: false, verbosity: 0, stopAtErrors: true });
    doc = await withTimeout(task.promise, timeoutMs, 'That PDF took too long to read.');
  } catch (error) {
    if (error instanceof PdfRejected) throw error;
    if (error?.name === 'PasswordException') throw new PdfRejected('Password-protected PDFs are not supported. Remove the password and upload it again.');
    throw new PdfRejected('That file could not be read as a PDF.');
  }

  try {
    const pages = doc.numPages;
    if (!pages || pages < 1) throw new PdfRejected('That PDF has no pages.');
    if (pages > maxPages) throw new PdfRejected(`That PDF has ${pages} pages. The limit is ${maxPages}.`);

    const pageText = [];
    let total = 0;
    await withTimeout((async () => {
      for (let n = 1; n <= pages && total < maxTextChars; n += 1) {
        const page = await doc.getPage(n);
        const content = await page.getTextContent();
        const text = content.items.map((item) => item.str || '').join(' ').replace(/\s+/g, ' ').trim().slice(0, 8000);
        page.cleanup();
        if (text) {
          pageText.push({ n, text });
          total += text.length;
        }
      }
    })(), timeoutMs, 'That PDF took too long to read.');

    return {
      pages,
      sha256: createHash('sha256').update(buffer).digest('hex'),
      pageText,
      totalChars: total,
      hasText: total > 40
    };
  } catch (error) {
    if (error instanceof PdfRejected) throw error;
    throw new PdfRejected('That file could not be read as a PDF.');
  } finally {
    await doc.destroy().catch(() => null);
  }
};

// Plain text of the first pages, used to check that cleaning a PDF did not make its text unreadable.
// Never throws: an unreadable file simply has no sample.
export const sampleText = async (buffer, { maxPages = 30, timeoutMs = 20_000 } = {}) => {
  let doc;
  try {
    const pdfjs = await loadPdfjs();
    doc = await withTimeout(pdfjs.getDocument({ data: new Uint8Array(buffer), isEvalSupported: false, useSystemFonts: false, verbosity: 0 }).promise, timeoutMs, 'timeout');
    let text = '';
    for (let n = 1; n <= Math.min(doc.numPages, maxPages); n += 1) {
      const page = await doc.getPage(n);
      text += ` ${(await page.getTextContent()).items.map((item) => item.str || '').join(' ')}`;
      page.cleanup();
    }
    return text;
  } catch {
    return '';
  } finally {
    await doc?.destroy().catch(() => null);
  }
};

// Thumbnails are optional and come from the uploader's browser, so they are checked too:
// real image bytes (PNG / JPEG / WebP), small, nothing else.
export const detectImageType = (buffer) => {
  if (!Buffer.isBuffer(buffer) || buffer.length < 12) return null;
  if (buffer[0] === 0x89 && buffer.subarray(1, 4).toString('latin1') === 'PNG') return 'image/png';
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.subarray(0, 4).toString('latin1') === 'RIFF' && buffer.subarray(8, 12).toString('latin1') === 'WEBP') return 'image/webp';
  return null;
};
