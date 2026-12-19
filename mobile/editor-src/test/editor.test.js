// Runs the REAL generated editor page in jsdom and drives it through the same API the app uses
// (window.bwvEditor.*), checking the messages it posts back. jsdom has no layout engine, so this proves the
// protocol, per-file state, language loading and read-only handling, not pixels.
import assert from "node:assert/strict";
import { test } from "node:test";
import { JSDOM } from "jsdom";
import { EDITOR_HTML } from "../../lib/editorHtml.generated.js";

const boot = () => {
  const messages = [];
  const dom = new JSDOM(EDITOR_HTML, {
    runScripts: "dangerously",
    pretendToBeVisual: true,
    beforeParse(window) {
      window.ReactNativeWebView = { postMessage: (text) => messages.push(JSON.parse(text)) };
      const rect = { top: 0, left: 0, right: 0, bottom: 0, width: 0, height: 0, x: 0, y: 0 };
      window.Range.prototype.getClientRects = () => [];
      window.Range.prototype.getBoundingClientRect = () => rect;
      window.Element.prototype.getClientRects = () => [];
      window.HTMLElement.prototype.scrollIntoView = () => {};
    },
  });
  return { window: dom.window, messages, editor: () => dom.window.bwvEditor };
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

test("the page starts and tells the app it is ready", async () => {
  const { messages, editor } = boot();
  await wait(50); // DOMContentLoaded fires after the inline script ran
  assert.ok(messages.some((m) => m.type === "ready"));
  assert.equal(typeof editor().open, "function");
});

test("opening a file shows its text, and typing is reported back (debounced) with undo state", async () => {
  const { messages, editor, window } = boot();
  editor().init({ dark: true, fontSize: 14, wrap: false });
  editor().open({ id: "f1", doc: "print('hi')\n", lang: "python" });
  assert.equal(editor().text(), "print('hi')\n");
  assert.ok(window.document.querySelector(".cm-content"));
  editor().insert("x = 1\n");
  await wait(250);
  const change = messages.filter((m) => m.type === "change").pop();
  assert.equal(change.id, "f1");
  assert.match(change.doc, /x = 1/);
  assert.equal(change.canUndo, true);
});

test("each file keeps its own text and undo history when switching tabs", async () => {
  const { messages, editor } = boot();
  editor().open({ id: "a", doc: "AAA", lang: "javascript" });
  editor().insert("1");
  editor().open({ id: "b", doc: "BBB", lang: "css" });
  assert.equal(editor().text(), "BBB");
  editor().open({ id: "a", doc: "ignored: state already exists", lang: "javascript" });
  assert.match(editor().text(), /1/);
  assert.match(editor().text(), /AAA/);
  assert.ok(!editor().text().includes("ignored"));
  editor().undo();
  assert.equal(editor().text(), "AAA");
  assert.equal(messages.filter((m) => m.type === "opened").length, 3);
});

test("force reopens a file from new text (used after a newer server copy is loaded)", () => {
  const { editor } = boot();
  editor().open({ id: "a", doc: "old", lang: "python" });
  editor().open({ id: "a", doc: "from the server", lang: "python", force: true });
  assert.equal(editor().text(), "from the server");
});

test("flush returns the current text immediately", () => {
  const { messages, editor } = boot();
  editor().open({ id: "a", doc: "", lang: "c" });
  editor().insert("int main(){}");
  editor().flush();
  const doc = messages.filter((m) => m.type === "doc").pop();
  assert.deepEqual({ id: doc.id, doc: doc.doc }, { id: "a", doc: "int main(){}" });
});

test("read-only files cannot be changed", () => {
  const { editor } = boot();
  editor().open({ id: "r", doc: "locked", lang: "java", readOnly: true });
  editor().insert("hack");
  editor().indent();
  assert.equal(editor().text(), "locked");
});

test("every language the Playground offers loads without error", () => {
  const { editor } = boot();
  const names = ["javascript", "typescript", "html", "css", "json", "markdown", "xml", "yaml", "python", "java", "c", "cpp", "go", "rust", "php", "sql", "csharp", "kotlin", "scala", "dart", "ruby", "swift", "shell", "lua", "perl", "haskell", "r", "plaintext", "unknown-language"];
  names.forEach((lang, index) => editor().open({ id: `l${index}`, doc: "x", lang }));
  assert.equal(editor().currentId(), `l${names.length - 1}`);
});

test("theme, font size and wrapping can change while a file is open", () => {
  const { editor, window } = boot();
  editor().open({ id: "a", doc: "x", lang: "python" });
  editor().setTheme({ dark: false, colors: { bg: "#ffffff", fg: "#111111" } });
  editor().setFontSize(18);
  editor().setWrap(true);
  assert.ok(window.document.querySelector(".cm-editor"));
  assert.equal(editor().text(), "x");
});
