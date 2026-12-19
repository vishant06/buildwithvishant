// ZIP export / import for a project, on top of fflate (pure JS, works in Hermes). Mirrors the website's rules
// (playground/src/workspace/zip.js + importer.js): hostile archives cannot escape the project (zip-slip), oversized
// or non-text entries are skipped and reported, and nothing extracted is ever executed.
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { LIMITS, WorkspaceError, byteLength, normalizePath, validateName } from "./shared/core.js";

const SKIP_PARTS = new Set(["__MACOSX", ".git", "node_modules", ".idea", ".vscode"]);
export const safeFileName = (name, fallback) => (String(name).replace(/[\\/:*?"<>|\u0000-\u001f]/g, "-").trim() || fallback).slice(0, 80);

// nodes: workspace nodes ({ type, path, content }). Returns Uint8Array of a .zip with one root folder.
export const exportZip = (rootName, nodes) => {
  const root = safeFileName(rootName, "project");
  const entries = {};
  entries[`${root}/`] = new Uint8Array(0);
  for (const node of nodes) {
    entries[node.type === "folder" ? `${root}/${node.path}/` : `${root}/${node.path}`] = node.type === "folder" ? new Uint8Array(0) : strToU8(node.content || "");
  }
  return zipSync(entries, { level: 6 });
};

// bytes -> { files: [{ path, content }], skipped: [{ path, reason }] }
export const readZip = (bytes) => {
  const files = [];
  const skipped = [];
  let total = 0;
  let count = 0;
  let entries;
  try {
    entries = unzipSync(bytes, {
      // Decide from the headers BEFORE inflating, so a zip bomb never gets expanded.
      filter: (info) => {
        count += 1;
        if (count > LIMITS.maxNodes * 5) throw new WorkspaceError("The ZIP contains too many entries.");
        if (info.name.endsWith("/")) return false;
        if (info.originalSize > LIMITS.maxFileBytes) {
          skipped.push({ path: info.name, reason: "file is too large" });
          return false;
        }
        return true;
      },
    });
  } catch (error) {
    if (error instanceof WorkspaceError) throw error;
    throw new WorkspaceError("This does not look like a valid ZIP file.");
  }

  for (const [rawName, data] of Object.entries(entries)) {
    let path;
    try {
      path = normalizePath(rawName.replace(/^\.\//, ""));
    } catch (error) {
      skipped.push({ path: rawName, reason: error.message });
      continue;
    }
    if (path.split("/").some((part) => SKIP_PARTS.has(part)) || path.endsWith(".DS_Store")) {
      skipped.push({ path: rawName, reason: "ignored system/dependency folder" });
      continue;
    }
    if (data.length > LIMITS.maxFileBytes) {
      skipped.push({ path: rawName, reason: "file is too large" });
      continue;
    }
    let content;
    try {
      content = new TextDecoder("utf-8", { fatal: true }).decode(data);
    } catch {
      skipped.push({ path: rawName, reason: "not a text file" });
      continue;
    }
    if (content.includes("\u0000")) {
      skipped.push({ path: rawName, reason: "not a text file" });
      continue;
    }
    if (files.length >= LIMITS.maxNodes) {
      skipped.push({ path: rawName, reason: "too many files" });
      continue;
    }
    total += byteLength(content);
    if (total > LIMITS.maxProjectBytes) throw new WorkspaceError("The ZIP is larger than the allowed project size.");
    files.push({ path, content });
  }
  return { files, skipped };
};

// If every path starts with the same folder ("proj/..."), drop it and use it as the project name.
export const stripCommonRoot = (files) => {
  if (!files.length || !files.every((file) => file.path.includes("/"))) return { files, root: "" };
  const root = files[0].path.split("/")[0];
  if (!files.every((file) => file.path.startsWith(`${root}/`))) return { files, root: "" };
  return { files: files.map((file) => ({ ...file, path: file.path.slice(root.length + 1) })), root };
};

const decodeText = (name, bytes) => {
  if (bytes.length > LIMITS.maxFileBytes) throw new WorkspaceError(`"${name}" is too large (max ${LIMITS.maxFileBytes / 1_000_000} MB per file).`);
  let text;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    throw new WorkspaceError(`"${name}" is not a text file.`);
  }
  if (text.includes("\u0000")) throw new WorkspaceError(`"${name}" is not a text file.`);
  return text;
};

// picked: [{ name, bytes: Uint8Array }]. Same result shape as the website's importer:
//   { kind: "zip", name, files: [{ path, content }], skipped }  or  { kind: "files", files: [{ name, content }], skipped }
export const readUploads = (picked) => {
  const zip = picked.find((file) => /\.zip$/i.test(file.name));
  if (zip) {
    if (zip.bytes.length > LIMITS.maxProjectBytes * 4) throw new WorkspaceError("That ZIP file is too large.");
    const { files, skipped } = readZip(zip.bytes);
    if (!files.length) throw new WorkspaceError("The ZIP did not contain any supported text files.");
    const stripped = stripCommonRoot(files);
    let name = stripped.root || zip.name.replace(/\.zip$/i, "");
    try {
      name = validateName(name, "Project name");
    } catch {
      name = "Imported project";
    }
    return { kind: "zip", name, files: stripped.files, skipped };
  }
  const files = [];
  const skipped = [];
  for (const file of picked) {
    try {
      files.push({ name: validateName(file.name, "File name"), content: decodeText(file.name, file.bytes) });
    } catch (error) {
      skipped.push({ path: file.name, reason: error.message });
    }
  }
  if (!files.length) throw new WorkspaceError(skipped[0]?.reason || "No files were added.");
  return { kind: "files", files, skipped };
};
export { strFromU8 };
