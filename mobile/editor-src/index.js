// Offline code editor for the Playground (CodeMirror 6), loaded inside a WebView.
// The React Native side owns the project; this page only edits text. Protocol:
//   app -> page   window.bwvEditor.<method>(args)         (called with injectJavaScript)
//   page -> app   ReactNativeWebView.postMessage(JSON)    { type: "ready" | "change" | "doc" | "cursor" | "history" }
import { closeBrackets, closeBracketsKeymap } from "@codemirror/autocomplete";
import { defaultKeymap, history, historyKeymap, indentLess, indentMore, redo, redoDepth, undo, undoDepth } from "@codemirror/commands";
import { cpp } from "@codemirror/lang-cpp";
import { css } from "@codemirror/lang-css";
import { go } from "@codemirror/lang-go";
import { html } from "@codemirror/lang-html";
import { java } from "@codemirror/lang-java";
import { javascript } from "@codemirror/lang-javascript";
import { json } from "@codemirror/lang-json";
import { markdown } from "@codemirror/lang-markdown";
import { php } from "@codemirror/lang-php";
import { python } from "@codemirror/lang-python";
import { rust } from "@codemirror/lang-rust";
import { sql } from "@codemirror/lang-sql";
import { xml } from "@codemirror/lang-xml";
import { yaml } from "@codemirror/lang-yaml";
import { HighlightStyle, StreamLanguage, bracketMatching, foldGutter, indentOnInput, indentUnit, syntaxHighlighting } from "@codemirror/language";
import { dart, csharp, kotlin, scala } from "@codemirror/legacy-modes/mode/clike";
import { haskell } from "@codemirror/legacy-modes/mode/haskell";
import { lua } from "@codemirror/legacy-modes/mode/lua";
import { perl } from "@codemirror/legacy-modes/mode/perl";
import { r } from "@codemirror/legacy-modes/mode/r";
import { ruby } from "@codemirror/legacy-modes/mode/ruby";
import { shell } from "@codemirror/legacy-modes/mode/shell";
import { swift } from "@codemirror/legacy-modes/mode/swift";
import { Compartment, EditorState } from "@codemirror/state";
import { EditorView, drawSelection, highlightActiveLine, highlightActiveLineGutter, highlightSpecialChars, keymap, lineNumbers } from "@codemirror/view";
import { tags as t } from "@lezer/highlight";

const legacy = (mode) => StreamLanguage.define(mode);
export const LANGUAGES = {
  javascript: () => javascript({ jsx: true }),
  typescript: () => javascript({ typescript: true, jsx: true }),
  html: () => html(),
  css: () => css(),
  json: () => json(),
  markdown: () => markdown(),
  xml: () => xml(),
  yaml: () => yaml(),
  python: () => python(),
  java: () => java(),
  c: () => cpp(),
  cpp: () => cpp(),
  go: () => go(),
  rust: () => rust(),
  php: () => php(),
  sql: () => sql(),
  csharp: () => legacy(csharp),
  kotlin: () => legacy(kotlin),
  scala: () => legacy(scala),
  dart: () => legacy(dart),
  ruby: () => legacy(ruby),
  swift: () => legacy(swift),
  shell: () => legacy(shell),
  lua: () => legacy(lua),
  perl: () => legacy(perl),
  haskell: () => legacy(haskell),
  r: () => legacy(r),
};
const languageExtension = (name) => (LANGUAGES[name] ? LANGUAGES[name]() : []);

// VS Code "Dark+" / "Light+" inspired colours.
const palette = (dark) =>
  dark
    ? { keyword: "#569cd6", control: "#c586c0", string: "#ce9178", number: "#b5cea8", comment: "#6a9955", fn: "#dcdcaa", type: "#4ec9b0", variable: "#9cdcfe", operator: "#d4d4d4", tag: "#569cd6", attr: "#9cdcfe", invalid: "#f44747" }
    : { keyword: "#0000ff", control: "#af00db", string: "#a31515", number: "#098658", comment: "#008000", fn: "#795e26", type: "#267f99", variable: "#001080", operator: "#000000", tag: "#800000", attr: "#e50000", invalid: "#cd3131" };

