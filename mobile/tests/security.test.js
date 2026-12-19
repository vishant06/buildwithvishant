import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { beforeEach, test } from 'node:test';

process.env.EXPO_PUBLIC_API_URL = 'https://api.test/api';
const { parseCallbackUrl, REDIRECT_URL, signInWithProvider } = await import('../services/oauth.js');
const { runResend, RESEND_COOLDOWN_SECONDS } = await import('../utils/resend.js');
const auth = await import('../services/auth.js');
const { tokenStore } = await import('../services/api.js');

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

// ---- the OAuth deep link carries the JWT: it must never reach a log ----------------------------------------

test('auth code paths contain no console output at all', () => {
  // These files see tokens, passwords or the OAuth redirect URL. Any console.* call here is a leak waiting to happen.
  for (const file of ['components/playground/Ide.jsx', 'components/playground/CodeEditor.jsx', 'components/playground/ShareSheet.jsx', 'lib/playgroundCore.js', 'app/_layout.jsx', 'services/oauth.js', 'services/api.js', 'services/auth.js', 'context/AuthContext.jsx', 'app/auth/callback.jsx', 'app/login.jsx', 'app/signup.jsx']) {
    const hits = read(file).split('\n').filter((line) => /\bconsole\s*\.\s*\w+/.test(line));
    assert.deepEqual(hits, [], `${file} must not log: ${hits.join(' | ')}`);
  }
});

test('nothing in the app or services logs a token, password or callback URL', () => {
  for (const file of ['app/(tabs)/ai.jsx', 'app/(tabs)/profile.jsx', 'services/documents.js', 'services/playground.js', 'components/ResendVerification.jsx']) {
    for (const line of read(file).split('\n').filter((l) => /console\.(log|info|debug|warn|error)/.test(l))) {
      assert.doesNotMatch(line, /token|password|authorization|url/i, `${file}: ${line.trim()}`);
    }
  }
});

test('signing in with a provider logs nothing', async () => {
  const seen = [];
  const original = { ...console };
  for (const level of ['log', 'info', 'debug', 'warn', 'error']) console[level] = (...args) => seen.push(args.join(' '));
  try { await signInWithProvider('google'); } finally { Object.assign(console, original); }
  assert.deepEqual(seen, []);
});

test('the OAuth callback is parsed from the URL fragment and rejects incomplete or failed responses', () => {
  const user = encodeURIComponent(JSON.stringify({ id: 'u1', name: 'A' }));
  assert.deepEqual(parseCallbackUrl(`${REDIRECT_URL}#token=abc.def.ghi&user=${user}`), { token: 'abc.def.ghi', user: { id: 'u1', name: 'A' } });
  // a token in the query string is NOT accepted (it would also be written to more places)
  assert.throws(() => parseCallbackUrl(`${REDIRECT_URL}?token=abc&user=${user}`), /incomplete/);
  assert.throws(() => parseCallbackUrl(`${REDIRECT_URL}#error=access_denied`), /access_denied/);
  assert.throws(() => parseCallbackUrl(`${REDIRECT_URL}#token=abc&user=not-json`), /Invalid sign-in response/);
});

// ---- resend verification email -------------------------------------------------------------------------------

let calls;
beforeEach(async () => {
  calls = [];
  await tokenStore.set('tok');
  globalThis.fetch = async (url, init = {}) => {
    calls.push({ url, method: init.method || 'GET', headers: init.headers });
    return { ok: true, status: 200, json: async () => ({ message: 'Verification email sent.' }) };
  };
});

test('resend uses the existing protected endpoint and sends the token', async () => {
  await auth.resendVerification();
  assert.equal(calls[0].method, 'POST');
  assert.equal(calls[0].url, 'https://api.test/api/auth/resend-verification');
  assert.equal(calls[0].headers.Authorization, 'Bearer tok');
});

test('resend outcomes: success, already verified, rate limited, offline', async () => {
  assert.deepEqual(await runResend(async () => ({ message: 'Sent!' })), { status: 'success', message: 'Sent!' });
  assert.equal((await runResend(async () => ({}))).status, 'success');
  assert.equal((await runResend(async () => { throw Object.assign(new Error('This email address is already verified.'), { status: 400 }); })).status, 'verified');
  const limited = await runResend(async () => { throw Object.assign(new Error('Please wait a couple of minutes before requesting another verification email.'), { status: 429 }); });
  assert.equal(limited.status, 'error');
  assert.match(limited.message, /wait a couple of minutes/);
  assert.equal((await runResend(async () => { throw new Error('Unable to reach the server. Check your connection and try again.'); })).status, 'error');
  assert.ok(RESEND_COOLDOWN_SECONDS > 0);
});

test('a 401 on resend clears the stored token (expired session)', async () => {
  globalThis.fetch = async () => ({ ok: false, status: 401, json: async () => ({ message: 'Invalid or expired token' }) });
  const outcome = await runResend(auth.resendVerification);
  assert.equal(outcome.status, 'error');
  assert.equal(await tokenStore.get(), null);
});
