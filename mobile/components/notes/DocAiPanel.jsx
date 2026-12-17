import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useAppTheme } from "../../context/ThemeContext.jsx";
import * as docs from "../../services/documents.js";
import { radius } from "../../constants/theme.js";

// Study assistant for one community note. The app only sends a question plus a page number or a short selected
// passage; the server checks that you may read the note and looks up the relevant text itself.
const CITATION_SPLIT = /(\[p\.?\s*\d+(?:\s*[,-]\s*\d+)*\])/i;
const CITATION_ONE = /^\[p\.?\s*(\d+)(?:\s*[,-]\s*\d+)*\]$/i;

function Reply({ text, onCite, colors }) {
  return (
    <Text style={{ color: colors.text, fontSize: 14, lineHeight: 21 }} selectable>
      {text.split(CITATION_SPLIT).map((part, index) => {
        const match = CITATION_ONE.exec(part);
        return match ? (
          <Text key={index} onPress={() => onCite(Number(match[1]))} style={{ color: colors.accent, fontWeight: "800" }}>{part.replace(/[[\]]/g, "")}</Text>
        ) : (
          <Text key={index}>{part}</Text>
        );
      })}
    </Text>
  );
}

export default function DocAiPanel({ visible, onClose, slug, hasCode, hasText, currentPage, selection, isAuthenticated, onCite }) {
  const router = useRouter();
  const { colors } = useAppTheme();
  const styles = getStyles(colors);
  const [question, setQuestion] = useState("");
  const [state, setState] = useState({ loading: false, reply: "", error: "", remaining: null });

  const run = async (body) => {
    setState((s) => ({ ...s, loading: true, error: "" }));
    try {
      const data = await docs.ask(slug, body);
      setState({ loading: false, reply: data.reply, error: "", remaining: data.remaining ?? null });
    } catch (error) {
      setState((s) => ({ ...s, loading: false, error: error.message }));
    }
  };

  const actions = [
    hasText && { label: "Summarize", body: { action: "summarize" } },
    hasText && { label: "Practice questions", body: { action: "practice" } },
    hasText && { label: `Explain page ${currentPage}`, body: { action: "explain_page", page: currentPage } },
    hasText && selection?.text && { label: "Explain selection", body: { action: "explain_page", page: selection.page || currentPage, selection: selection.text } },
    hasCode && { label: "Explain code", body: { action: "explain_code" } },
  ].filter(Boolean);

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.backdrop}>
        <View style={styles.sheet}>
          <View style={styles.sheetHeader}>
            <Text style={styles.sheetTitle}>Study assistant</Text>
            <TouchableOpacity onPress={onClose} accessibilityLabel="Close"><Ionicons name="close" size={22} color={colors.text} /></TouchableOpacity>
          </View>

          {!isAuthenticated ? (
            <View style={{ gap: 12 }}>
              <Text style={styles.note}>Log in to use the study assistant on this note.</Text>
              <TouchableOpacity style={styles.primary} onPress={() => { onClose(); router.push("/login"); }}><Text style={styles.primaryText}>Log in</Text></TouchableOpacity>
            </View>
          ) : !hasText && !hasCode ? (
            <Text style={styles.note}>This PDF has no selectable text (it may be scanned), so the assistant cannot read it.</Text>
          ) : (
            <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12 }}>
              <View style={styles.actions}>
                {actions.map((action) => (
                  <TouchableOpacity key={action.label} style={[styles.pill, state.loading && { opacity: 0.5 }]} disabled={state.loading} onPress={() => run(action.body)}>
                    <Text style={styles.pillText}>{action.label}</Text>
                  </TouchableOpacity>
                ))}
              </View>
              {hasText && (
                <View style={styles.inputRow}>
                  <TextInput value={question} onChangeText={setQuestion} placeholder="Ask about this note..." placeholderTextColor={colors.muted} style={styles.input} maxLength={1000} editable={!state.loading} multiline />
                  <TouchableOpacity style={[styles.send, (state.loading || question.trim().length < 3) && { opacity: 0.5 }]} disabled={state.loading || question.trim().length < 3} onPress={() => run({ action: "ask", question: question.trim() })} accessibilityLabel="Ask">
                    {state.loading ? <ActivityIndicator color={colors.accentText} /> : <Ionicons name="sparkles" size={18} color={colors.accentText} />}
                  </TouchableOpacity>
                </View>
              )}
              {state.loading ? <Text style={styles.note}>Reading the relevant pages...</Text> : null}
              {state.error ? <Text style={[styles.note, { color: colors.danger }]}>{state.error}</Text> : null}
              {state.reply ? <Reply text={state.reply} colors={colors} onCite={(n) => { onClose(); onCite(n); }} /> : null}
              <Text style={styles.note}>AI can make mistakes. Page links point only to pages the assistant was given.{state.remaining !== null ? ` ${state.remaining} requests left today.` : ""}</Text>
            </ScrollView>
          )}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const getStyles = (colors) =>
  StyleSheet.create({
    backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(2,6,23,0.55)" },
    sheet: { maxHeight: "80%", backgroundColor: colors.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, gap: 12, borderWidth: 1, borderColor: colors.border },
    sheetHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    sheetTitle: { color: colors.text, fontSize: 16, fontWeight: "800" },
    note: { color: colors.muted, fontSize: 12.5, lineHeight: 18 },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    pill: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 7, backgroundColor: colors.surfaceSolid },
    pillText: { color: colors.text, fontSize: 12.5, fontWeight: "700" },
    inputRow: { flexDirection: "row", gap: 8, alignItems: "flex-end" },
    input: { flex: 1, maxHeight: 100, color: colors.text, backgroundColor: colors.surfaceSolid, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 10 },
    send: { width: 42, height: 42, borderRadius: 21, alignItems: "center", justifyContent: "center", backgroundColor: colors.accent },
    primary: { backgroundColor: colors.accent, borderRadius: radius.pill, paddingVertical: 11, alignItems: "center" },
    primaryText: { color: colors.accentText, fontWeight: "800" },
  });
