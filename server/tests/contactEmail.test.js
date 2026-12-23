// Contact form and verification-link delivery through the REAL email service.
// Only the database model and the network (fetch) are replaced.
import assert from 'node:assert/strict';
import { beforeEach, mock, test } from 'node:test';

let saved, requests, respond;

mock.module(new URL('../src/models/Message.js', import.meta.url).href, {
  defaultExport: {
    create: async (data) => {
      saved.push(data);
      return data;
    }
  }
});

globalThis.fetch = async (url, options) => {
  requests.push({ url, options, body: JSON.parse(options.body) });
  return respond();
};

const { createMessage } = await import('../src/controllers/contactController.js');
const { sendVerificationEmail } = await import('../src/services/emailService.js');

const reply = (status, body) => () => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  saved = [];
  requests = [];
  respond = reply(200, { id: 'email-id' });
  process.env.RESEND_API_KEY = 'test-key';
  process.env.EMAIL_FROM = 'Test <noreply@example.test>';
  delete process.env.CONTACT_RECEIVER_EMAIL;
});

const form = { name: 'Visitor', email: 'visitor@example.com', subject: 'Hello', message: 'Hi there' };

const submit = async (body) => {
  const out = { status: 200 };
  const res = {
    status(code) { out.status = code; return this; },
    json(value) { out.body = value; return this; }
  };
  await createMessage({ body }, res);
  return out;
};

test('contact form is delivered through Resend with the visitor as reply-to', async () => {
  const out = await submit(form);

  assert.equal(out.status, 201);
  assert.deepEqual(out.body, { message: 'Message sent successfully', emailDelivered: true });
  assert.equal(requests[0].url, 'https://api.resend.com/emails');
  assert.equal(requests[0].options.headers.Authorization, 'Bearer test-key');
  assert.equal(requests[0].body.from, 'Test <noreply@example.test>');
  assert.deepEqual(requests[0].body.to, ['kumarvishant602@gmail.com']);
  assert.equal(requests[0].body.reply_to, 'visitor@example.com');
  assert.equal(requests[0].body.subject, 'Portfolio inquiry: Hello');
  assert.match(requests[0].body.text, /Hi there/);
});

test('CONTACT_RECEIVER_EMAIL overrides the default receiver', async () => {
  process.env.CONTACT_RECEIVER_EMAIL = 'owner@example.test';
  await submit(form);
  assert.deepEqual(requests[0].body.to, ['owner@example.test']);
});

test('missing fields are rejected before saving or sending', async () => {
  const out = await submit({ ...form, message: '' });

  assert.equal(out.status, 400);
  assert.equal(saved.length, 0);
  assert.equal(requests.length, 0);
});

for (const name of ['RESEND_API_KEY', 'EMAIL_FROM']) {
  test(`without ${name} the message is saved and nothing is sent`, async () => {
    delete process.env[name];
    const out = await submit(form);

    assert.equal(out.status, 201);
    assert.equal(out.body.emailDelivered, false);
    assert.equal(saved.length, 1);
    assert.equal(requests.length, 0);
  });
}

test('a Resend API error or network failure still keeps the message', async () => {
  for (const failure of [
    reply(403, { message: 'Domain not verified' }),
    () => { throw new Error('network down'); }
  ]) {
    respond = failure;
    const out = await submit(form);

    assert.equal(out.status, 201);
    assert.equal(out.body.emailDelivered, false);
    assert.match(out.body.message, /received and saved/);
  }
  assert.equal(saved.length, 2);
});

test('the verification link is sent through Resend, and failures reach the caller', async () => {
  const user = { name: 'Test', email: 'test@example.com' };

  assert.equal(await sendVerificationEmail(user, 'raw-token'), true);
  assert.match(requests[0].body.text, /\/verify-email\/raw-token/);
  assert.equal('reply_to' in requests[0].body, false);

  respond = reply(500, {});
  await assert.rejects(sendVerificationEmail(user, 'raw-token'), /Email delivery failed \(500\)/);
});
