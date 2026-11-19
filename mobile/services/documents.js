import request, { API_URL, tokenStore } from "./api.js";

// Community PDF library: the same API the website uses (/api/documents). The server applies every access rule
// (pending / private / removed notes are never returned to people who may not see them), so nothing here
// decides who may see what.
const enc = encodeURIComponent;
const json = (method, body) => ({ method, body: JSON.stringify(body || {}) });

export const buildQuery = (params = {}) => {
  const query = Object.entries(params)
    .filter(([, value]) => value !== undefined && value !== null && String(value).trim() !== "")
    .map(([key, value]) => `${enc(key)}=${enc(String(value).trim())}`)
    .join("&");
  return query ? `?${query}` : "";
};

export const fileUrl = (slug) => `${API_URL}/documents/${enc(slug)}/file`;
export const thumbnailUrl = (slug) => `${API_URL}/documents/${enc(slug)}/thumbnail`;

export const uploadConfig = () => request("/documents/config");
export const home = () => request("/documents/home");
export const facets = () => request("/documents/facets");
export const list = (params) => request(`/documents${buildQuery(params)}`);
export const getDocument = (slug) => request(`/documents/${enc(slug)}`);
export const related = (slug) => request(`/documents/${enc(slug)}/related`);
export const codeExample = (slug) => request(`/documents/${enc(slug)}/code-example`);
export const mine = () => request("/documents/mine");
export const bookmarks = () => request("/documents/bookmarks");
export const bookmark = (slug) => request(`/documents/${enc(slug)}/bookmark`, json("POST"));
export const unbookmark = (slug) => request(`/documents/${enc(slug)}/bookmark`, { method: "DELETE" });
export const report = (slug, body) => request(`/documents/${enc(slug)}/report`, json("POST", body));
export const updateDocument = (id, body) => request(`/documents/manage/${id}`, json("PATCH", body));
export const resubmit = (id) => request(`/documents/manage/${id}/resubmit`, json("POST"));
export const removeDocument = (id) => request(`/documents/manage/${id}`, { method: "DELETE" });
export const ask = (slug, body) => request(`/documents/${enc(slug)}/ai`, json("POST", body));

// What the PDF viewer needs to load a note: the URL plus the sign-in header (private notes need it).
export const viewerSource = async (slug) => {
  const token = await tokenStore.get();
  return { url: fileUrl(slug), headers: token ? { Authorization: `Bearer ${token}` } : {} };
};

// multipart upload with progress (fetch cannot report upload progress). `file` / `thumbnail` are
// { uri, name, type } objects as returned by the document / image pickers.
export const sendForm = async (path, { fields = {}, file, thumbnail, method = "POST", onProgress }) => {
  const token = await tokenStore.get();
  const form = new FormData();
  Object.entries(fields).forEach(([key, value]) => value !== undefined && value !== null && form.append(key, typeof value === "boolean" ? String(value) : String(value)));
  if (file) form.append("pdf", { uri: file.uri, name: file.name || "notes.pdf", type: "application/pdf" });
  if (thumbnail) form.append("thumbnail", { uri: thumbnail.uri, name: "thumbnail.jpg", type: thumbnail.type || "image/jpeg" });
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, `${API_URL}${path}`);
    if (token) xhr.setRequestHeader("Authorization", `Bearer ${token}`);
    xhr.timeout = 120000;
    if (xhr.upload) xhr.upload.onprogress = (event) => event.lengthComputable && onProgress?.(Math.round((event.loaded / event.total) * 100));
    const network = () => reject(Object.assign(new Error("Network error. Check your connection and try again."), { retryable: true }));
    xhr.onerror = network;
    xhr.ontimeout = network;
    xhr.onload = () => {
      let data = {};
      try { data = JSON.parse(xhr.responseText || "{}"); } catch { /* non-JSON error page */ }
      if (xhr.status >= 200 && xhr.status < 300) return resolve(data);
      reject(Object.assign(new Error(data.message || "Upload failed. Please try again."), { status: xhr.status, data, retryable: xhr.status >= 500 }));
    };
    xhr.send(form);
  });
};

export const uploadDocument = (args) => sendForm("/documents", args);
export const replaceDocumentFile = (id, args) => sendForm(`/documents/manage/${id}/file`, { ...args, fields: {} });

// Authenticated PDF download into the app cache (the caller shares / opens it). Stored under the slug only.
export const downloadDocument = async (slug, FileSystem) => {
  const token = await tokenStore.get();
  if (!token) throw Object.assign(new Error("Log in to download notes."), { code: "UNAUTHENTICATED" });
  const target = `${FileSystem.cacheDirectory}${slug.replace(/[^a-z0-9-]/gi, "")}.pdf`;
  const result = await FileSystem.downloadAsync(`${API_URL}/documents/${enc(slug)}/download`, target, { headers: { Authorization: `Bearer ${token}` } });
  if (result.status !== 200) throw new Error(result.status === 403 ? "The uploader turned off downloads for this note." : "Could not download this note.");
  return result.uri;
};

// ---- administrators (the server re-checks the role on every call)
export const admin = {
  stats: () => request("/documents/admin/stats"),
  queue: (status) => request(`/documents/admin/documents${buildQuery({ status })}`),
  act: (id, action, body) => request(`/documents/admin/documents/${id}/${action}`, json("POST", body)),
  reports: (status) => request(`/documents/admin/reports${buildQuery({ status })}`),
  resolveReport: (id, body) => request(`/documents/admin/reports/${id}/resolve`, json("POST", body)),
  categories: () => request("/documents/admin/categories"),
  addCategory: (name) => request("/documents/admin/categories", json("POST", { name })),
  renameCategory: (id, name) => request(`/documents/admin/categories/${id}`, json("PATCH", { name })),
  deleteCategory: (id) => request(`/documents/admin/categories/${id}`, { method: "DELETE" }),
  tags: () => request("/documents/admin/tags"),
  renameTag: (from, to) => request("/documents/admin/tags/rename", json("POST", { from, to })),
  deleteTag: (tag) => request(`/documents/admin/tags/${enc(tag)}`, { method: "DELETE" }),
};
