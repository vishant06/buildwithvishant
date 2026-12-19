import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, FlatList, Modal, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import Screen from "../Screen.jsx";
import { EmptyState } from "../RequestStates.jsx";
import { useAppTheme } from "../../context/ThemeContext.jsx";
import { languages } from "../../lib/shared/languages.js";
import { ROLE_LABEL } from "../../lib/playgroundCore.js";
import { radius } from "../../constants/theme.js";

const languageLabel = (id) => languages.find((item) => item.id === id)?.label || id;
const when = (value) => (value ? new Date(value).toLocaleDateString(undefined, { month: "short", day: "numeric", year: "numeric" }) : "");

// "My projects", "Shared with me" and "Open a public link". Everything comes from the same account the website uses.
export default function ProjectsSheet({ visible, onClose, client, isAuthenticated, currentId, onOpen, onOpenPublic, onNew, onImport, onDelete, onLeave, onLogin }) {
  const { colors } = useAppTheme();
  const styles = getStyles(colors);
  const [tab, setTab] = useState("mine"); // mine | shared | link
  const [state, setState] = useState({ loading: false, error: "", mine: [], shared: [] });
  const [link, setLink] = useState("");
  const [linkError, setLinkError] = useState("");
  const [opening, setOpening] = useState(false);

  const load = useCallback(async () => {
    if (!isAuthenticated) return setState({ loading: false, error: "", mine: [], shared: [] });
    setState((s) => ({ ...s, loading: true, error: "" }));
    try {
      const [mine, shared] = await Promise.all([client.myProjects(), client.sharedWithMe()]);
      setState({ loading: false, error: "", mine, shared });
    } catch (error) {
      setState((s) => ({ ...s, loading: false, error: error.message }));
    }
  }, [client, isAuthenticated]);

  useEffect(() => { if (visible) load(); }, [visible, load]);

  const openLink = async () => {
    setLinkError("");
    setOpening(true);
    try {
      await onOpenPublic(link);
    } catch (error) {
      setLinkError(error.message);
    } finally {
      setOpening(false);
    }
  };

  const rows = tab === "mine" ? state.mine : state.shared;
  return (
    <Modal visible={visible} animationType="slide" onRequestClose={onClose}>
      <Screen>
        <View style={styles.header}>
          <Text style={styles.title}>Projects</Text>
          <TouchableOpacity onPress={onClose} accessibilityLabel="Close"><Ionicons name="close" size={24} color={colors.text} /></TouchableOpacity>
        </View>
        <View style={styles.actions}>
          <TouchableOpacity style={styles.primary} onPress={onNew}><Ionicons name="add" size={16} color={colors.accentText} /><Text style={styles.primaryText}>New project</Text></TouchableOpacity>
          <TouchableOpacity style={styles.secondary} onPress={onImport}><Ionicons name="download-outline" size={16} color={colors.text} /><Text style={styles.secondaryText}>Import</Text></TouchableOpacity>
        </View>
        <View style={styles.segment}>
          {[["mine", "My projects"], ["shared", "Shared with me"], ["link", "Open link"]].map(([id, label]) => (
            <TouchableOpacity key={id} style={[styles.seg, tab === id && styles.segActive]} onPress={() => setTab(id)}><Text style={[styles.segText, tab === id && styles.segTextActive]}>{label}</Text></TouchableOpacity>
          ))}
        </View>

        {tab === "link" ? (
          <View style={{ padding: 16, gap: 10 }}>
            <Text style={styles.muted}>Paste a public Playground link (or just its code) to open a read-only copy you can run and save to your account.</Text>
            <TextInput value={link} onChangeText={setLink} autoCapitalize="none" autoCorrect={false} placeholder="https://code.buildwithvishant.in/p/..." placeholderTextColor={colors.muted} style={styles.input} />
            {linkError ? <Text style={{ color: colors.danger, fontSize: 13 }}>{linkError}</Text> : null}
            <TouchableOpacity style={[styles.primary, { alignSelf: "flex-start" }, (!link.trim() || opening) && { opacity: 0.5 }]} disabled={!link.trim() || opening} onPress={openLink}>
              {opening ? <ActivityIndicator color={colors.accentText} /> : <Text style={styles.primaryText}>Open</Text>}
            </TouchableOpacity>
          </View>
        ) : !isAuthenticated ? (
          <View style={{ padding: 16, gap: 12 }}>
            <EmptyState title="Log in to see your projects" hint="Projects are saved to your BuildWithVishant account, the same one the website uses." />
            <TouchableOpacity style={[styles.primary, { alignSelf: "center" }]} onPress={onLogin}><Text style={styles.primaryText}>Log in</Text></TouchableOpacity>
          </View>
        ) : state.loading && !rows.length ? (
          <ActivityIndicator style={{ marginTop: 30 }} color={colors.accent} />
        ) : state.error ? (
          <View style={{ padding: 16, gap: 10 }}>
            <Text style={{ color: colors.danger }}>{state.error}</Text>
            <TouchableOpacity style={[styles.secondary, { alignSelf: "flex-start" }]} onPress={load}><Text style={styles.secondaryText}>Try again</Text></TouchableOpacity>
          </View>
        ) : (
          <FlatList
            data={rows}
            keyExtractor={(item) => item._id}
            contentContainerStyle={{ padding: 16, paddingTop: 8 }}
            refreshing={state.loading}
            onRefresh={load}
            ListEmptyComponent={<EmptyState title={tab === "mine" ? "No saved projects yet" : "Nothing shared with you yet"} hint={tab === "mine" ? "Write some code and tap Save." : "When someone gives you access, their project shows up here."} />}
            renderItem={({ item }) => (
              <View style={[styles.row, currentId === item._id && { borderColor: colors.accent }]}>
                <TouchableOpacity style={{ flex: 1, gap: 3 }} onPress={() => onOpen(item._id)}>
                  <Text style={styles.rowTitle} numberOfLines={1}>{item.title}</Text>
                  <View style={styles.meta}>
                    <Text style={styles.muted}>{languageLabel(item.language)}</Text>
                    <Text style={styles.muted}>· {when(item.updatedAt)}</Text>
                    {item.visibility === "public" ? <Text style={styles.badge}>PUBLIC</Text> : null}
                    {tab === "shared" ? <Text style={styles.badge}>{(ROLE_LABEL[item.myRole] || item.myRole).toUpperCase()}</Text> : null}
                  </View>
                </TouchableOpacity>
                <TouchableOpacity onPress={() => (tab === "mine" ? onDelete(item, load) : onLeave(item, load))} hitSlop={10} accessibilityLabel={tab === "mine" ? `Delete ${item.title}` : `Leave ${item.title}`}>
                  <Ionicons name={tab === "mine" ? "trash-outline" : "exit-outline"} size={19} color={colors.danger} />
                </TouchableOpacity>
              </View>
            )}
          />
        )}
      </Screen>
    </Modal>
  );
}

