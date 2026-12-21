import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildUploadFields, fieldErrorsFromServer, formatBytes, submissionKey, successMessage, validatePdf, validateUploadForm } from '../utils/uploadNotes.js';

const MB = 1024 * 1024;
const pdf = { uri: 'file:///cache/a.pdf', name: 'a.pdf', mimeType: 'application/pdf', size: 2 * MB };
const good = { title: 'DBMS Unit 3', subject: 'Databases', description: 'Normalization notes, 1NF to BCNF.', semester: '5th', category: 'Databases', rightsConfirmed: true };
const categories = ['Databases', 'Web Development'];

test('validatePdf accepts PDFs and rejects other types, empty files and oversized files', () => {
  assert.equal(validatePdf(pdf, 15), '');
  assert.equal(validatePdf({ name: 'scan.PDF', size: 10 }, 15), '', 'extension alone is enough when the provider reports no type');
  assert.equal(validatePdf({ name: 'x.pdf', mimeType: 'application/octet-stream', size: 10 }, 15), '');
  assert.match(validatePdf({ name: 'photo.png', mimeType: 'image/png', size: 10 }, 15), /Only PDF/);
  assert.match(validatePdf({ name: 'renamed.pdf', mimeType: 'image/png', size: 10 }, 15), /Only PDF/, 'a wrong MIME type wins over the extension');
  assert.match(validatePdf({ ...pdf, size: 0 }, 15), /empty/);
  assert.match(validatePdf({ ...pdf, size: 16 * MB }, 15), /limit is 15 MB/);
  assert.equal(validatePdf({ ...pdf, size: undefined }, 15), '', 'unknown size is left to the server limit');
  assert.match(validatePdf(null), /Choose a PDF/);
});

test('validateUploadForm mirrors the server rules', () => {
  assert.deepEqual(validateUploadForm(good, pdf, { categories }), {});
  const empty = validateUploadForm({ title: '', subject: '', description: '', semester: '', category: '', rightsConfirmed: false }, null, { categories });
  for (const key of ['title', 'subject', 'description', 'category', 'pdf', 'rightsConfirmed']) assert.ok(empty[key], `${key} is required`);
  assert.equal(empty.semester, undefined, 'semester is optional');
  assert.match(validateUploadForm({ ...good, title: 'ab' }, pdf, { categories }).title, /at least 3/);
  assert.match(validateUploadForm({ ...good, description: 'too short' }, pdf, { categories }).description, /at least 10/);
  assert.match(validateUploadForm({ ...good, semester: 'x'.repeat(31) }, pdf, { categories }).semester, /at most 30/);
  assert.match(validateUploadForm({ ...good, category: 'Cooking' }, pdf, { categories }).category, /listed categories/);
  assert.equal(validateUploadForm({ ...good, category: 'databases' }, pdf, { categories }).category, undefined, 'category match ignores case like the server');
  assert.ok(validateUploadForm({ ...good, title: '   ' }, pdf, { categories }).title, 'whitespace-only is empty');
});

test('buildUploadFields sends exactly what POST /api/documents reads', () => {
  assert.deepEqual(buildUploadFields({ ...good, title: '  DBMS Unit 3 ' }), { title: 'DBMS Unit 3', subject: 'Databases', description: 'Normalization notes, 1NF to BCNF.', category: 'Databases', semester: '5th', rightsConfirmed: true });
  assert.equal('semester' in buildUploadFields({ ...good, semester: '  ' }), false, 'an empty optional field is not sent');
  const fields = buildUploadFields(good);
  assert.equal('status' in fields || 'owner' in fields || 'visibility' in fields, false, 'moderation fields are never sent');
});

test('submissionKey identifies the same submission, ignoring case and spacing', () => {
  assert.equal(submissionKey(good, pdf), submissionKey({ ...good, title: ' dbms unit 3 ' }, pdf));
  assert.notEqual(submissionKey(good, pdf), submissionKey(good, { ...pdf, uri: 'file:///cache/b.pdf' }));
});

test('server errors map to form fields and messages are readable', () => {
  assert.deepEqual(fieldErrorsFromServer({ data: { errors: { title: 'Title is required.', unknown: 'x', pdf: 'Bad file' } } }), { title: 'Title is required.', pdf: 'Bad file' });
  assert.deepEqual(fieldErrorsFromServer(new Error('boom')), {});
  assert.equal(formatBytes(1536), '2 KB');
  assert.equal(formatBytes(5.5 * MB), '5.5 MB');
  assert.match(successMessage({ status: 'pending' }), /sent for review/);
  assert.match(successMessage({ status: 'approved' }), /published/);
});
