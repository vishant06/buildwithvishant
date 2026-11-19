// The page shown inside the in-app PDF reader (a WebView). PDF.js reads the file in byte ranges using the
// sign-in header supplied by the app, draws only the pages near the screen and gives every page a text layer,
// so text can be selected ("explain this passage"). No script inside a PDF is ever run.
//
// Messages to the app (JSON via ReactNativeWebView.postMessage):
//   { type: 'ready', pages }   { type: 'page', page }   { type: 'selection', text, page }
//   { type: 'error', message, status }   { type: 'progress', percent }
// Commands from the app (call through injectJavaScript):
//   bwvViewer.load({ url, headers, dark })   bwvViewer.goTo(n)   bwvViewer.zoomBy(factor)   bwvViewer.fit()
export const PDFJS_VERSION = '5.4.296';
export const PDFJS_CDN = `https://cdn.jsdelivr.net/npm/pdfjs-dist@${PDFJS_VERSION}/build`;

export const buildViewerHtml = ({ cdn = PDFJS_CDN } = {}) => String.raw`<!doctype html>
<html><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=5, user-scalable=yes">
<style>
  :root { --bg: #e8ecf3; --fg: #0f172a; --muted: #64748b; }
  body.dark { --bg: #0b1220; --fg: #e5edf9; --muted: #8da2c0; }
  html, body { margin: 0; padding: 0; background: var(--bg); color: var(--fg); font-family: -apple-system, Roboto, sans-serif; -webkit-text-size-adjust: none; }
  #pages { display: flex; flex-direction: column; align-items: center; gap: 10px; padding: 10px 0 40px; }
  .page { position: relative; background: #fff; box-shadow: 0 2px 10px rgba(2, 6, 23, 0.3); flex: none; }
  .page canvas { display: block; }
  .text { position: absolute; inset: 0; overflow: hidden; line-height: 1; text-align: initial; transform-origin: 0 0; }
  .text span, .text br { color: transparent; position: absolute; white-space: pre; cursor: text; transform-origin: 0 0; }
  .text ::selection { background: rgba(56, 189, 248, 0.4); }
  #status { position: fixed; inset: 0; display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 10px; padding: 24px; text-align: center; color: var(--muted); font-size: 15px; }
  #status.hidden { display: none; }
  #status.error { color: #f87171; }
</style></head>
<body>
<div id="pages"></div>
<div id="status">Opening document…</div>
<script>
  // newer PDF.js uses Map "upsert" helpers that older WebViews do not have yet
  for (const C of [Map, WeakMap]) {
    if (!C.prototype.getOrInsertComputed) C.prototype.getOrInsertComputed = function (k, f) { if (this.has(k)) return this.get(k); const v = f(k); this.set(k, v); return v; };
    if (!C.prototype.getOrInsert) C.prototype.getOrInsert = function (k, v) { if (this.has(k)) return this.get(k); this.set(k, v); return v; };
  }
</script>
<script type="module">
  import * as pdfjs from '${cdn}/pdf.min.mjs';
  pdfjs.GlobalWorkerOptions.workerSrc = '${cdn}/pdf.worker.min.mjs';

  const post = (message) => { try { window.ReactNativeWebView && window.ReactNativeWebView.postMessage(JSON.stringify(message)); } catch (e) {} };
  const pagesEl = document.getElementById('pages');
  const statusEl = document.getElementById('status');
  let pdf = null, task = null, zoom = 1, base = { w: 612, h: 792 }, sizes = {}, slots = [], observer = null, current = 1;
  const rendering = new Map();

  const showStatus = (text, error) => { statusEl.textContent = text; statusEl.className = error ? 'error' : ''; };
  const hideStatus = () => { statusEl.className = 'hidden'; };
  const fitWidth = () => Math.max(120, document.documentElement.clientWidth - 16);
  const geometry = (n) => { const s = sizes[n] || base; const scale = (fitWidth() / s.w) * zoom; return { scale, width: Math.floor(s.w * scale), height: Math.floor(s.h * scale) }; };

  function layout() {
    slots.forEach((slot, i) => {
      const g = geometry(i + 1);
      slot.style.width = g.width + 'px';
      slot.style.height = g.height + 'px';
      if (slot.dataset.rendered) { slot.dataset.rendered = ''; rendering.get(i + 1)?.cancel?.(); unrender(slot); }
    });
    slots.forEach((slot) => { if (slot.dataset.near === '1') render(slot); });
  }

  function unrender(slot) {
    const canvas = slot.querySelector('canvas');
    if (canvas) { canvas.width = 0; canvas.height = 0; }
    slot.querySelector('.text').replaceChildren();
    slot.dataset.rendered = '';
  }

  async function render(slot) {
    const n = Number(slot.dataset.page);
    if (!pdf || slot.dataset.rendered === '1' || rendering.has(n)) return;
    rendering.set(n, { cancel() {} });
    try {
      const page = await pdf.getPage(n);
      const viewport0 = page.getViewport({ scale: 1 });
      if (!sizes[n] || sizes[n].w !== viewport0.width) { sizes[n] = { w: viewport0.width, h: viewport0.height }; const g0 = geometry(n); slot.style.width = g0.width + 'px'; slot.style.height = g0.height + 'px'; }
      const g = geometry(n);
      const viewport = page.getViewport({ scale: g.scale });
      const ratio = Math.min(window.devicePixelRatio || 1, 2);
      const canvas = slot.querySelector('canvas');
      canvas.width = Math.floor(viewport.width * ratio); canvas.height = Math.floor(viewport.height * ratio);
      canvas.style.width = Math.floor(viewport.width) + 'px'; canvas.style.height = Math.floor(viewport.height) + 'px';
      const job = page.render({ canvas, viewport, transform: ratio !== 1 ? [ratio, 0, 0, ratio, 0, 0] : undefined });
      rendering.set(n, job);
      await job.promise;
      const text = slot.querySelector('.text');
      text.replaceChildren();
      await new pdfjs.TextLayer({ textContentSource: page.streamTextContent(), container: text, viewport }).render();
      slot.dataset.rendered = '1';
    } catch (e) {
      if (!e || e.name !== 'RenderingCancelledException') console.warn('page render failed', e && e.message);
    } finally { rendering.delete(n); }
  }

  function updateCurrent() {
    const middle = window.scrollY + window.innerHeight / 3;
    let next = 1;
    for (const slot of slots) { if (slot.offsetTop <= middle) next = Number(slot.dataset.page); else break; }
    if (next !== current) { current = next; post({ type: 'page', page: next }); }
  }
  let frame = 0;
  window.addEventListener('scroll', () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; updateCurrent(); }); }, { passive: true });
  window.addEventListener('resize', () => layout());

  let selTimer;
  document.addEventListener('selectionchange', () => {
    clearTimeout(selTimer);
    selTimer = setTimeout(() => {
      const sel = window.getSelection();
      const text = sel && sel.toString().trim();
      const host = sel && sel.anchorNode && (sel.anchorNode.parentElement || sel.anchorNode).closest && (sel.anchorNode.parentElement || sel.anchorNode).closest('.page');
      post({ type: 'selection', text: text && host ? text.slice(0, 1500) : '', page: host ? Number(host.dataset.page) : 0 });
    }, 250);
  });

  async function load({ url, headers, dark }) {
    document.body.classList.toggle('dark', Boolean(dark));
    showStatus('Opening document…');
    try { task && task.destroy(); } catch (e) {}
    pagesEl.replaceChildren(); slots = []; sizes = {}; zoom = 1; current = 1;
    task = pdfjs.getDocument({ url, httpHeaders: headers || {}, withCredentials: false, rangeChunkSize: 256 * 1024, disableAutoFetch: true, isEvalSupported: false, enableXfa: false });
    task.onProgress = (p) => { if (p.total) post({ type: 'progress', percent: Math.round((p.loaded / p.total) * 100) }); };
    try {
      pdf = await task.promise;
      const first = await pdf.getPage(1);
      const v = first.getViewport({ scale: 1 });
      base = { w: v.width, h: v.height };
      for (let n = 1; n <= pdf.numPages; n += 1) {
        const slot = document.createElement('div');
        slot.className = 'page'; slot.dataset.page = String(n);
        slot.innerHTML = '<canvas></canvas><div class="text"></div>';
        pagesEl.appendChild(slot); slots.push(slot);
      }
      observer && observer.disconnect();
      observer = new IntersectionObserver((entries) => entries.forEach((entry) => {
        entry.target.dataset.near = entry.isIntersecting ? '1' : '0';
        if (entry.isIntersecting) render(entry.target); else if (entry.target.dataset.rendered === '1') unrender(entry.target);
      }), { rootMargin: '1500px 0px' });
      slots.forEach((slot) => observer.observe(slot));
      layout();
      hideStatus();
      post({ type: 'ready', pages: pdf.numPages });
    } catch (e) {
      const status = e && (e.status || (e.name === 'MissingPDFException' ? 404 : 0));
      const message = status === 404 ? 'This note is not available.' : status === 401 || status === 403 ? 'You do not have access to this note.' : e && e.name === 'PasswordException' ? 'This PDF is password protected.' : 'The document could not be loaded.';
      showStatus(message, true);
      post({ type: 'error', message, status });
    }
  }

  window.bwvViewer = {
    load,
    goTo(n) { const slot = slots[n - 1]; if (slot) window.scrollTo({ top: slot.offsetTop - 8, behavior: 'smooth' }); },
    zoomBy(factor) { zoom = Math.min(4, Math.max(0.5, zoom * factor)); layout(); },
    fit() { zoom = 1; layout(); },
  };
  post({ type: 'loaded' });
</script>
</body></html>`;
