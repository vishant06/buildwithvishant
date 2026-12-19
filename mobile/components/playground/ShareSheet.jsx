import { Ionicons } from "@expo/vector-icons";
import { useCallback, useEffect, useState } from "react";
import { ActivityIndicator, Share, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from "react-native";
import { Sheet } from "./Sheets.jsx";
import { PLAYGROUND_ORIGIN } from "../../constants/web.js";
import { useAppTheme } from "../../context/ThemeContext.jsx";
import { ROLE_LABEL, canManage, publicUrlFor, riskyFiles } from "../../lib/playgroundCore.js";
import { radius } from "../../constants/theme.js";

const GRANT_ROLES = ["viewer", "editor", "manager"];

// Visibility (private / public link) and collaborators for a SAVED project. Only owners and "full access" members
// see the controls; the server re-checks every call, so hiding a button is a convenience, not the protection.
export default function ShareSheet({ visible, onClose, client, ws, meta, onMeta, onLeave }) {
  const { colors } = useAppTheme();
  const styles = getStyles(colors);
  const role = meta?.myRole || "owner";
  const manage = canManage(role);
  const isPublic = meta?.visibility === "public" && meta?.publicSlug;
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [people, setPeople] = useState({ loading: false, members: [], max: 0, error: "" });
  const [identifier, setIdentifier] = useState("");
  const [grant, setGrant] = useState("editor");
  const [confirmPublish, setConfirmPublish] = useState(false);

  const loadPeople = useCallback(async () => {
    if (!ws.projectId || !manage) return;
    setPeople((p) => ({ ...p, loading: true, error: "" }));
    try {
      const data = await client.listMembers(ws.projectId);
      setPeople({ loading: false, members: data.members || [], max: data.max || 0, error: "" });
    } catch (e) {
      setPeople((p) => ({ ...p, loading: false, error: e.message }));
    }
  }, [client, ws.projectId, manage]);

  useEffect(() => { if (visible) { setError(""); setConfirmPublish(false); loadPeople(); } }, [visible, loadPeople]);

  const guard = async (name, work) => {
    setBusy(name);
    setError("");
    try { await work(); } catch (e) { setError(e.message); } finally { setBusy(""); }
  };

  const setVisibility = (visibility, extra) =>
    guard("visibility", async () => {
      const state = await client.setVisibility(ws.projectId, visibility, extra);
      onMeta({ visibility: state.visibility, publicSlug: state.publicSlug });
      setConfirmPublish(false);
    });

  const publish = () => {
    if (riskyFiles(ws).length && !confirmPublish) return setConfirmPublish(true);
    setVisibility("public");
  };

  const link = isPublic ? publicUrlFor(PLAYGROUND_ORIGIN, meta.publicSlug) : "";
  const risky = riskyFiles(ws);

  if (!ws.projectId) {
    return (
      <Sheet visible={visible} onClose={onClose} title="Share project">
        <Text style={styles.body}>Save the project first. Sharing works on saved projects, which live in your account and sync with the website.</Text>
      </Sheet>
    );
  }

  return (
    <Sheet visible={visible} onClose={onClose} title={`Share “${ws.name}”`}>
      <Text style={styles.muted}>Your role: {ROLE_LABEL[role] || role}</Text>
      {error ? <Text style={styles.error} accessibilityLiveRegion="polite">{error}</Text> : null}

      {manage ? (
        <>
          <View style={styles.card}>
            <View style={styles.rowBetween}>
              <View style={{ flex: 1 }}>
                <Text style={styles.heading}>{isPublic ? "Public link" : "Private"}</Text>
                <Text style={styles.muted}>{isPublic ? "Anyone with the link can view and run a read-only copy." : "Only you and the people you add can open this project."}</Text>
              </View>
              {busy === "visibility" ? <ActivityIndicator color={colors.accent} /> : <Switch value={Boolean(isPublic)} onValueChange={(on) => (on ? publish() : setVisibility("private"))} trackColor={{ true: colors.accent }} />}
            </View>
            {confirmPublish && (
              <View style={styles.warn}>
                <Text style={styles.warnText}>These files may contain secrets and would be visible to anyone with the link: {risky.map((r) => `${r.path} (${r.reason})`).join(", ")}.</Text>
                <View style={{ flexDirection: "row", gap: 8 }}>
                  <TouchableOpacity style={styles.danger} onPress={() => setVisibility("public")}><Text style={styles.dangerText}>Publish anyway</Text></TouchableOpacity>
                  <TouchableOpacity style={styles.ghost} onPress={() => setConfirmPublish(false)}><Text style={styles.ghostText}>Cancel</Text></TouchableOpacity>
                </View>
              </View>
            )}
            {isPublic ? (
              <View style={{ gap: 8 }}>
                <Text selectable style={styles.link}>{link}</Text>
                <View style={{ flexDirection: "row", gap: 8, flexWrap: "wrap" }}>
                  <TouchableOpacity style={styles.primary} onPress={() => Share.share({ message: `${ws.name} — ${link}` }).catch(() => undefined)}><Ionicons name="share-social-outline" size={15} color={colors.accentText} /><Text style={styles.primaryText}>Share link</Text></TouchableOpacity>
                  <TouchableOpacity style={styles.ghostBtn} onPress={() => setVisibility("public", { regenerate: true })} disabled={busy === "visibility"}><Text style={styles.ghostBtnText}>New link</Text></TouchableOpacity>
                </View>
                <Text style={styles.muted}>“New link” stops the old link from working.</Text>
              </View>
            ) : null}
          </View>

          <View style={styles.card}>
            <Text style={styles.heading}>People with access</Text>
            {people.loading ? <ActivityIndicator color={colors.accent} /> : null}
            {people.error ? <Text style={styles.error}>{people.error}</Text> : null}
            {!people.loading && !people.members.length && !people.error ? <Text style={styles.muted}>Just you for now.</Text> : null}
            {people.members.map((member) => (
              <View key={member.userId} style={styles.member}>
                <View style={{ flex: 1 }}>
                  <Text style={styles.memberName} numberOfLines={1}>{member.name || member.username}</Text>
                  {member.username ? <Text style={styles.muted}>@{member.username}</Text> : null}
                </View>
                <View style={{ flexDirection: "row", gap: 4 }}>
                  {GRANT_ROLES.filter((r) => r !== "manager" || role === "owner").map((r) => (
                    <TouchableOpacity key={r} style={[styles.pill, member.role === r && styles.pillOn]} onPress={() => member.role !== r && guard("role", async () => { await client.setMemberRole(ws.projectId, member.userId, r); await loadPeople(); })}>
                      <Text style={[styles.pillText, member.role === r && styles.pillTextOn]}>{ROLE_LABEL[r]}</Text>
                    </TouchableOpacity>
                  ))}
                  <TouchableOpacity onPress={() => guard("remove", async () => { await client.removeMember(ws.projectId, member.userId); await loadPeople(); })} hitSlop={8} accessibilityLabel={`Remove ${member.username || member.name}`}><Ionicons name="close-circle" size={20} color={colors.danger} /></TouchableOpacity>
                </View>
              </View>
            ))}
            <TextInput value={identifier} onChangeText={setIdentifier} autoCapitalize="none" autoCorrect={false} placeholder="Add by email or username" placeholderTextColor={colors.muted} style={styles.input} />
            <View style={{ flexDirection: "row", gap: 6, alignItems: "center", flexWrap: "wrap" }}>
              {GRANT_ROLES.filter((r) => r !== "manager" || role === "owner").map((r) => (
                <TouchableOpacity key={r} style={[styles.pill, grant === r && styles.pillOn]} onPress={() => setGrant(r)}><Text style={[styles.pillText, grant === r && styles.pillTextOn]}>{ROLE_LABEL[r]}</Text></TouchableOpacity>
              ))}
              <TouchableOpacity style={[styles.primary, (!identifier.trim() || busy === "add") && { opacity: 0.5 }]} disabled={!identifier.trim() || busy === "add"} onPress={() => guard("add", async () => { await client.addMember(ws.projectId, identifier.trim(), grant); setIdentifier(""); await loadPeople(); })}>
                {busy === "add" ? <ActivityIndicator color={colors.accentText} /> : <Text style={styles.primaryText}>Add</Text>}
              </TouchableOpacity>
            </View>
            {people.max ? <Text style={styles.muted}>Up to {people.max} people per project.</Text> : null}
          </View>
        </>
      ) : (
        <View style={styles.card}>
          <Text style={styles.body}>This project was shared with you as {ROLE_LABEL[role] || role}. Only the owner (or someone with full access) can change who can see it.</Text>
          <TouchableOpacity style={styles.danger} onPress={() => { onClose(); onLeave(); }}><Text style={styles.dangerText}>Leave this project</Text></TouchableOpacity>
        </View>
      )}
    </Sheet>
  );
}

const getStyles = (colors) =>
  StyleSheet.create({
    body: { color: colors.text, fontSize: 14, lineHeight: 21 },
    muted: { color: colors.muted, fontSize: 12.5, lineHeight: 18 },
    error: { color: colors.danger, fontSize: 13 },
    heading: { color: colors.text, fontSize: 14.5, fontWeight: "800" },
    card: { backgroundColor: colors.surfaceSolid, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 12, gap: 10 },
    rowBetween: { flexDirection: "row", alignItems: "center", gap: 12 },
    link: { color: colors.accent, fontSize: 13, fontFamily: "monospace" },
    warn: { backgroundColor: colors.bgSoft, borderRadius: radius.sm, borderWidth: 1, borderColor: colors.warning, padding: 10, gap: 8 },
    warnText: { color: colors.text, fontSize: 12.5, lineHeight: 18 },
    primary: { flexDirection: "row", alignItems: "center", gap: 6, backgroundColor: colors.accent, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8, minWidth: 60, justifyContent: "center" },
    primaryText: { color: colors.accentText, fontWeight: "800", fontSize: 13 },
    ghostBtn: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8 },
    ghostBtnText: { color: colors.text, fontWeight: "700", fontSize: 13 },
    ghost: { paddingHorizontal: 12, paddingVertical: 8 },
    ghostText: { color: colors.muted, fontWeight: "700" },
    danger: { backgroundColor: colors.danger, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8, alignSelf: "flex-start" },
    dangerText: { color: "#fff", fontWeight: "800", fontSize: 13 },
    member: { flexDirection: "row", alignItems: "center", gap: 8 },
    memberName: { color: colors.text, fontWeight: "700", fontSize: 13.5 },
    pill: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 9, paddingVertical: 5 },
    pillOn: { backgroundColor: colors.accent, borderColor: colors.accent },
    pillText: { color: colors.muted, fontSize: 11.5, fontWeight: "700" },
    pillTextOn: { color: colors.accentText },
    input: { color: colors.text, backgroundColor: colors.bg, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 12, paddingVertical: 10 },
  });
