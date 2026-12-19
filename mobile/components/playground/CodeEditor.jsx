import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from "react";
import { StyleSheet, View } from "react-native";
import { WebView } from "react-native-webview";
import { EDITOR_HTML } from "../../lib/editorHtml.generated.js";

// The code editor: CodeMirror 6 running offline inside a WebView (syntax highlighting, line numbers, auto-indent,
// bracket matching, per-file undo history). The app owns the project; this component only edits one file at a time.
//   file: { id, content, lang, readOnly, rev }   - `rev` changes when the app replaced the text (e.g. a newer server copy)
export default forwardRef(function CodeEditor({ file, dark, colors, fontSize = 14, wrap = false, onChange, onHistory, onCursor, style }, ref) {
  const web = useRef(null);
  const ready = useRef(false);
  const waiting = useRef([]);
  const fileRef = useRef(file);
  fileRef.current = file;
  const handlers = useRef({});
  handlers.current = { onChange, onHistory, onCursor };

  const run = useCallback((script) => web.current?.injectJavaScript(`${script};true;`), []);
  const call = useCallback((method, ...args) => run(`window.bwvEditor.${method}(${args.map((a) => JSON.stringify(a)).join(",")})`), [run]);

  const openCurrent = useCallback((force) => {
    const current = fileRef.current;
    if (!current) return;
    call("open", { id: current.id, doc: current.content, lang: current.lang, readOnly: Boolean(current.readOnly), force });
  }, [call]);

  const settings = useRef({});
  settings.current = { dark, colors, fontSize, wrap };

  // Open the file when it changes. `rev` forces a rebuild from the app's text.
  const lastRev = useRef(null);
  useEffect(() => {
    if (!ready.current || !file) return;
    const force = lastRev.current !== null && lastRev.current !== file.rev;
    lastRev.current = file.rev;
    openCurrent(force);
  }, [file?.id, file?.rev, file?.lang, file?.readOnly]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => { if (ready.current) call("setTheme", { dark, colors }); }, [dark, colors?.bg, colors?.fg, call]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (ready.current) call("setFontSize", fontSize); }, [fontSize, call]);
  useEffect(() => { if (ready.current) call("setWrap", wrap); }, [wrap, call]);

  useImperativeHandle(ref, () => ({
    insert: (text) => call("insert", text),
    indent: () => call("indent"),
    outdent: () => call("outdent"),
    undo: () => call("undo"),
    redo: () => call("redo"),
    focus: () => call("focus"),
    blur: () => call("blur"),
    goToLine: (n) => call("goToLine", n),
    forget: (id) => call("forget", id),
    // Asks the page for the exact current text (typing is reported after a short pause), so Save / Run never miss the last keystrokes.
    flush: () =>
      new Promise((resolve) => {
        if (!ready.current) return resolve(null);
        const timer = setTimeout(() => { waiting.current = waiting.current.filter((item) => item !== entry); resolve(null); }, 1200);
        const entry = (message) => { clearTimeout(timer); resolve(message); };
        waiting.current.push(entry);
        call("flush");
      }),
  }), [call]);

  const onMessage = (event) => {
    let message;
    try { message = JSON.parse(event.nativeEvent.data); } catch { return; }
    if (message.type === "ready") {
      ready.current = true;
      const s = settings.current;
      call("init", { dark: s.dark, colors: s.colors, fontSize: s.fontSize, wrap: s.wrap });
      lastRev.current = fileRef.current?.rev ?? null;
      openCurrent(false);
    } else if (message.type === "change") {
      handlers.current.onChange?.(message.id, message.doc);
      handlers.current.onHistory?.({ canUndo: message.canUndo, canRedo: message.canRedo });
    } else if (message.type === "doc") {
      const pending = waiting.current.shift();
      if (pending) pending(message);
    } else if (message.type === "history" || message.type === "opened") {
      handlers.current.onHistory?.({ canUndo: message.canUndo, canRedo: message.canRedo });
    } else if (message.type === "cursor") {
      handlers.current.onCursor?.({ line: message.line, col: message.col });
    }
  };

  return (
    <View style={[styles.wrap, { backgroundColor: colors?.bg }, style]}>
      <WebView
        ref={web}
        source={{ html: EDITOR_HTML }}
        originWhitelist={["*"]}
        javaScriptEnabled
        onMessage={onMessage}
        keyboardDisplayRequiresUserAction={false}
        hideKeyboardAccessoryView
        textZoom={100}
        overScrollMode="never"
        scrollEnabled={false}
        setSupportMultipleWindows={false}
        allowFileAccess={false}
        style={{ flex: 1, backgroundColor: colors?.bg }}
      />
    </View>
  );
});

const styles = StyleSheet.create({ wrap: { flex: 1, overflow: "hidden" } });
