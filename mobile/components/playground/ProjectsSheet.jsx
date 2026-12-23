import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Alert, FlatList, Modal, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import Screen from "../Screen.jsx";
import { EmptyState, ErrorState, LoadingState } from "../RequestStates.jsx";
import { useAppTheme } from "../../context/ThemeContext.jsx";
import { languages } from "../../lib/shared/languages.js";
import { fetchSavedProjects, ROLE_LABEL } from "../../lib/playgroundCore.js";
import { radius } from "../../constants/theme.js";

const languageLabel = (id) => languages.find((item) => item.id === id)?.label || id;
const when = (value) => (value ? new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "");

// "My projects" and "Shared with me", from the same account the website uses. Read-only list: tap a row to open it.
export default function ProjectsSheet({ visible, onClose, client, isAuthenticated, currentId, onOpen, onLogin }) {
  const { colors } = useAppTheme();
  const styles = getStyles(colors);
  const [tab, setTab] = useState("mine"); // mine | shared
  const [state, setState] = useState({ loading: false, error: "", mine: [], shared: [] });

  const load = useCallback(async () => {
    if (!isAuthenticated) return;
    setState((s) => ({ ...s, loading: true, error: "" }));
    try {
      const lists = await fetchSavedProjects(client);
      setState({ loading: false, error: "", ...lists });
    } catch (error) {
      // a 401 has already signed the app out (services/api.js): say why, since the screen resets
      if (error.status === 401) Alert.alert("Session expired", "Please log in again to see your saved projects.");
      setState((s) => ({ ...s, loading: false, error: error.message }));
    }
  }, [client, isAuthenticated]);

  // reloads every time it is opened, so a project saved a moment ago is listed
  useEffect(() => { if (visible) load(); }, [visible, load]);

  const rows = tab === "mine" ? state.mine : state.shared;
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <Screen>
        <View style={styles.header}>
          <Text style={styles.title}>Saved projects</Text>
          {isAuthenticated ? (
            <TouchableOpacity onPress={load} disabled={state.loading} hitSlop={10} accessibilityLabel="Refresh projects">
              {state.loading ? <ActivityIndicator size="small" color={colors.accent} /> : <Ionicons name="refresh" size={22} color={colors.text} />}
            </TouchableOpacity>
          ) : null}
          <TouchableOpacity onPress={onClose} hitSlop={10} accessibilityLabel="Close"><Ionicons name="close" size={24} color={colors.text} /></TouchableOpacity>
        </View>

        {!isAuthenticated ? (
          <View style={{ padding: 16, gap: 12 }}>
            <EmptyState title="Log in to see your projects" hint="Projects are saved to your BuildWithVishant account, the same one the website uses." />
            <TouchableOpacity style={styles.primary} onPress={onLogin}><Text style={styles.primaryText}>Log in</Text></TouchableOpacity>
          </View>
        ) : (
          <>
            <View style={styles.segment}>
              {[["mine", "My projects"], ["shared", "Shared with me"]].map(([id, label]) => (
                <TouchableOpacity key={id} style={[styles.seg, tab === id && styles.segActive]} onPress={() => setTab(id)}><Text style={[styles.segText, tab === id && styles.segTextActive]}>{label}</Text></TouchableOpacity>
              ))}
            </View>
            {state.loading && !rows.length ? (
              <LoadingState label="Loading projects..." />
            ) : state.error ? (
              <ErrorState message={state.error} onRetry={load} />
            ) : (
              <FlatList
                data={rows}
                keyExtractor={(item) => item._id}
                contentContainerStyle={{ padding: 16, paddingTop: 10 }}
                refreshing={state.loading}
                onRefresh={load}
                ListEmptyComponent={<EmptyState title={tab === "mine" ? "No saved projects yet" : "Nothing shared with you yet"} hint={tab === "mine" ? "Write some code and tap Save." : "When someone gives you access, their project shows up here."} />}
                renderItem={({ item }) => (
                  <TouchableOpacity style={[styles.row, currentId === item._id && { borderColor: colors.accent }]} onPress={() => onOpen(item._id)} accessibilityLabel={`Open ${item.title}`}>
                    <Text style={styles.rowTitle} numberOfLines={1}>{item.title}</Text>
                    <View style={styles.meta}>
                      <Text style={styles.muted}>{languageLabel(item.language)}</Text>
                      {item.updatedAt ? <Text style={styles.muted}>· Updated {when(item.updatedAt)}</Text> : null}
                      {item.visibility === "public" ? <Text style={styles.badge}>PUBLIC</Text> : null}
                      {tab === "shared" ? <Text style={styles.badge}>{(ROLE_LABEL[item.myRole] || String(item.myRole)).toUpperCase()}</Text> : null}
                    </View>
                  </TouchableOpacity>
                )}
              />
            )}
          </>
        )}
      </Screen>
    </Modal>
  );
}

const getStyles = (colors) =>
  StyleSheet.create({
    header: { flexDirection: "row", alignItems: "center", gap: 18, padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
    title: { flex: 1, color: colors.text, fontSize: 18, fontWeight: "800" },
    primary: { alignSelf: "center", backgroundColor: colors.accent, borderRadius: radius.pill, paddingHorizontal: 20, paddingVertical: 10 },
    primaryText: { color: colors.accentText, fontWeight: "800", fontSize: 13 },
    segment: { flexDirection: "row", marginHorizontal: 16, marginTop: 12, padding: 4, borderRadius: radius.pill, backgroundColor: colors.surfaceSolid, borderWidth: 1, borderColor: colors.border },
    seg: { flex: 1, alignItems: "center", paddingVertical: 7, borderRadius: radius.pill },
    segActive: { backgroundColor: colors.accent },
    segText: { color: colors.muted, fontWeight: "700", fontSize: 12.5 },
    segTextActive: { color: colors.accentText },
    row: { gap: 3, backgroundColor: colors.surfaceSolid, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 14, marginBottom: 8 },
    rowTitle: { color: colors.text, fontWeight: "700", fontSize: 14.5 },
    meta: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
    muted: { color: colors.muted, fontSize: 12.5, lineHeight: 18 },
    badge: { color: colors.accent, fontSize: 10, fontWeight: "800", borderWidth: 1, borderColor: colors.accent, borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1 },
  });
