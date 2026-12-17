import { useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useAppTheme } from "../../context/ThemeContext.jsx";
import * as docs from "../../services/documents.js";
import { radius } from "../../constants/theme.js";

// Same reasons the website offers (the server validates them).
const REASONS = [
  ["copyright", "Copyright or I own this content"],
  ["inappropriate", "Inappropriate or harmful content"],
  ["spam", "Spam or advertising"],
  ["wrong_information", "Wrong or misleading information"],
  ["other", "Something else"],
];

export default function ReportSheet({ visible, slug, onClose }) {
  const { colors } = useAppTheme();
  const styles = getStyles(colors);
  const [reason, setReason] = useState("copyright");
  const [details, setDetails] = useState("");
  const [state, setState] = useState({ busy: false, message: "", error: "" });

  const close = () => { setState({ busy: false, message: "", error: "" }); setDetails(""); onClose(); };
  const send = async () => {
    setState({ busy: true, message: "", error: "" });
    try {
      const data = await docs.report(slug, { reason, details });
      setState({ busy: false, message: data.message, error: "" });
    } catch (error) {
      setState({ busy: false, message: "", error: error.message });
    }
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={close}>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.backdrop}>
        <View style={styles.sheet}>
          <Text style={styles.title}>Report this note</Text>
          {state.message ? (
            <Text style={styles.text}>{state.message}</Text>
          ) : (
            <>
              {REASONS.map(([id, label]) => (
                <TouchableOpacity key={id} style={styles.option} onPress={() => setReason(id)}>
                  <View style={[styles.radio, reason === id && { borderColor: colors.accent, backgroundColor: colors.accent }]} />
                  <Text style={styles.text}>{label}</Text>
                </TouchableOpacity>
              ))}
              <TextInput value={details} onChangeText={setDetails} placeholder="Details (optional)" placeholderTextColor={colors.muted} style={styles.input} multiline maxLength={1000} />
              {state.error ? <Text style={{ color: colors.danger, fontSize: 13 }}>{state.error}</Text> : null}
            </>
          )}
          <View style={styles.row}>
            <TouchableOpacity style={styles.ghost} onPress={close}><Text style={styles.ghostText}>{state.message ? "Done" : "Cancel"}</Text></TouchableOpacity>
            {!state.message && (
              <TouchableOpacity style={styles.primary} onPress={send} disabled={state.busy}>
                {state.busy ? <ActivityIndicator color={colors.accentText} /> : <Text style={styles.primaryText}>Send report</Text>}
              </TouchableOpacity>
            )}
          </View>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

const getStyles = (colors) =>
  StyleSheet.create({
    backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(2,6,23,0.55)" },
    sheet: { backgroundColor: colors.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, gap: 10, borderWidth: 1, borderColor: colors.border },
    title: { color: colors.text, fontSize: 16, fontWeight: "800" },
    text: { color: colors.text, fontSize: 14, flexShrink: 1 },
    option: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 6 },
    radio: { width: 18, height: 18, borderRadius: 9, borderWidth: 2, borderColor: colors.muted },
    input: { minHeight: 70, color: colors.text, backgroundColor: colors.surfaceSolid, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 10, textAlignVertical: "top" },
    row: { flexDirection: "row", justifyContent: "flex-end", gap: 10, marginTop: 4 },
    ghost: { paddingHorizontal: 16, paddingVertical: 10 },
    ghostText: { color: colors.muted, fontWeight: "700" },
    primary: { backgroundColor: colors.accent, borderRadius: radius.pill, paddingHorizontal: 18, paddingVertical: 10, minWidth: 110, alignItems: "center" },
    primaryText: { color: colors.accentText, fontWeight: "800" },
  });
