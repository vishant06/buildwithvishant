import { useEffect, useState } from 'react';
import request from '../../services/api.js';

const today = () => new Date().toISOString().slice(0, 10);
const empty = () => ({ version: '', releaseTitle: '', description: '', releaseType: 'stable', releaseDate: today(), setLatest: true });

export default function AndroidReleases() {
  const [list, setList] = useState([]);
  const [form, setForm] = useState(empty);
  const [file, setFile] = useState(null);
  const [editing, setEditing] = useState(null);
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState('');

  const load = () => request('/app-versions/admin/all').then(setList).catch((e) => setStatus(e.message));
  useEffect(() => { load(); }, []);

  const change = ({ target }) => setForm((f) => ({ ...f, [target.name]: target.type === 'checkbox' ? target.checked : target.value }));
  const reset = () => { setForm(empty()); setFile(null); setEditing(null); };

  const run = async (action, success) => {
    setBusy(true);
    setStatus('Working… keep this page open. Large APKs can take several minutes.');
    try {
      const result = await action();
      setStatus(result?.warning || success);
      return true;
    } catch (e) {
      setStatus(e.message);
      return false;
    } finally {
      setBusy(false);
      load();
    }
  };

  const submit = async (event) => {
    event.preventDefault();
    const form_ = event.target;
    if (!editing && !file && !confirm(`No APK chosen. Import the existing GitHub release v${form.version}?`)) return;
    const ok = await run(() => {
      if (editing) return request(`/app-versions/${editing}`, { method: 'PATCH', body: JSON.stringify(form) });
      const body = new FormData();
      Object.entries(form).forEach(([k, v]) => body.append(k, v));
      if (file) body.append('apk', file);
      return request('/app-versions', { method: 'POST', body });
    }, editing ? 'Release updated.' : 'Release published.');
    if (ok) { reset(); form_.reset(); }
  };

  const edit = (v) => {
    setEditing(v._id);
    setForm({ version: v.version, releaseTitle: v.releaseTitle, description: v.description, releaseType: v.releaseType, releaseDate: v.releaseDate.slice(0, 10) });
  };
  const remove = (v) => {
    const typed = prompt(`${v.managed ? 'This permanently deletes the GitHub release and APK.' : 'This removes it from the website only; the GitHub release stays.'}\nType ${v.version} to confirm.`);
    if (typed === null) return;
    run(() => request(`/app-versions/${v._id}?confirm=${encodeURIComponent(typed.trim())}`, { method: 'DELETE' }), 'Release deleted.');
  };

  return (
    <section className="panel">
      <h2>Manage Android App</h2>
      {status && <p className="notice" role="status">{status}</p>}
      <form className="form" onSubmit={submit}>
        {!editing && <label>APK file<input type="file" accept=".apk" onChange={(e) => setFile(e.target.files[0] || null)} /></label>}
        <input name="version" aria-label="Version" placeholder="Version (e.g. 1.1.0)" value={form.version} onChange={change} pattern="\d+\.\d+\.\d+(-[0-9A-Za-z.]+)?" disabled={Boolean(editing)} required />
        <input name="releaseTitle" aria-label="Release title" placeholder="Release title" value={form.releaseTitle} onChange={change} maxLength={120} required />
        <textarea name="description" aria-label="What's new" placeholder="What's New" rows={5} value={form.description} onChange={change} maxLength={5000} />
        <select name="releaseType" aria-label="Release type" value={form.releaseType} onChange={change}>
          <option value="stable">Stable</option>
          <option value="beta">Beta</option>
        </select>
        <label>Release date<input type="date" name="releaseDate" value={form.releaseDate} onChange={change} required /></label>
        {!editing && <label className="checkbox"><input type="checkbox" name="setLatest" checked={form.setLatest} onChange={change} /> Mark as Latest</label>}
        <div className="actions">
          <button className="btn primary" disabled={busy}>{busy ? 'Please wait…' : editing ? 'Save changes' : 'Publish release'}</button>
          {editing && <button type="button" className="btn ghost" onClick={reset}>Cancel</button>}
        </div>
      </form>
      <div className="admin-list">
        {!list.length && <p>No releases yet.</p>}
        {list.map((v) => (
          <article key={v._id}>
            <p><strong>v{v.version}</strong> — {v.releaseTitle} ({v.releaseType}{v.isLatest ? ', Latest' : ''}{v.isActive ? '' : ', inactive'})</p>
            <div className="actions" style={{ flexWrap: 'wrap' }}>
              <button type="button" className="btn ghost" disabled={busy} onClick={() => edit(v)}>Edit</button>
              <button type="button" className="btn ghost" disabled={busy || v.isLatest || !v.isActive} onClick={() => run(() => request(`/app-versions/${v._id}/latest`, { method: 'PATCH' }), 'Latest updated.')}>Make latest</button>
              <button type="button" className="btn ghost" disabled={busy} onClick={() => run(() => request(`/app-versions/${v._id}`, { method: 'PATCH', body: JSON.stringify({ isActive: !v.isActive }) }), 'Status updated.')}>{v.isActive ? 'Deactivate' : 'Activate'}</button>
              <a className="btn ghost" href={v.downloadUrl}>Download</a>
              <button type="button" className="btn ghost" disabled={busy} onClick={() => remove(v)}>Delete</button>
            </div>
          </article>
        ))}
      </div>
    </section>
  );
}
