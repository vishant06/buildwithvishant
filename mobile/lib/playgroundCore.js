// The Playground engine for the phone. NO React, NO Expo imports: everything here is plain functions that take the
// app's `request(path, options)` helper, so the same code is exercised by the tests against the website's real server.
//
// It talks to exactly the endpoints the website's Playground uses (nothing new on the server):
//   POST   /playground/execute            run code (single file or a whole project)
//   GET    /playground/my | /shared       my projects | projects shared with me
//   GET    /playground/:id                one project (+ my role)
//   POST   /playground                    create        PUT /playground/:id   save (with conflict detection)
//   DELETE /playground/:id                delete (owner only)
//   PATCH  /playground/:id/visibility     private <-> public link
//   GET/POST/PATCH/DELETE /playground/:id/members[/:userId | /me]
//   GET    /playground/public/:slug       read-only public view
import { WorkspaceError, checkJavaProject, validateWorkspace } from "./shared/core.js";
import { buildPreview } from "./shared/preview.js";
import { scanSecrets, sensitiveReason } from "./shared/rules.js";
import * as S from "./shared/state.js";

const json = (method, body) => ({ method, body: JSON.stringify(body || {}) });
const RUN_TIMEOUT_MS = 40_000; // the server allows the sandbox ~12 s plus compile time; cold starts on free hosting can add more

export const createPlaygroundClient = (request) => ({
  execute: (body) => request("/playground/execute", { ...json("POST", body), timeoutMs: RUN_TIMEOUT_MS }),
  myProjects: () => request("/playground/my"),
  sharedWithMe: () => request("/playground/shared"),
  getProject: (id) => request(`/playground/${encodeURIComponent(id)}`),
  createProject: (payload) => request("/playground", json("POST", payload)),
  updateProject: (id, payload) => request(`/playground/${encodeURIComponent(id)}`, json("PUT", payload)),
  deleteProject: (id) => request(`/playground/${encodeURIComponent(id)}`, { method: "DELETE" }),
  setVisibility: (id, visibility, extra = {}) => request(`/playground/${encodeURIComponent(id)}/visibility`, json("PATCH", { visibility, ...extra })),
  getPublicProject: (slug) => request(`/playground/public/${encodeURIComponent(slug)}`),
  listMembers: (id) => request(`/playground/${encodeURIComponent(id)}/members`),
  addMember: (id, identifier, role) => request(`/playground/${encodeURIComponent(id)}/members`, json("POST", { identifier, role })),
  setMemberRole: (id, userId, role) => request(`/playground/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`, json("PATCH", { role })),
  removeMember: (id, userId) => request(`/playground/${encodeURIComponent(id)}/members/${encodeURIComponent(userId)}`, { method: "DELETE" }),
  leaveProject: (id) => request(`/playground/${encodeURIComponent(id)}/members/me`, { method: "DELETE" }),
});

export const ROLE_LABEL = { owner: "Owner", manager: "Full access", editor: "Editor", viewer: "Viewer" };
export const canEdit = (role) => role !== "viewer";
export const canManage = (role) => role === "owner" || role === "manager";

// ---- open / save / sync -------------------------------------------------------------------------------------------

// GET /playground/:id -> workspace, plus my role (owner | manager | editor | viewer) and the sharing info I may see.
export const loadWorkspace = async (client, id) => {
  const project = await client.getProject(id);
  return { ws: S.workspaceFromProject(project), project };
};

// Saves like the website: POST the first time, PUT afterwards with the version we started from, so a newer save from
// the website or another device is never overwritten silently. `force: true` is the explicit "overwrite" choice.
// Throws a WorkspaceError (nothing to send / invalid), an Error with `.conflict = true` (409), or the server's error.
export const saveWorkspace = async (client, ws, { force = false } = {}) => {
  const title = String(ws.name || "").trim();
  if (!title) throw new WorkspaceError("Give the project a name before saving.");
  const payload = { ...S.toPayload(ws), title };
  // The same rules the server applies (size, depth, names): the person gets the exact reason without a wasted upload.
  validateWorkspace({ files: payload.files, entryFile: payload.entryFile });
  try {
    const project = ws.projectId
      ? await client.updateProject(ws.projectId, { ...payload, baseUpdatedAt: ws.serverUpdatedAt, force })
      : await client.createProject(payload);
    return { ws: S.markSaved(ws, project), project };
  } catch (error) {
    if (error?.status === 409) {
      const conflict = new Error(error.message || "This project was changed somewhere else since you opened it.");
      conflict.conflict = true;
      conflict.status = 409;
      conflict.serverUpdatedAt = error.data?.updatedAt || null;
      throw conflict;
    }
    throw error;
  }
};

// Keeps the person's open tabs when the project is replaced by a newer server copy.
const reopenTabs = (before, after) => {
  const idByPath = new Map(after.nodes.filter((node) => node.type === "file").map((node) => [node.path, node.id]));
  const idsOf = (ids) => ids.map((id) => S.nodeById(before, id)?.path).map((path) => idByPath.get(path)).filter(Boolean);
  const openIds = idsOf(before.openIds);
  const active = idsOf([before.activeId])[0];
  const next = { ...after, openIds, activeId: active || openIds[0] || null, selectedId: active || null };
  return next.openIds.length ? next : S.openFile(next, after.entryId || [...idByPath.values()][0]);
};