const highlight = (dark) => {
  const c = palette(dark);
  return HighlightStyle.define([
    { tag: [t.keyword, t.modifier, t.operatorKeyword], color: c.keyword },
    { tag: [t.controlKeyword, t.moduleKeyword], color: c.control },
    { tag: [t.string, t.special(t.string), t.regexp], color: c.string },
    { tag: [t.number, t.bool, t.null, t.atom], color: c.number },
    { tag: [t.comment, t.lineComment, t.blockComment, t.docComment], color: c.comment, fontStyle: "italic" },
    { tag: [t.function(t.variableName), t.function(t.propertyName), t.macroName], color: c.fn },
    { tag: [t.typeName, t.className, t.namespace, t.definition(t.typeName)], color: c.type },
    { tag: [t.variableName, t.propertyName, t.attributeName, t.labelName], color: c.variable },
    { tag: [t.operator, t.punctuation, t.separator, t.bracket], color: c.operator },
    { tag: [t.tagName, t.angleBracket], color: c.tag },
    { tag: t.attributeName, color: c.attr },
    { tag: [t.heading, t.strong], fontWeight: "bold", color: c.keyword },
    { tag: t.emphasis, fontStyle: "italic" },
    { tag: t.link, color: c.string, textDecoration: "underline" },
    { tag: t.invalid, color: c.invalid },
  ]);
};

const chrome = (dark, colors = {}) =>
  EditorView.theme(
    {
      "&": { height: "100%", backgroundColor: colors.bg || (dark ? "#1e1e1e" : "#ffffff"), color: colors.fg || (dark ? "#d4d4d4" : "#1f2328") },
      ".cm-content": { caretColor: colors.caret || (dark ? "#aeafad" : "#000000"), padding: "6px 0" },
      ".cm-cursor, .cm-dropCursor": { borderLeftColor: colors.caret || (dark ? "#aeafad" : "#000000"), borderLeftWidth: "2px" },
      "&.cm-focused > .cm-scroller > .cm-selectionLayer .cm-selectionBackground, .cm-selectionBackground, .cm-content ::selection": { backgroundColor: dark ? "#264f78" : "#add6ff" },
      ".cm-activeLine": { backgroundColor: dark ? "#ffffff0d" : "#0000000a" },
      ".cm-gutters": { backgroundColor: colors.gutter || (dark ? "#1e1e1e" : "#ffffff"), color: dark ? "#858585" : "#237893", border: "none" },
      ".cm-activeLineGutter": { backgroundColor: "transparent", color: dark ? "#c6c6c6" : "#0b216f" },
      ".cm-lineNumbers .cm-gutterElement": { padding: "0 8px 0 10px", minWidth: "28px" },
      "&.cm-focused .cm-matchingBracket": { backgroundColor: dark ? "#0064001a" : "#bad0f847", outline: dark ? "1px solid #888" : "1px solid #b9b9b9" },
      ".cm-scroller": { fontFamily: "ui-monospace, 'Roboto Mono', 'Droid Sans Mono', Menlo, Consolas, monospace", lineHeight: "1.5", overflow: "auto" },
    },
    { dark }
  );

const themeCompartment = new Compartment();
const langCompartment = new Compartment();
const readOnlyCompartment = new Compartment();
const wrapCompartment = new Compartment();
const fontCompartment = new Compartment();

const post = (message) => {
  try {
    window.ReactNativeWebView.postMessage(JSON.stringify(message));
  } catch {
    // not inside the app (tests / a plain browser)
  }
};

const settings = { dark: true, colors: {}, fontSize: 14, wrap: false, tabSize: 2 };
const themeExtensions = () => [chrome(settings.dark, settings.colors), syntaxHighlighting(highlight(settings.dark), { fallback: true })];
const fontExtension = () => EditorView.theme({ "&": { fontSize: `${settings.fontSize}px` } });

const states = new Map(); // file id -> its EditorState (so undo history and the caret survive tab switches)
let view;
let currentId = null;
let changeTimer = null;
let cursorTimer = null;

const historyInfo = (state) => ({ canUndo: undoDepth(state) > 0, canRedo: redoDepth(state) > 0 });

const flushChange = () => {
  clearTimeout(changeTimer);
  changeTimer = null;
  if (!view || currentId === null) return;
  post({ type: "change", id: currentId, doc: view.state.doc.toString(), ...historyInfo(view.state) });
};

const reportCursor = () => {
  if (!view) return;
  const head = view.state.selection.main.head;
  const line = view.state.doc.lineAt(head);
  post({ type: "cursor", id: currentId, line: line.number, col: head - line.from + 1 });
};

