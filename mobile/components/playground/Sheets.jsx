import { Ionicons } from "@expo/vector-icons";
import { useEffect, useState } from "react";
import { ActivityIndicator, KeyboardAvoidingView, Modal, Platform, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { useAppTheme } from "../../context/ThemeContext.jsx";
import { radius } from "../../constants/theme.js";

// Bottom sheet used by every Playground dialog.
export function Sheet({ visible, onClose, title, children, scroll = true, maxHeight = "82%" }) {
  const { colors } = useAppTheme();
  const styles = getStyles(colors);
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose} statusBarTranslucent>
      <KeyboardAvoidingView behavior={Platform.OS === "ios" ? "padding" : undefined} style={styles.backdrop}>
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={onClose} accessibilityLabel="Close" />
        <View style={[styles.sheet, { maxHeight }]}>
          <View style={styles.header}>
            <Text style={styles.title} numberOfLines={1}>{title}</Text>
            <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Close"><Ionicons name="close" size={22} color={colors.text} /></TouchableOpacity>
          </View>
          {scroll ? <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ gap: 12, paddingBottom: 8 }}>{children}</ScrollView> : children}
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );
}

// One line of text (new file name, rename, project name ...). `onSubmit` may throw: the message is shown under the box.
export function PromptSheet({ visible, title, label, initial = "", placeholder, confirmLabel = "OK", onSubmit, onClose }) {
  const { colors } = useAppTheme();
  const styles = getStyles(colors);
  const [value, setValue] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  useEffect(() => { if (visible) { setValue(initial); setError(""); setBusy(false); } }, [visible, initial]);

  const submit = async () => {
    setBusy(true);
    setError("");
    try {
      await onSubmit(value);
    } catch (e) {
      setError(e.message || "Something went wrong.");
    } finally {
      setBusy(false);
    }
  };
  return (
    <Sheet visible={visible} onClose={onClose} title={title} scroll={false}>
      <View style={{ gap: 10 }}>
        {label ? <Text style={styles.muted}>{label}</Text> : null}
        <TextInput value={value} onChangeText={setValue} autoFocus autoCapitalize="none" autoCorrect={false} placeholder={placeholder} placeholderTextColor={colors.muted} style={styles.input} onSubmitEditing={submit} returnKeyType="done" selectTextOnFocus maxLength={240} />
        {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}
        <View style={styles.row}>
          <TouchableOpacity style={styles.ghost} onPress={onClose}><Text style={styles.ghostText}>Cancel</Text></TouchableOpacity>
          <TouchableOpacity style={[styles.primary, busy && { opacity: 0.6 }]} onPress={submit} disabled={busy}>{busy ? <ActivityIndicator color={colors.accentText} /> : <Text style={styles.primaryText}>{confirmLabel}</Text>}</TouchableOpacity>
        </View>
      </View>
    </Sheet>
  );
}

export function ConfirmSheet({ visible, title, message, confirmLabel = "OK", danger = false, secondary, onConfirm, onClose }) {
  const { colors } = useAppTheme();
  const styles = getStyles(colors);
  return (
    <Sheet visible={visible} onClose={onClose} title={title} scroll={false}>
      <View style={{ gap: 12 }}>
        <Text style={styles.body}>{message}</Text>
        <View style={styles.row}>
          <TouchableOpacity style={styles.ghost} onPress={onClose}><Text style={styles.ghostText}>Cancel</Text></TouchableOpacity>
          {secondary ? <TouchableOpacity style={styles.ghost} onPress={secondary.onPress}><Text style={[styles.ghostText, { color: colors.accent }]}>{secondary.label}</Text></TouchableOpacity> : null}
          <TouchableOpacity style={[styles.primary, danger && { backgroundColor: colors.danger }]} onPress={onConfirm}><Text style={[styles.primaryText, danger && { color: "#fff" }]}>{confirmLabel}</Text></TouchableOpacity>
        </View>
      </View>
    </Sheet>
  );
}

// actions: [{ label, icon, onPress, danger, disabled, hint }]
export function ActionSheet({ visible, title, actions, onClose }) {
  const { colors } = useAppTheme();
  const styles = getStyles(colors);
  return (
    <Sheet visible={visible} onClose={onClose} title={title}>
      {actions.filter(Boolean).map((action) => (
        <TouchableOpacity key={action.label} style={[styles.action, action.disabled && { opacity: 0.4 }]} disabled={action.disabled} onPress={() => { onClose(); action.onPress(); }} accessibilityLabel={action.label}>
          {action.icon ? <Ionicons name={action.icon} size={19} color={action.danger ? colors.danger : colors.text} /> : null}
          <View style={{ flex: 1 }}>
            <Text style={[styles.actionText, action.danger && { color: colors.danger }]}>{action.label}</Text>
            {action.hint ? <Text style={styles.muted}>{action.hint}</Text> : null}
          </View>
        </TouchableOpacity>
      ))}
    </Sheet>
  );
}

const getStyles = (colors) =>
  StyleSheet.create({
    backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(2,6,23,0.55)" },
    sheet: { backgroundColor: colors.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, gap: 12, borderWidth: 1, borderColor: colors.border },
    header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", gap: 12 },
    title: { flex: 1, color: colors.text, fontSize: 16, fontWeight: "800" },
    muted: { color: colors.muted, fontSize: 12.5, lineHeight: 18 },
    body: { color: colors.text, fontSize: 14, lineHeight: 21 },
    input: { color: colors.text, backgroundColor: colors.surfaceSolid, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 11, fontSize: 15 },
    error: { color: colors.danger, fontSize: 13 },
    row: { flexDirection: "row", justifyContent: "flex-end", gap: 8, flexWrap: "wrap" },
    ghost: { paddingHorizontal: 14, paddingVertical: 10 },
    ghostText: { color: colors.muted, fontWeight: "700" },
    primary: { backgroundColor: colors.accent, borderRadius: radius.pill, paddingHorizontal: 20, paddingVertical: 10, minWidth: 90, alignItems: "center" },
    primaryText: { color: colors.accentText, fontWeight: "800" },
    action: { flexDirection: "row", alignItems: "center", gap: 14, paddingVertical: 11, paddingHorizontal: 4 },
    actionText: { color: colors.text, fontSize: 15, fontWeight: "600" },
  });