// "Pull": has this project changed elsewhere (website or another device)?
//   same     nothing newer on the server
//   updated  newer on the server and nothing unsaved here: replaced silently, tabs kept
//   conflict newer on the server AND unsaved changes here: the person chooses (serverWs is the server's copy)
//   gone     deleted, or access was removed
export const pullLatest = async (client, ws) => {
  if (!ws.projectId) return { status: "same", ws };
  let project;
  try {
    project = await client.getProject(ws.projectId);
  } catch (error) {
    if (error.status === 404) return { status: "gone", ws };
    throw error;
  }
  if (project.updatedAt === ws.serverUpdatedAt) return { status: "same", ws, project };
  const serverWs = S.workspaceFromProject(project);
  if (!S.isProjectDirty(ws)) return { status: "updated", ws: reopenTabs(ws, serverWs), project };
  return { status: "conflict", ws, serverWs: reopenTabs(ws, serverWs), project };
};

// ---- running ----------------------------------------------------------------------------------------------------------

export const toLines = (result) => {
  const output = [result.stdout, result.compileOutput, result.stderr, result.message].filter(Boolean);
  const type = result.success ? "success" : "error";
  if (output.length) return output.map((text) => ({ type, text }));
  return [{ type, text: result.success ? "Execution completed with no output." : result.status || "Execution error" }];
};

const problemLines = (problems) =>
  problems.map((problem) => ({ type: "error", text: problem.path ? `${problem.path}${problem.line ? `:${problem.line}` : ""}  ${problem.message}` : problem.message }));

// What pressing Run does for this project (no network yet):
//   { mode: "preview", html }                            HTML/CSS/JS projects are drawn on the phone
//   { mode: "problems", lines }                          caught before anything is sent (nothing to run, Java rules)
//   { mode: "execute", request: { language, files, entryFile } }
export const planRun = (ws) => {
  if (ws.language === "web") return { mode: "preview", html: buildPreview(ws.nodes, S.entryPath(ws)) };
  const files = S.executionFiles(ws);
  const entry = S.entryPath(ws);
  if (!files.length) return { mode: "problems", lines: problemLines([{ message: "This project has no files to run. Create one with New file." }]) };
  if (ws.language === "java") {
    const check = checkJavaProject(files, entry);
    if (check.errors.length) return { mode: "problems", lines: problemLines(check.errors) };
  }
  return { mode: "execute", request: { language: ws.language, files, entryFile: entry } };
};

// Runs the project on the same sandbox the website uses. Never throws: failures become console lines.
export const runWorkspace = async (client, ws, stdin = "") => {
  const plan = planRun(ws);
  if (plan.mode === "preview") return { mode: "preview", html: plan.html, lines: [{ type: "info", text: "Preview refreshed." }], success: true, status: "Preview" };
  if (plan.mode === "problems") return { mode: "problems", lines: plan.lines, success: false, status: plan.lines[0].text };
  try {
    const result = await client.execute({ ...plan.request, stdin });
    return {
      mode: "execute",
      lines: toLines(result),
      success: Boolean(result.success),
      status: result.success ? "Success" : result.status || "Execution error",
      time: result.time ?? null,
      entry: result.entry || plan.request.entryFile,
    };
  } catch (error) {
    return { mode: "execute", lines: [{ type: "error", text: error.message }], success: false, status: error.message, failed: true };
  }
};

// ---- sharing ------------------------------------------------------------------------------------------------------------

export const publicUrlFor = (origin, slug) => `${String(origin).replace(/\/$/, "")}/p/${slug}`;

// Files a public visitor could read that look like they hold secrets (same rules the website warns with).
export const riskyFiles = (ws) =>
  ws.nodes
    .filter((node) => node.type === "file")
    .map((node) => ({ path: node.path, reason: sensitiveReason(node.path) || scanSecrets(node.content)[0] || "" }))
    .filter((item) => item.reason);

// ---- per-account local drafts ----------------------------------------------------------------------------------------
// Unsaved work survives closing the app, but it is stored under the signed-in account's id, so one account's code can
// never be restored for another account or for a visitor. (Convenience cache only: the API checks ownership every time.)
export const GUEST = "guest";
export const namespaceFor = (user) => (user && /^[a-f0-9]{24}$/i.test(String(user._id || user.id || "")) ? `u_${user._id || user.id}` : GUEST);
const DRAFT_KEY = "playground_workspace_v2";
const PARKED_KEY = "playground_ws_by_language";

// backend: { get(key) -> string|null, set(key, text), remove(key) }  (async or sync)
export const createDraftStore = (backend, namespace) => {
  const key = `${DRAFT_KEY}:${namespace}`;
  return {
    namespace,
    async load() {
      try {
        const raw = await backend.get(key);
        return raw ? S.restore(JSON.parse(raw)) : null;
      } catch {
        return null;
      }
    },
    async save(ws) {
      try {
        await backend.set(key, JSON.stringify(S.snapshot(ws)));
        return true;
      } catch {
        return false; // best effort
      }
    },
    async clear() {
      try {
        await backend.remove(key);
        await backend.remove(`${PARKED_KEY}:${namespace}`);
      } catch {
        // ignore
      }
    },
    // Workspaces set aside when the person switches language ({ [language]: snapshot }), so nothing is lost.
    async loadParked() {
      try {
        const raw = await backend.get(`${PARKED_KEY}:${namespace}`);
        return raw ? JSON.parse(raw) || {} : {};
      } catch {
        return {};
      }
    },
    async saveParked(map) {
      try {
        await backend.set(`${PARKED_KEY}:${namespace}`, JSON.stringify(map));
      } catch {
        // best effort
      }
    },
  };
};

// ---- saved projects list ------------------------------------------------------------------------------------------

// My projects and projects shared with me, fetched together with the signed-in account's token.
export const fetchSavedProjects = async (client) => {
  const [mine, shared] = await Promise.all([client.myProjects(), client.sharedWithMe()]);
  if (!Array.isArray(mine) || !Array.isArray(shared)) throw new Error("The server sent an unexpected project list. Please try again.");
  return { mine, shared };
};
