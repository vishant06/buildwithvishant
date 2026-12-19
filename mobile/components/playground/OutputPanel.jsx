import { Ionicons } from "@expo/vector-icons";
import { useRef } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { WebView } from "react-native-webview";
import { useAppTheme } from "../../context/ThemeContext.jsx";

// Forwards console.* and errors from the preview page (see lib/shared/preview.js, which posts them to window).
const BRIDGE = `window.addEventListener('message',function(e){var d=e.data;if(d&&d.source==='vk-playground'){window.ReactNativeWebView.postMessage(JSON.stringify(d));}});true;`;

export default function OutputPanel({ isWeb, tab, onTab, lines, status, running, stdin, onStdin, previewHtml, previewKey, onPreviewLine, onClear, onCollapse }) {
  const { colors } = useAppTheme();
  const styles = getStyles(colors);
  const scroller = useRef(null);
  const tabs = isWeb ? ["output", "preview"] : ["output", "input"];
  const label = { output: "Output", input: "Input", preview: "Preview" };

  return (
    <View style={styles.panel}>
      <View style={styles.header}>
        <View style={styles.tabs}>
          {tabs.map((id) => (
            <TouchableOpacity key={id} onPress={() => onTab(id)} style={[styles.tab, tab === id && styles.tabActive]}>
              <Text style={[styles.tabText, tab === id && styles.tabTextActive]}>{label[id]}</Text>
            </TouchableOpacity>
          ))}
        </View>
        <View style={styles.right}>
          {running ? <ActivityIndicator size="small" color={colors.accent} /> : status ? <Text style={[styles.status, /^(Success|Preview)/.test(status) ? { color: colors.success } : { color: colors.danger }]} numberOfLines={1}>{status}</Text> : null}
          <TouchableOpacity onPress={onClear} hitSlop={8} accessibilityLabel="Clear output"><Ionicons name="trash-outline" size={17} color={colors.muted} /></TouchableOpacity>
          <TouchableOpacity onPress={onCollapse} hitSlop={8} accessibilityLabel="Hide panel"><Ionicons name="chevron-down" size={19} color={colors.muted} /></TouchableOpacity>
        </View>
      </View>

      {tab === "output" && (
        <ScrollView ref={scroller} style={styles.body} contentContainerStyle={{ padding: 10 }} onContentSizeChange={() => scroller.current?.scrollToEnd({ animated: false })}>
          {lines.length === 0 ? <Text style={styles.hint}>{isWeb ? "Press Run to refresh the preview. console.log output appears here." : "Press Run to execute the project."}</Text> : null}
          {lines.map((line, index) => <Text key={index} selectable style={[styles.line, styles[line.type] || styles.log]}>{line.text}</Text>)}
        </ScrollView>
      )}
      {tab === "input" && !isWeb && (
        <TextInput value={stdin} onChangeText={onStdin} multiline placeholder="Standard input for your program (optional)..." placeholderTextColor={colors.muted} style={[styles.body, styles.stdin]} autoCapitalize="none" autoCorrect={false} />
      )}
      {tab === "preview" && isWeb && (
        <View style={[styles.body, { backgroundColor: "#fff" }]}>
          {previewHtml ? (
            <WebView
              key={previewKey}
              originWhitelist={["*"]}
              source={{ html: previewHtml }}
              injectedJavaScriptBeforeContentLoaded={BRIDGE}
              onMessage={(event) => {
                try {
                  const data = JSON.parse(event.nativeEvent.data);
                  if (data?.source === "vk-playground") onPreviewLine({ type: data.type === "error" ? "error" : data.type === "warn" ? "warn" : "log", text: data.text });
                } catch { /* not ours */ }
              }}
              setSupportMultipleWindows={false}
              allowFileAccess={false}
              mixedContentMode="never"
              style={{ flex: 1, backgroundColor: "#fff" }}
            />
          ) : <Text style={[styles.hint, { color: "#64748b", padding: 12 }]}>Press Run to render the page.</Text>}
        </View>
      )}
    </View>
  );
}

const getStyles = (colors) => {
  const dark = colors.mode === "dark";
  return StyleSheet.create({
    panel: { height: 230, backgroundColor: dark ? "#0b1220" : "#0f172a", borderTopWidth: 1, borderTopColor: colors.border },
    header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 10, backgroundColor: dark ? "#111b2e" : "#1e293b" },
    tabs: { flexDirection: "row" },
    tab: { paddingHorizontal: 12, paddingVertical: 9, borderBottomWidth: 2, borderBottomColor: "transparent" },
    tabActive: { borderBottomColor: colors.accent },
    tabText: { color: "#94a3b8", fontSize: 12, fontWeight: "800", textTransform: "uppercase" },
    tabTextActive: { color: "#f8fafc" },
    right: { flexDirection: "row", alignItems: "center", gap: 14, flexShrink: 1 },
    status: { fontSize: 12, fontWeight: "700", flexShrink: 1, maxWidth: 160 },
    body: { flex: 1 },
    hint: { color: "#94a3b8", fontSize: 13 },
    line: { fontFamily: "monospace", fontSize: 12.5, lineHeight: 18, marginBottom: 2 },
    log: { color: "#e2e8f0" },
    info: { color: "#94a3b8" },
    success: { color: "#4ade80" },
    error: { color: "#fb7185" },
    warn: { color: "#fbbf24" },
    stdin: { color: "#e2e8f0", fontFamily: "monospace", fontSize: 13, padding: 12, textAlignVertical: "top" },
  });
};
