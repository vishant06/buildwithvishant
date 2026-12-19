import { Ionicons } from "@expo/vector-icons";
import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import { File, Paths } from "expo-file-system";
import { useFocusEffect, useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, AppState, Keyboard, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { ConfirmSheet, ActionSheet, PromptSheet, Sheet } from "./Sheets.jsx";
import CodeEditor from "./CodeEditor.jsx";
import EditorTabs from "./EditorTabs.jsx";
import FileExplorer from "./FileExplorer.jsx";
import OutputPanel from "./OutputPanel.jsx";
import ProjectsSheet from "./ProjectsSheet.jsx";
import ShareSheet from "./ShareSheet.jsx";
import SymbolBar from "./SymbolBar.jsx";
import Screen from "../Screen.jsx";
import { useAppTheme } from "../../context/ThemeContext.jsx";
import { WorkspaceError } from "../../lib/shared/core.js";
import { detectProjectLanguage, languages, monacoLanguageFor } from "../../lib/shared/languages.js";
import * as S from "../../lib/shared/state.js";
import { folderPaths, nameOf } from "../../lib/shared/tree.js";
import { canEdit, loadWorkspace, pullLatest, runWorkspace, saveWorkspace } from "../../lib/playgroundCore.js";
import { exportZip, readUploads, safeFileName } from "../../lib/workspaceZip.js";
import { radius } from "../../constants/theme.js";

const languageLabel = (id) => languages.find((item) => item.id === id)?.label || id;
const sig = (nodes) => nodes.map((n) => `${n.path}\u0000${n.type === "file" ? n.content : ""}`).join("\u0001");
// An untouched starter project: nothing worth asking "discard?" about.
const isPristine = (ws) => !ws.projectId && sig(ws.nodes) === sig(S.templateWorkspace(ws.language).nodes);
const hasWork = (ws) => (ws.projectId ? S.isProjectDirty(ws) : !isPristine(ws));
const metaFrom = (project) => ({ myRole: project?.myRole || "owner", visibility: project?.visibility || "private", publicSlug: project?.publicSlug || null });

export default function Ide({ store, client, isAuthenticated, onLogin }) {
  const router = useRouter();
  const { colors } = useAppTheme();
  const dark = colors.mode === "dark";
  const styles = getStyles(colors);
  const editor = useRef(null);

  // ---- workspace state ----------------------------------------------------------------------------------------------
  const [ws, setWs] = useState(() => S.templateWorkspace("web"));
  const wsRef = useRef(ws);
  const [loaded, setLoaded] = useState(false);
  const [editorRev, setEditorRev] = useState(0);
  const [meta, setMeta] = useState({ myRole: "owner", visibility: "private", publicSlug: null });
  const parked = useRef({});
  const readOnly = !canEdit(meta.myRole);

  const [toast, setToast] = useState("");
  const toastTimer = useRef(null);
  const flash = useCallback((text) => { setToast(text); clearTimeout(toastTimer.current); toastTimer.current = setTimeout(() => setToast(""), 3200); }, []);

  // commit() throws on invalid input (the prompt sheets show the message); apply() reports it as a toast.
  const commit = useCallback((fn) => { const next = fn(wsRef.current); wsRef.current = next; setWs(next); return next; }, []);
  const apply = useCallback((fn) => { try { commit(fn); return true; } catch (error) { flash(error.message); return false; } }, [commit, flash]);
  const replace = useCallback((next, nextMeta) => { wsRef.current = next; setWs(next); setEditorRev((n) => n + 1); if (nextMeta) setMeta(nextMeta); }, []);
  const guardEdit = useCallback((fn) => (...args) => (readOnly ? flash("You have view-only access to this project.") : fn(...args)), [readOnly, flash]);

  // restore this account's draft once
  useEffect(() => {
    let alive = true;
    Promise.all([store.load(), store.loadParked()]).then(([draft, map]) => {
      if (!alive) return;
      parked.current = map || {};
      if (draft) replace(draft);
      setLoaded(true);
    });
    return () => { alive = false; };
  }, [store, replace]);

  // keep the draft on this phone (per account) shortly after every change, and again when leaving
  useEffect(() => {
    if (!loaded) return undefined;
    const timer = setTimeout(() => store.save(ws), 700);
    return () => clearTimeout(timer);
  }, [ws, loaded, store]);
  useEffect(() => () => { store.save(wsRef.current); }, [store]);

  // ---- editor <-> workspace -------------------------------------------------------------------------------------------
  const activeNode = ws.activeId ? S.nodeById(ws, ws.activeId) : null;
  const editorFile = useMemo(
    () => (activeNode ? { id: activeNode.id, content: activeNode.content || "", lang: monacoLanguageFor(activeNode.path, ws.language), readOnly, rev: editorRev } : null),
    // content is read when the file opens; later typing flows editor -> workspace, never back
    [activeNode?.id, activeNode?.path, ws.language, readOnly, editorRev] // eslint-disable-line react-hooks/exhaustive-deps
  );
  const [history, setHistory] = useState({ canUndo: false, canRedo: false });
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const [fontSize, setFontSize] = useState(14);
  const [wrap, setWrap] = useState(false);
  const editorColors = useMemo(() => ({ bg: dark ? "#1e1e1e" : "#ffffff", fg: dark ? "#d4d4d4" : "#1f2328", gutter: dark ? "#1e1e1e" : "#ffffff" }), [dark]);

  const onEditorChange = useCallback((id, doc) => {
    if (readOnly) return;
    apply((s) => (S.nodeById(s, id)?.content === doc ? s : S.editFile(s, id, doc)));
  }, [apply, readOnly]);

  // make sure the workspace has the very latest keystrokes before Save / Run / Export
  const syncEditor = useCallback(async () => {
    const message = await editor.current?.flush();
    if (message && message.id && !readOnly) onEditorChange(message.id, message.doc);
  }, [onEditorChange, readOnly]);

  // ---- saving & sync -------------------------------------------------------------------------------------------------------
  const [saveState, setSaveState] = useState("idle"); // idle | saving | saved | error | conflict
  const [conflict, setConflict] = useState(null); // { serverWs, message }
  const saving = useRef(false);
  const conflictKey = useRef("");

  const doSave = useCallback(async ({ force = false, auto = false } = {}) => {
    if (saving.current) return false;
    if (!isAuthenticated) { if (!auto) onLogin(); return false; }
    await syncEditor();
    const snapshot = wsRef.current;
    if (S.nodeById(snapshot, snapshot.activeId) === null && !snapshot.nodes.length) { if (!auto) flash("Nothing to save yet."); return false; }
    saving.current = true;
    setSaveState("saving");
    try {
      const { ws: marked, project } = await saveWorkspace(client, snapshot, { force });
      const current = wsRef.current;
      if (current.nodes === snapshot.nodes && current.name === snapshot.name && current.entryId === snapshot.entryId) commit(() => marked);
      else commit((s) => ({ ...s, projectId: marked.projectId, serverUpdatedAt: marked.serverUpdatedAt, baseline: marked.baseline, baselineMeta: marked.baselineMeta }));
      setMeta((m) => ({ ...m, ...metaFrom(project), myRole: m.myRole === "owner" || !snapshot.projectId ? "owner" : m.myRole }));
      conflictKey.current = "";
      setConflict(null);
      setSaveState("saved");
      if (!auto) flash("Saved to your account.");
      return true;
    } catch (error) {
      if (error.conflict) {
        conflictKey.current = `${snapshot.projectId}:${snapshot.serverUpdatedAt}`;
        setConflict({ message: error.message });
        setSaveState("conflict");
      } else {
        setSaveState("error");
        if (!auto) flash(error.message);
      }
      return false;
    } finally {
      saving.current = false;
    }
  }, [client, commit, flash, isAuthenticated, onLogin, syncEditor]);

  // auto-save a project that already exists in the account (first save is always explicit)
  useEffect(() => {
    if (!loaded || !isAuthenticated || readOnly || !ws.projectId || !S.isProjectDirty(ws)) return undefined;
    if (conflictKey.current === `${ws.projectId}:${ws.serverUpdatedAt}`) return undefined;
    const timer = setTimeout(() => doSave({ auto: true }), 4000);
    return () => clearTimeout(timer);
  }, [ws, loaded, isAuthenticated, readOnly, doSave]);

  // pull: has the website or another device changed this project?
  const pull = useCallback(async ({ quiet = true } = {}) => {
    const current = wsRef.current;
    if (!current.projectId || !isAuthenticated || saving.current) return;
    try {
      const result = await pullLatest(client, current);
      if (result.project) setMeta(metaFrom(result.project));
      if (result.status === "updated") { replace(result.ws, result.project ? metaFrom(result.project) : undefined); setSaveState("saved"); flash("Updated with the latest version from your account."); }
      else if (result.status === "conflict") { conflictKey.current = `${current.projectId}:${current.serverUpdatedAt}`; setConflict({ serverWs: result.serverWs, serverMeta: metaFrom(result.project), message: "This project was changed on the website or another device while you have unsaved changes here." }); setSaveState("conflict"); }
      else if (result.status === "gone") { commit((s) => ({ ...s, projectId: null, serverUpdatedAt: null, baseline: {}, baselineMeta: null })); setMeta({ myRole: "owner", visibility: "private", publicSlug: null }); flash("This project was deleted or you no longer have access. It is now a local copy; Save creates a new project."); }
      else if (!quiet) flash("Already up to date.");
    } catch (error) {
      if (!quiet) flash(error.message);
    }
  }, [client, commit, flash, isAuthenticated, replace]);

  useFocusEffect(useCallback(() => { if (loaded) pull(); }, [loaded, pull]));
  useEffect(() => {
    const sub = AppState.addEventListener("change", (state) => { if (state === "active") pull(); });
    return () => sub.remove();
  }, [pull]);

  // ---- run -----------------------------------------------------------------------------------------------------------------------
  const [panelOpen, setPanelOpen] = useState(false);
  const [tab, setTab] = useState("output");
  const [lines, setLines] = useState([]);
  const [status, setStatus] = useState("");
  const [running, setRunning] = useState(false);
  const [stdin, setStdin] = useState("");
  const [previewHtml, setPreviewHtml] = useState("");
  const [previewKey, setPreviewKey] = useState(0);
  const isWeb = ws.language === "web";

  const run = useCallback(async () => {
    if (running) return;
    await syncEditor();
    Keyboard.dismiss();
    setPanelOpen(true);
    setRunning(true);
    setStatus("");
    setLines([]);
    const result = await runWorkspace(client, wsRef.current, stdin);
    setRunning(false);
    setStatus(result.status || "");
    setLines(result.lines);
    if (result.mode === "preview") { setPreviewHtml(result.html); setPreviewKey((n) => n + 1); setTab("preview"); }
    else setTab("output");
  }, [client, running, stdin, syncEditor]);

  // ---- dialogs ---------------------------------------------------------------------------------------------------------------------
  const [drawer, setDrawer] = useState(false);
  const [menu, setMenu] = useState(false);
  const [nodeMenu, setNodeMenu] = useState(null);
  const [projects, setProjects] = useState(false);
  const [share, setShare] = useState(false);
  const [langSheet, setLangSheet] = useState(null); // "switch" | "new"
  const [moveFor, setMoveFor] = useState(null);
  const [prompt, setPrompt] = useState(null);
  const [confirm, setConfirm] = useState(null);
  const [focusMode, setFocusMode] = useState(false);
  const [busy, setBusy] = useState("");
  const [keyboard, setKeyboard] = useState(false);
  useEffect(() => {
    const a = Keyboard.addListener("keyboardDidShow", () => setKeyboard(true));
    const b = Keyboard.addListener("keyboardDidHide", () => setKeyboard(false));
    return () => { a.remove(); b.remove(); };
  }, []);

  const ask = (config) => setPrompt(config);
  // Asks before throwing away work that is not saved anywhere.
  const guardWork = (go) => {
    if (!hasWork(wsRef.current)) return go();
    setConfirm({
      title: "Unsaved changes",
      message: `"${wsRef.current.name}" has changes that are not saved to your account. Continue and discard them?`,
      confirmLabel: "Discard and continue",
      danger: true,
      secondary: isAuthenticated ? { label: "Save first", onPress: async () => { setConfirm(null); if (await doSave()) go(); } } : undefined,
      onConfirm: () => { setConfirm(null); go(); },
    });
  };

  const removedIds = (before, after) => before.nodes.filter((n) => !after.nodes.some((m) => m.id === n.id)).map((n) => n.id);

  // file operations
  const newFile = (dir) => ask({ title: "New file", label: dir ? `Inside ${dir}/` : "In the project root. Use a/b/name.ext to create folders too.", placeholder: "main.py", confirmLabel: "Create", onSubmit: (text) => { commit((s) => S.addFile(s, dir, text).ws); setPrompt(null); setDrawer(false); } });
  const newFolder = (dir) => ask({ title: "New folder", label: dir ? `Inside ${dir}/` : "In the project root.", placeholder: "src", confirmLabel: "Create", onSubmit: (text) => { commit((s) => S.addFolder(s, dir, text).ws); setPrompt(null); } });
  const renameNode = (node) => ask({ title: `Rename ${node.type}`, initial: nameOf(node), confirmLabel: "Rename", onSubmit: (text) => { commit((s) => S.renameItem(s, node.id, text)); setPrompt(null); } });
  const deleteNode = (node) => setConfirm({
    title: `Delete ${node.type}?`,
    message: node.type === "folder" ? `Delete "${node.path}" and everything inside it? This cannot be undone.` : `Delete "${node.path}"? This cannot be undone.`,
    confirmLabel: "Delete", danger: true,
    onConfirm: () => { const before = wsRef.current; if (apply((s) => S.deleteItem(s, node.id))) removedIds(before, wsRef.current).forEach((id) => editor.current?.forget(id)); setConfirm(null); },
  });
  const duplicateNode = (node) => apply((s) => S.duplicateItem(s, node.id).ws);
  const nodeActions = (node) => {
    const isFile = node.type === "file";
    const dir = isFile ? (node.path.includes("/") ? node.path.slice(0, node.path.lastIndexOf("/")) : "") : node.path;
    return [
      isFile && { label: "Open", icon: "open-outline", onPress: () => { apply((s) => S.openFile(s, node.id)); setDrawer(false); } },
      !isFile && { label: "New file here", icon: "document-outline", onPress: guardEdit(() => newFile(dir)) },
      !isFile && { label: "New folder here", icon: "folder-outline", onPress: guardEdit(() => newFolder(dir)) },
      { label: "Rename", icon: "pencil-outline", onPress: guardEdit(() => renameNode(node)) },
      { label: "Duplicate", icon: "copy-outline", onPress: guardEdit(() => duplicateNode(node)) },
      { label: "Move to...", icon: "arrow-redo-outline", onPress: guardEdit(() => setMoveFor(node)) },
      isFile && ws.language !== "web" && { label: ws.entryId === node.id ? "This is the entry file" : "Set as entry file", icon: "play-circle-outline", disabled: ws.entryId === node.id, hint: "The file Run starts with.", onPress: guardEdit(() => apply((s) => S.setEntry(s, node.id))) },
      { label: "Delete", icon: "trash-outline", danger: true, onPress: guardEdit(() => deleteNode(node)) },
    ];
  };

  // projects
  const openProject = (id) => guardWork(async () => {
    setProjects(false);
    setBusy("Opening project...");
    try {
      const { ws: opened, project } = await loadWorkspace(client, id);
      replace(opened, metaFrom(project));
      setSaveState("saved"); setConflict(null); conflictKey.current = ""; setLines([]); setStatus(""); setPanelOpen(false);
    } catch (error) { flash(error.message); } finally { setBusy(""); }
  });
  const openPublic = async (input) => {
    const slug = String(input).trim().replace(/[?#].*$/, "").replace(/\/+$/, "").split("/").pop();
    if (!slug) throw new Error("Paste a Playground link or its code.");
    const project = await client.getPublicProject(slug);
    if (project.projectId && isAuthenticated) return openProject(project.projectId);
    guardWork(() => {
      replace(S.workspaceFrom({ name: `${project.title} (copy)`.slice(0, 100), language: project.language || "web", files: project.workspace.files, entryFile: project.workspace.entryFile, saved: false }), { myRole: "owner", visibility: "private", publicSlug: null });
      setProjects(false); setSaveState("idle");
      flash(project.hiddenFileCount ? `Opened a copy. ${project.hiddenFileCount} private file(s) were hidden by the owner's settings.` : "Opened a copy. Save it to add it to your account.");
    });
  };
  const startNew = (language) => guardWork(() => { replace(S.templateWorkspace(language), { myRole: "owner", visibility: "private", publicSlug: null }); setSaveState("idle"); setLangSheet(null); setProjects(false); setLines([]); setStatus(""); setConflict(null); });
  const deleteProject = (item, reload) => setConfirm({
    title: "Delete project?", message: `Permanently delete "${item.title}" from your account (and the website)? This cannot be undone.`, confirmLabel: "Delete", danger: true,
    onConfirm: async () => {
      setConfirm(null);
      try {
        await client.deleteProject(item._id);
        if (wsRef.current.projectId === item._id) commit((s) => ({ ...s, projectId: null, serverUpdatedAt: null, baseline: {}, baselineMeta: null }));
        flash("Project deleted."); reload();
      } catch (error) { flash(error.message); }
    },
  });
  const leaveProject = (item, reload) => setConfirm({
    title: "Leave project?", message: `You will lose access to "${item.title}" until the owner adds you again.`, confirmLabel: "Leave", danger: true,
    onConfirm: async () => { setConfirm(null); try { await client.leaveProject(item._id); if (wsRef.current.projectId === item._id) startNew(wsRef.current.language); flash("You left the project."); reload(); } catch (error) { flash(error.message); } },
  });

  // language switch: the current project is set aside (not lost) and comes back if you pick its language again
  const switchLanguage = (language) => {
    setLangSheet(null);
    if (language === wsRef.current.language) return;
    const map = { ...parked.current };
    map[wsRef.current.language] = S.snapshot(wsRef.current);
    const back = map[language] ? S.restore(map[language]) : null;
    delete map[language];
    parked.current = map;
    store.saveParked(map);
    replace(back || S.templateWorkspace(language), { myRole: "owner", visibility: "private", publicSlug: null });
    setLines([]); setStatus(""); setConflict(null); setSaveState("idle");
    flash(back ? `Restored your ${languageLabel(language)} project.` : `Started a new ${languageLabel(language)} project. Your previous one is kept for when you switch back.`);
  };

  // import / export
  const pickFiles = async () => {
    const result = await DocumentPicker.getDocumentAsync({ type: "*/*", multiple: true, copyToCacheDirectory: true });
    if (result.canceled) return [];
    return Promise.all(result.assets.map(async (asset) => ({ name: asset.name, bytes: new Uint8Array(await (await fetch(asset.uri)).arrayBuffer()) })));
  };
  const importFiles = async () => {
    setBusy("Importing...");
    try {
      const picked = await pickFiles();
      if (!picked.length) return;
      const upload = readUploads(picked);
      const finish = (note) => flash(note + (upload.skipped.length ? ` ${upload.skipped.length} skipped (${upload.skipped.slice(0, 2).map((s) => s.path).join(", ")}${upload.skipped.length > 2 ? ", ..." : ""}).` : ""));
      if (upload.kind === "zip") {
        guardWork(() => {
          const language = detectProjectLanguage(upload.files.map((f) => f.path), wsRef.current.language);
          replace(S.workspaceFrom({ name: upload.name, language, files: upload.files.map((f) => ({ path: f.path, type: "file", content: f.content })), saved: false }), { myRole: "owner", visibility: "private", publicSlug: null });
          setProjects(false); setSaveState("idle"); finish(`Imported ${upload.files.length} files as a new project.`);
        });
      } else {
        if (readOnly) return flash("You have view-only access to this project.");
        commit((s) => S.addFiles(s, "", upload.files).ws);
        setProjects(false); finish(`Added ${upload.files.length} file(s).`);
      }
    } catch (error) { flash(error.message); } finally { setBusy(""); }
  };
  const exportProject = async () => {
    setBusy("Preparing ZIP...");
    try {
      await syncEditor();
      const current = wsRef.current;
      const bytes = exportZip(current.name, current.nodes);
      const file = new File(Paths.cache, `${safeFileName(current.name, "project")}.zip`);
      file.create({ overwrite: true });
      file.write(bytes);
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(file.uri, { mimeType: "application/zip", dialogTitle: current.name, UTI: "public.zip-archive" });
      else flash("Sharing is not available on this device.");
    } catch (error) { flash(error.message); } finally { setBusy(""); }
  };

  // conflicts
  const resolveOverwrite = () => { setConflict(null); doSave({ force: true }); };
  const resolveTakeServer = async () => {
    const pending = conflict;
    setConflict(null);
    try {
      let serverWs = pending?.serverWs;
      let serverMeta = pending?.serverMeta;
      if (!serverWs) { const loadedWs = await loadWorkspace(client, wsRef.current.projectId); serverWs = loadedWs.ws; serverMeta = metaFrom(loadedWs.project); }
      replace(serverWs, serverMeta); conflictKey.current = ""; setSaveState("saved");
    } catch (error) { flash(error.message); }
  };

  // ---- render -----------------------------------------------------------------------------------------------------------------------
  const dirtyAny = ws.projectId ? S.isProjectDirty(ws) : !isPristine(ws);
  const statusText = readOnly ? "View only" : { saving: "Saving...", saved: dirtyAny ? "Unsaved changes" : "Saved", error: "Save failed", conflict: "Needs attention" }[saveState] || (ws.projectId ? (dirtyAny ? "Unsaved changes" : "Saved") : dirtyAny ? "Not saved" : "New project");
  const statusColor = saveState === "error" || saveState === "conflict" ? colors.danger : dirtyAny || saveState === "saving" ? colors.warning : colors.success;
  const folders = useMemo(() => ["", ...folderPaths(ws.nodes)], [ws.nodes]);

  if (!loaded) return <Screen><View style={styles.center}><ActivityIndicator color={colors.accent} /></View></Screen>;

  return (
    <Screen>
      {!focusMode && (
        <View style={styles.header}>
          <TouchableOpacity onPress={() => setDrawer(true)} hitSlop={8} accessibilityLabel="Open file explorer"><Ionicons name="menu" size={24} color={colors.text} /></TouchableOpacity>
          <TouchableOpacity style={{ flex: 1 }} onPress={guardEdit(() => ask({ title: "Project name", initial: ws.name, confirmLabel: "Rename", onSubmit: (text) => { commit((s) => S.setName(s, text)); setPrompt(null); } }))} accessibilityLabel="Rename project">
            <Text style={styles.title} numberOfLines={1}>{ws.name}</Text>
            <Text style={[styles.subtitle, { color: statusColor }]} numberOfLines={1}>{languageLabel(ws.language)} · {statusText}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={[styles.runBtn, running && { opacity: 0.6 }]} onPress={run} disabled={running} accessibilityLabel="Run">
            {running ? <ActivityIndicator size="small" color={colors.accentText} /> : <Ionicons name="play" size={16} color={colors.accentText} />}
            <Text style={styles.runText}>Run</Text>
          </TouchableOpacity>
          <TouchableOpacity onPress={() => doSave()} disabled={readOnly || saveState === "saving"} hitSlop={8} accessibilityLabel="Save" style={readOnly && { opacity: 0.3 }}>
            {saveState === "saving" ? <ActivityIndicator size="small" color={colors.accent} /> : <Ionicons name="save-outline" size={23} color={colors.text} />}
          </TouchableOpacity>
          <TouchableOpacity onPress={() => setMenu(true)} hitSlop={8} accessibilityLabel="More actions"><Ionicons name="ellipsis-vertical" size={22} color={colors.text} /></TouchableOpacity>
        </View>
      )}
      {!focusMode && <EditorTabs ws={ws} onActivate={(id) => apply((s) => S.activate(s, id))} onClose={(id) => { apply((s) => S.closeTab(s, id)); }} />}

      <View style={{ flex: 1 }}>
        {editorFile ? (
          <CodeEditor ref={editor} file={editorFile} dark={dark} colors={editorColors} fontSize={fontSize} wrap={wrap} onChange={onEditorChange} onHistory={setHistory} onCursor={setCursor} />
        ) : (
          <View style={styles.center}>
            <Ionicons name="code-slash" size={40} color={colors.muted} />
            <Text style={styles.emptyTitle}>No file open</Text>
            <Text style={styles.emptyHint}>Open a file from the explorer, or create one.</Text>
            <View style={{ flexDirection: "row", gap: 8 }}>
              <TouchableOpacity style={styles.chipBtn} onPress={() => setDrawer(true)}><Text style={styles.chipBtnText}>Explorer</Text></TouchableOpacity>
              {!readOnly && <TouchableOpacity style={styles.chipBtn} onPress={() => newFile("")}><Text style={styles.chipBtnText}>New file</Text></TouchableOpacity>}
            </View>
          </View>
        )}
        {focusMode && <TouchableOpacity style={styles.exitFocus} onPress={() => setFocusMode(false)} accessibilityLabel="Exit focus mode"><Ionicons name="contract" size={18} color={colors.text} /></TouchableOpacity>}
        {busy ? <View style={styles.busy}><ActivityIndicator color={colors.accent} /><Text style={styles.busyText}>{busy}</Text></View> : null}
        {toast ? <View style={styles.toast}><Text style={styles.toastText}>{toast}</Text></View> : null}
      </View>

      {keyboard && editorFile ? (
        <SymbolBar disabled={readOnly} canUndo={history.canUndo} canRedo={history.canRedo} onInsert={(t) => editor.current?.insert(t)} onIndent={() => editor.current?.indent()} onOutdent={() => editor.current?.outdent()} onUndo={() => editor.current?.undo()} onRedo={() => editor.current?.redo()} />
      ) : null}

      {!focusMode && !keyboard && (panelOpen ? (
        <OutputPanel isWeb={isWeb} tab={tab} onTab={setTab} lines={lines} status={status} running={running} stdin={stdin} onStdin={setStdin} previewHtml={previewHtml} previewKey={previewKey} onPreviewLine={(line) => setLines((l) => [...l, line])} onClear={() => { setLines([]); setStatus(""); }} onCollapse={() => setPanelOpen(false)} />
      ) : (
        <View style={styles.statusBar}>
          <TouchableOpacity style={styles.statusItem} onPress={() => setPanelOpen(true)}><Ionicons name="terminal-outline" size={14} color={colors.muted} /><Text style={styles.statusText}>{status || "Output"}</Text></TouchableOpacity>
          <Text style={styles.statusText}>{activeNode ? `${nameOf(activeNode)}  Ln ${cursor.line}, Col ${cursor.col}` : ""}</Text>
        </View>
      ))}

      {drawer && (
        <View style={styles.drawerLayer} pointerEvents="box-none">
          <TouchableOpacity style={styles.drawerBackdrop} activeOpacity={1} onPress={() => setDrawer(false)} accessibilityLabel="Close explorer" />
          <View style={styles.drawer}>
            <FileExplorer ws={ws} readOnly={readOnly} onOpenFile={(id) => { apply((s) => S.openFile(s, id)); setDrawer(false); }} onToggleFolder={(id) => apply((s) => S.toggleFolder(s, id))} onMenu={setNodeMenu} onNewFile={guardEdit(newFile)} onNewFolder={guardEdit(newFolder)} onProjects={() => { setDrawer(false); setProjects(true); }} />
          </View>
        </View>
      )}

      <ActionSheet visible={Boolean(nodeMenu)} title={nodeMenu?.path || ""} actions={nodeMenu ? nodeActions(nodeMenu) : []} onClose={() => setNodeMenu(null)} />
      <ActionSheet
        visible={menu}
        title="Playground"
        onClose={() => setMenu(false)}
        actions={[
          { label: "Projects", icon: "albums-outline", hint: isAuthenticated ? "Open, create or delete saved projects" : "Log in to see your saved projects", onPress: () => setProjects(true) },
          { label: "Language", icon: "language-outline", hint: languageLabel(ws.language), onPress: () => setLangSheet("switch") },
          { label: "Share and collaborators", icon: "people-outline", hint: ws.projectId ? `${meta.visibility === "public" ? "Public link on" : "Private"}` : "Save the project first", onPress: () => (isAuthenticated ? setShare(true) : onLogin()) },
          { label: "Sync now", icon: "sync-outline", hint: "Check for changes made on the website", disabled: !ws.projectId, onPress: () => pull({ quiet: false }) },
          { label: "Import files or ZIP", icon: "download-outline", onPress: importFiles },
          { label: "Export project as ZIP", icon: "share-outline", onPress: exportProject },
          { label: "Set entry file...", icon: "play-circle-outline", hint: S.entryPath(ws) || "Choose which file Run starts with", disabled: isWeb || readOnly, onPress: () => setDrawer(true) },
          { label: wrap ? "Word wrap: on" : "Word wrap: off", icon: "return-down-forward-outline", onPress: () => setWrap((v) => !v) },
          { label: `Larger text (${fontSize}px)`, icon: "add-circle-outline", disabled: fontSize >= 24, onPress: () => setFontSize((n) => Math.min(24, n + 1)) },
          { label: "Smaller text", icon: "remove-circle-outline", disabled: fontSize <= 10, onPress: () => setFontSize((n) => Math.max(10, n - 1)) },
          { label: "Focus mode", icon: "expand-outline", hint: "Hide the toolbar and output for more room", onPress: () => setFocusMode(true) },
          { label: "Copy file contents", icon: "clipboard-outline", disabled: !activeNode, onPress: async () => { await syncEditor(); const node = S.nodeById(wsRef.current, wsRef.current.activeId); if (node) { await Clipboard.setStringAsync(node.content || ""); flash(`Copied ${node.path}.`); } } },
          { label: "Clear this file", icon: "backspace-outline", danger: true, disabled: !activeNode || readOnly, onPress: () => setConfirm({ title: "Clear file?", message: `Remove all text from ${activeNode?.path}?`, confirmLabel: "Clear", danger: true, onConfirm: () => { const id = wsRef.current.activeId; apply((s) => S.editFile(s, id, "")); setEditorRev((n) => n + 1); setConfirm(null); } }) },
          meta.myRole !== "owner" && ws.projectId && { label: "Leave project", icon: "exit-outline", danger: true, onPress: () => leaveProject({ _id: ws.projectId, title: ws.name }, () => {}) },
        ]}
      />
      <Sheet visible={Boolean(langSheet)} onClose={() => setLangSheet(null)} title={langSheet === "new" ? "New project: choose a language" : "Switch language"}>
        {langSheet === "switch" ? <Text style={{ color: colors.muted, fontSize: 12.5 }}>Your current project is kept and comes back if you choose {languageLabel(ws.language)} again.</Text> : null}
        {languages.map((item) => (
          <TouchableOpacity key={item.id} style={styles.langRow} onPress={() => (langSheet === "new" ? startNew(item.id) : switchLanguage(item.id))}>
            <Text style={[styles.langText, item.id === ws.language && langSheet === "switch" && { color: colors.accent }]}>{item.label}</Text>
            {item.id === ws.language && langSheet === "switch" ? <Ionicons name="checkmark" size={18} color={colors.accent} /> : null}
          </TouchableOpacity>
        ))}
      </Sheet>
      <Sheet visible={Boolean(moveFor)} onClose={() => setMoveFor(null)} title={`Move ${moveFor ? nameOf(moveFor) : ""} to`}>
        {folders.filter((folder) => !moveFor || (folder !== moveFor.path && !folder.startsWith(`${moveFor.path}/`))).map((folder) => (
          <TouchableOpacity key={folder || "/"} style={styles.langRow} onPress={() => { const id = moveFor.id; setMoveFor(null); apply((s) => S.moveItem(s, id, folder)); }}>
            <Ionicons name="folder-outline" size={18} color={colors.muted} /><Text style={styles.langText}>{folder || "Project root"}</Text>
          </TouchableOpacity>
        ))}
      </Sheet>
      <PromptSheet visible={Boolean(prompt)} onClose={() => setPrompt(null)} {...(prompt || {})} />
      <ConfirmSheet visible={Boolean(confirm)} onClose={() => setConfirm(null)} {...(confirm || {})} />
      <ConfirmSheet
        visible={Boolean(conflict)}
        title="Changed somewhere else"
        message={`${conflict?.message || ""}\n\nOverwrite replaces the saved version with yours. Load theirs discards your unsaved changes and shows the saved version.`}
        confirmLabel="Overwrite with mine"
        danger
        secondary={{ label: "Load theirs", onPress: resolveTakeServer }}
        onConfirm={resolveOverwrite}
        onClose={() => setConflict(null)}
      />
      <ProjectsSheet visible={projects} onClose={() => setProjects(false)} client={client} isAuthenticated={isAuthenticated} currentId={ws.projectId} onOpen={openProject} onOpenPublic={openPublic} onNew={() => setLangSheet("new")} onImport={importFiles} onDelete={deleteProject} onLeave={leaveProject} onLogin={() => { setProjects(false); onLogin(); }} />
      <ShareSheet visible={share} onClose={() => setShare(false)} client={client} ws={ws} meta={meta} onMeta={(next) => setMeta((m) => ({ ...m, ...next }))} onLeave={() => leaveProject({ _id: ws.projectId, title: ws.name }, () => {})} />
    </Screen>
  );
}

const getStyles = (colors) =>
  StyleSheet.create({
    center: { flex: 1, alignItems: "center", justifyContent: "center", gap: 8, padding: 24 },
    header: { flexDirection: "row", alignItems: "center", gap: 12, paddingHorizontal: 12, paddingVertical: 8, backgroundColor: colors.surface, borderBottomWidth: 1, borderBottomColor: colors.border },
    title: { color: colors.text, fontSize: 15, fontWeight: "800" },
    subtitle: { fontSize: 11.5, fontWeight: "600" },
    runBtn: { flexDirection: "row", alignItems: "center", gap: 5, backgroundColor: colors.accent, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 7 },
    runText: { color: colors.accentText, fontWeight: "800", fontSize: 13 },
    emptyTitle: { color: colors.text, fontSize: 16, fontWeight: "800" },
    emptyHint: { color: colors.muted, fontSize: 13, textAlign: "center" },
    chipBtn: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 16, paddingVertical: 8 },
    chipBtnText: { color: colors.text, fontWeight: "700" },
    exitFocus: { position: "absolute", top: 8, right: 8, backgroundColor: colors.surfaceSolid, borderRadius: 20, padding: 9, borderWidth: 1, borderColor: colors.border },
    busy: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: "rgba(2,6,23,0.45)" },
    busyText: { color: "#fff", fontWeight: "700" },
    toast: { position: "absolute", bottom: 10, left: 16, right: 16, backgroundColor: colors.surfaceSolid, borderColor: colors.border, borderWidth: 1, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 10 },
    toastText: { color: colors.text, fontSize: 13, lineHeight: 18 },
    statusBar: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", paddingHorizontal: 12, paddingVertical: 7, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
    statusItem: { flexDirection: "row", alignItems: "center", gap: 6, flexShrink: 1 },
    statusText: { color: colors.muted, fontSize: 12 },
    drawerLayer: { position: "absolute", top: 0, left: 0, right: 0, bottom: 0, flexDirection: "row" },
    drawer: { position: "absolute", top: 0, left: 0, bottom: 0, width: "82%", maxWidth: 360, backgroundColor: colors.bg, borderRightWidth: 1, borderRightColor: colors.border },
    drawerBackdrop: { ...StyleSheet.absoluteFillObject, backgroundColor: "rgba(2,6,23,0.5)" },
    langRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 10, paddingVertical: 12, paddingHorizontal: 4 },
    langText: { color: colors.text, fontSize: 15, fontWeight: "600" },
  });
