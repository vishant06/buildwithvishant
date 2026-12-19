import request from "./api.js";

// Same sandboxed execution API the website's Playground uses (public).
export const execute = ({ language, code, stdin }) =>
  request("/playground/execute", { method: "POST", body: JSON.stringify({ language, code, stdin }) });

const json = (method, body) => ({ method, body: JSON.stringify(body || {}) });

// ---- saved projects (authenticated). Payloads use the website's workspace format:
//   { title, language, files: [{ id, path, type, content }], entryFile }
export const myProjects = () => request("/playground/my");
export const sharedWithMe = () => request("/playground/shared");
export const getProject = (id) => request(`/playground/${id}`);
export const saveProject = (payload) => request("/playground", json("POST", payload));
export const updateProject = (id, payload) => request(`/playground/${id}`, json("PUT", payload));
export const deleteProject = (id) => request(`/playground/${id}`, { method: "DELETE" });

// ---- privacy and sharing (owner or Full access; the server decides)
export const setVisibility = (id, visibility, extra = {}) => request(`/playground/${id}/visibility`, json("PATCH", { visibility, ...extra }));
export const getPublicProject = (slug) => request(`/playground/public/${encodeURIComponent(slug)}`);

// ---- people with access: roles are viewer | editor | manager ("Full access")
export const listMembers = (id) => request(`/playground/${id}/members`);
export const addMember = (id, identifier, role) => request(`/playground/${id}/members`, json("POST", { identifier, role }));
export const setMemberRole = (id, userId, role) => request(`/playground/${id}/members/${userId}`, json("PATCH", { role }));
export const removeMember = (id, userId) => request(`/playground/${id}/members/${userId}`, { method: "DELETE" });
export const leaveProject = (id) => request(`/playground/${id}/members/me`, { method: "DELETE" });

// ---- code examples from community notes ("Try in Playground")
export const codeExampleFromNote = (slug) => request(`/documents/${encodeURIComponent(slug)}/code-example`);

export const ROLE_LABEL = { owner: "Owner", manager: "Full access", editor: "Editor", viewer: "Viewer" };
export const canEdit = (role) => role !== "viewer";
export const canManage = (role) => role === "owner" || role === "manager";

// The multi-file IDE uses the same endpoints through this client (see lib/playgroundCore.js).
import { createPlaygroundClient } from "../lib/playgroundCore.js";
export const playgroundClient = createPlaygroundClient(request);