const getStyles = (colors) =>
  StyleSheet.create({
    header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
    title: { color: colors.text, fontSize: 18, fontWeight: "800" },
    actions: { flexDirection: "row", gap: 8, padding: 16, paddingBottom: 8 },
    primary: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: colors.accent, borderRadius: radius.pill, paddingHorizontal: 16, paddingVertical: 9, justifyContent: "center", minWidth: 76 },
    primaryText: { color: colors.accentText, fontWeight: "800", fontSize: 13 },
    secondary: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 16, paddingVertical: 9 },
    secondaryText: { color: colors.text, fontWeight: "700", fontSize: 13 },
    segment: { flexDirection: "row", marginHorizontal: 16, padding: 4, borderRadius: radius.pill, backgroundColor: colors.surfaceSolid, borderWidth: 1, borderColor: colors.border },
    seg: { flex: 1, alignItems: "center", paddingVertical: 7, borderRadius: radius.pill },
    segActive: { backgroundColor: colors.accent },
    segText: { color: colors.muted, fontWeight: "700", fontSize: 12.5 },
    segTextActive: { color: colors.accentText },
    row: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.surfaceSolid, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 14, marginBottom: 8 },
    rowTitle: { color: colors.text, fontWeight: "700", fontSize: 14.5 },
    meta: { flexDirection: "row", alignItems: "center", gap: 6, flexWrap: "wrap" },
    muted: { color: colors.muted, fontSize: 12.5, lineHeight: 18 },
    badge: { color: colors.accent, fontSize: 10, fontWeight: "800", borderWidth: 1, borderColor: colors.accent, borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1 },
    input: { color: colors.text, backgroundColor: colors.surfaceSolid, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 11 },
  });