const makeState = (doc, lang, readOnly) =>
  EditorState.create({
    doc,
    extensions: [
      lineNumbers(),
      foldGutter(),
      highlightActiveLineGutter(),
      highlightSpecialChars(),
      history(),
      drawSelection(),
      indentOnInput(),
      bracketMatching(),
      closeBrackets(),
      highlightActiveLine(),
      indentUnit.of(" ".repeat(settings.tabSize)),
      EditorState.tabSize.of(settings.tabSize),
      keymap.of([...closeBracketsKeymap, ...defaultKeymap, ...historyKeymap]),
      EditorView.contentAttributes.of({ autocorrect: "off", autocapitalize: "off", spellcheck: "false", "data-gramm": "false" }),
      themeCompartment.of(themeExtensions()),
      langCompartment.of(languageExtension(lang)),
      readOnlyCompartment.of([EditorState.readOnly.of(Boolean(readOnly)), EditorView.editable.of(!readOnly)]),
      wrapCompartment.of(settings.wrap ? EditorView.lineWrapping : []),
      fontCompartment.of(fontExtension()),
      EditorView.updateListener.of((update) => {
        if (update.docChanged) {
          clearTimeout(changeTimer);
          changeTimer = setTimeout(flushChange, 120);
        }
        if (update.selectionSet || update.docChanged) {
          clearTimeout(cursorTimer);
          cursorTimer = setTimeout(reportCursor, 80);
        }
      }),
    ],
  });

// Re-applies a compartment to the open editor and to every parked state.
const reconfigureAll = (compartment, value) => {
  if (view) view.dispatch({ effects: compartment.reconfigure(value) });
  for (const [id, state] of states) {
    if (id !== currentId) states.set(id, state.update({ effects: compartment.reconfigure(value) }).state);
  }
};

const ensureView = () => {
  if (view) return view;
  view = new EditorView({ state: makeState("", "plaintext", false), parent: document.getElementById("editor") });
  return view;
};

window.bwvEditor = {
  // { dark, colors: { bg, fg, gutter, caret }, fontSize, wrap }
  init(options = {}) {
    Object.assign(settings, options);
    ensureView();
    reconfigureAll(themeCompartment, themeExtensions());
    reconfigureAll(fontCompartment, fontExtension());
    reconfigureAll(wrapCompartment, settings.wrap ? EditorView.lineWrapping : []);
  },
  // { id, doc, lang, readOnly, force }. Switching files keeps each file's undo history; `force` rebuilds from `doc`.
  open({ id, doc = "", lang = "plaintext", readOnly = false, force = false }) {
    ensureView();
    if (currentId !== null && currentId !== id) states.set(currentId, view.state);
    if (currentId === id) clearTimeout(changeTimer);
    let state = !force && states.get(id);
    if (!state) state = makeState(doc, lang, readOnly);
    else {
      state = state.update({ effects: [langCompartment.reconfigure(languageExtension(lang)), readOnlyCompartment.reconfigure([EditorState.readOnly.of(Boolean(readOnly)), EditorView.editable.of(!readOnly)])] }).state;
    }
    currentId = id;
    view.setState(state);
    post({ type: "opened", id, ...historyInfo(view.state) });
    reportCursor();
  },
  forget(id) {
    states.delete(id);
    if (currentId === id) currentId = null;
  },
  flush() {
    flushChange();
    post({ type: "doc", id: currentId, doc: view ? view.state.doc.toString() : "" });
  },
  insert(text) {
    if (!view || view.state.readOnly) return;
    view.dispatch(view.state.replaceSelection(text), { scrollIntoView: true, userEvent: "input" });
    view.focus();
  },
  indent() { if (view && !view.state.readOnly) { indentMore(view); view.focus(); } },
  outdent() { if (view && !view.state.readOnly) { indentLess(view); view.focus(); } },
  undo() { if (view) { undo(view); post({ type: "history", ...historyInfo(view.state) }); } },
  redo() { if (view) { redo(view); post({ type: "history", ...historyInfo(view.state) }); } },
  goToLine(n) {
    if (!view) return;
    const line = view.state.doc.line(Math.max(1, Math.min(view.state.doc.lines, Number(n) || 1)));
    view.dispatch({ selection: { anchor: line.from }, scrollIntoView: true });
    view.focus();
  },
  setTheme(options) { Object.assign(settings, options); reconfigureAll(themeCompartment, themeExtensions()); },
  setFontSize(size) { settings.fontSize = size; reconfigureAll(fontCompartment, fontExtension()); },
  setWrap(on) { settings.wrap = Boolean(on); reconfigureAll(wrapCompartment, on ? EditorView.lineWrapping : []); },
  focus() { if (view) view.focus(); },
  blur() { if (view) view.contentDOM.blur(); },
  text() { return view ? view.state.doc.toString() : ""; },
  currentId() { return currentId; },
};

window.addEventListener("DOMContentLoaded", () => {
  ensureView();
  post({ type: "ready" });
});
if (document.readyState !== "loading") {
  ensureView();
  post({ type: "ready" });
}
