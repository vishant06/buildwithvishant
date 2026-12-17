import { Ionicons } from "@expo/vector-icons";
import * as WebBrowser from "expo-web-browser";
import { useCallback, useEffect, useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { EmptyState, ErrorState, LoadingState } from "../components/RequestStates.jsx";
import Screen from "../components/Screen.jsx";
import { useAppTheme } from "../context/ThemeContext.jsx";
import { latestResume } from "../services/resume.js";
import { radius } from "../constants/theme.js";

export default function Resume() {
  const { colors } = useAppTheme();
  const styles = getStyles(colors);
  const [resume, setResume] = useState(null);
  const [status, setStatus] = useState("loading");

  const load = useCallback(async () => {
    setStatus("loading");
    try {
      setResume(await latestResume());
      setStatus("idle");
    } catch (error) {
      setStatus(error.status === 404 ? "empty" : "error");
    }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (status === "loading") return <Screen><LoadingState label="Loading resume..." /></Screen>;
  if (status === "error") return <Screen><ErrorState onRetry={load} /></Screen>;
  if (status === "empty") return <Screen><EmptyState title="Resume not uploaded yet" hint="Check back soon." /></Screen>;

  const updated = resume.uploadedAt ? new Date(resume.uploadedAt).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : "";

  return (
    <Screen>
      <View style={styles.wrap}>
        <View style={styles.card}>
          <Ionicons name="document-text" size={44} color={colors.accent} />
          <Text style={styles.title}>Vishant's Resume</Text>
          {updated ? <Text style={styles.muted}>Last updated {updated}</Text> : null}
          <TouchableOpacity style={styles.button} onPress={() => WebBrowser.openBrowserAsync(resume.fileUrl)}>
            <Ionicons name="open-outline" size={16} color={colors.accentText} />
            <Text style={styles.buttonText}>Open resume</Text>
          </TouchableOpacity>
        </View>
      </View>
    </Screen>
  );
}

const getStyles = (colors) =>
  StyleSheet.create({
    wrap: { flex: 1, padding: 16, justifyContent: "center" },
    card: { alignItems: "center", gap: 10, backgroundColor: colors.surfaceSolid, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, padding: 28 },
    title: { color: colors.text, fontSize: 18, fontWeight: "800" },
    muted: { color: colors.muted, fontSize: 13 },
    button: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: colors.accent, paddingHorizontal: 18, paddingVertical: 11, borderRadius: radius.pill, marginTop: 8 },
    buttonText: { color: colors.accentText, fontWeight: "800" },
  });
