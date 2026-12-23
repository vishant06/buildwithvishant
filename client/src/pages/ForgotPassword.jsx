
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import request from '../services/api.js';

export default function ForgotPassword() {
  const [step, setStep] = useState('email');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [token, setToken] = useState('');
  const [sent, setSent] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const remaining = Math.max(0, Math.ceil((sent + 120000 - now) / 1000));
  const post = (path, body) => request(path, { method: 'POST', body: JSON.stringify(body) });
  const send = async () => {
    await post('/auth/forgot-password', { email }); setSent(Date.now()); setCode(''); setStep('code');
  };
  const run = async action => {
    setBusy(true); setError('');
    try { await action(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const submit = e => {
    e.preventDefault();
    run(async () => {
      if (step === 'email') return send();
      if (step === 'code') {
        const data = await post('/auth/forgot-password/verify', { email, code });
        setToken(data.resetToken); setStep('password'); return;
      }
      if (password !== confirm) throw new Error('Passwords do not match.');
      await post('/auth/forgot-password/reset', { email, resetToken: token, password });
      setToken(''); setStep('done');
    });
  };
  return <section className="auth-page"><div className="panel auth-card">
    <h1>Reset password</h1>
    {step === 'done' ? <p>Password updated successfully.</p> : <form className="form" onSubmit={submit}>
      {step === 'email' && <label>Email<input type="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>}
      {step === 'code' && <><p>If an account exists, a code was sent to {email}. It expires after 10 minutes.</p>
        <label>Code<input required inputMode="numeric" autoComplete="one-time-code" pattern="[0-9]{6}" maxLength={6} value={code} onChange={e => setCode(e.target.value.replace(/\D/g, ''))} /></label></>}
      {step === 'password' && <><label>New password<input required minLength={8} type="password" value={password} onChange={e => setPassword(e.target.value)} /></label>
        <label>Confirm password<input required type="password" value={confirm} onChange={e => setConfirm(e.target.value)} /></label></>}
      <button className="btn primary" disabled={busy}>{busy ? 'Please wait…' : step === 'email' ? 'Send code' : step === 'code' ? 'Verify code' : 'Update password'}</button>
      {step === 'code' && <button type="button" className="btn ghost" disabled={busy || remaining > 0} onClick={() => run(send)}>Resend {remaining ? `(${remaining}s)` : 'code'}</button>}
      {error && <p className="notice error">{error}</p>}
    </form>}
    <Link to="/login">Back to login</Link>
  </div></section>;
}
