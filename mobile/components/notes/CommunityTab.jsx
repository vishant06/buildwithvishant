import { Ionicons } from "@expo/vector-icons";
import { useFocusEffect, useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, FlatList, RefreshControl, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import { EmptyState, ErrorState, LoadingState } from "../RequestStates.jsx";
import DocumentCard from "./DocumentCard.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { useAppTheme } from "../../context/ThemeContext.jsx";
import * as docs from "../../services/documents.js";
import { radius } from "../../constants/theme.js";

const SORTS = [
  { id: "", label: "Best match" },
  { id: "recent", label: "Newest" },
  { id: "popular", label: "Most read" },
];

// Community PDF notes: search, subject filter, sort, endless paging, and the signed-in person's saved list.
export default function CommunityTab({ view = "", viewKey = "" }) {
  const router = useRouter();
  const { colors } = useAppTheme();
  const { isAuthenticated } = useAuth();
  const styles = getStyles(colors);

  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [subject, setSubject] = useState("");
  const [sort, setSort] = useState("");
  const [saved, setSaved] = useState(false);
  const [mine, setMine] = useState(false); // the signed-in person's own uploads, including ones still awaiting review
  const [subjects, setSubjects] = useState([]);
  const [items, setItems] = useState([]);
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(1);
  const [status, setStatus] = useState("loading"); // loading | idle | error
  const [more, setMore] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const requestId = useRef(0);

  // debounce the search box so every keystroke is not a request
  useEffect(() => {
    const timer = setTimeout(() => setSearch(query.trim()), 400);
    return () => clearTimeout(timer);
  }, [query]);

  useEffect(() => { docs.facets().then((f) => setSubjects((f.subjects || []).map((s) => s.name))).catch(() => undefined); }, []);
  useEffect(() => { if (!isAuthenticated) { setSaved(false); setMine(false); } }, [isAuthenticated]);
  // arriving from the upload screen ("View my uploads")
  useEffect(() => { if (view === "mine" && isAuthenticated) { setSaved(false); setMine(true); } }, [view, viewKey, isAuthenticated]);

  const load = useCallback(async (nextPage = 1, { silent = false } = {}) => {
    const id = ++requestId.current;
    if (nextPage === 1 && !silent) setStatus("loading");
    if (nextPage > 1) setMore(true);
    try {
      if (saved || mine) {
        const rows = await (mine ? docs.mine() : docs.bookmarks());
        if (id !== requestId.current) return;
        setItems(rows); setPage(1); setPages(1);
      } else {
        const data = await docs.list({ q: search, subject, sort, page: nextPage });
        if (id !== requestId.current) return;
        setItems((current) => (nextPage === 1 ? data.items : [...current, ...data.items.filter((n) => !current.some((c) => c.slug === n.slug))]));
        setPage(data.page); setPages(data.pages);
      }
      setStatus("idle");
    } catch (_error) {
      if (id === requestId.current && nextPage === 1) setStatus("error");
    } finally {
      if (id === requestId.current) { setMore(false); setRefreshing(false); }
    }
  }, [search, subject, sort, saved, mine]);

  useEffect(() => { load(1); }, [load]);
  // coming back from the reader: refresh quietly so view counts and the saved list are current
  useFocusEffect(useCallback(() => { if (status === "idle") load(1, { silent: true }); }, [])); // eslint-disable-line react-hooks/exhaustive-deps

  const filtering = Boolean(search || subject || sort);

  return (
    <View style={{ flex: 1 }}>
      <View style={styles.header}>
        <TouchableOpacity style={styles.uploadButton} onPress={() => router.push(isAuthenticated ? "/upload-notes" : "/login")} accessibilityLabel="Upload notes">
          <Ionicons name="cloud-upload-outline" size={18} color={colors.accentText} />
          <Text style={styles.uploadButtonText}>Upload notes</Text>
        </TouchableOpacity>
        <View style={styles.searchBar}>
          <Ionicons name="search" size={16} color={colors.muted} />
          <TextInput value={query} onChangeText={setQuery} editable={!saved && !mine} placeholder={mine ? "Showing your uploads" : saved ? "Showing your saved notes" : "Search community notes..."} placeholderTextColor={colors.muted} style={styles.searchInput} returnKeyType="search" />
          {query ? <TouchableOpacity onPress={() => setQuery("")} accessibilityLabel="Clear search"><Ionicons name="close-circle" size={16} color={colors.muted} /></TouchableOpacity> : null}
        </View>
        <FlatList
          horizontal
          data={[...(isAuthenticated ? ["__mine", "__saved"] : []), "", ...subjects]}
          keyExtractor={(item) => item || "__all"}
          showsHorizontalScrollIndicator={false}
          contentContainerStyle={{ gap: 8, paddingVertical: 10 }}
          renderItem={({ item }) => {
            const isSaved = item === "__saved";
            const isMine = item === "__mine";
            const active = isSaved ? saved : isMine ? mine : !saved && !mine && subject === item;
            const press = () => {
              if (isSaved) { setMine(false); setSaved(!saved); }
              else if (isMine) { setSaved(false); setMine(!mine); }
              else { setSaved(false); setMine(false); setSubject(item); }
            };
            return (
              <TouchableOpacity style={[styles.chip, active && styles.chipActive]} onPress={press}>
                {isSaved ? <Ionicons name={saved ? "bookmark" : "bookmark-outline"} size={12} color={active ? colors.accentText : colors.muted} /> : null}
                {isMine ? <Ionicons name="folder-open-outline" size={12} color={active ? colors.accentText : colors.muted} /> : null}
                <Text style={[styles.chipText, active && styles.chipTextActive]}>{isSaved ? "Saved" : isMine ? "My uploads" : item || "All subjects"}</Text>
              </TouchableOpacity>
            );
          }}
        />
        {!saved && !mine && (
          <View style={styles.sortRow}>
            {SORTS.map((option) => (
              <TouchableOpacity key={option.id || "match"} onPress={() => setSort(option.id)}>
                <Text style={[styles.sortText, sort === option.id && { color: colors.accent }]}>{option.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </View>

      {status === "loading" && <LoadingState label="Loading notes..." />}
      {status === "error" && <ErrorState onRetry={() => load(1)} />}
      {status === "idle" && (
        <FlatList
          data={items}
          keyExtractor={(item) => item.slug}
          contentContainerStyle={styles.list}
          renderItem={({ item }) => <DocumentCard doc={item} />}
          onEndReachedThreshold={0.4}
          onEndReached={() => { if (!saved && !mine && !more && page < pages) load(page + 1); }}
          refreshControl={<RefreshControl refreshing={refreshing} onRefresh={() => { setRefreshing(true); load(1, { silent: true }); }} tintColor={colors.accent} />}
          ListFooterComponent={more ? <ActivityIndicator color={colors.accent} style={{ marginVertical: 12 }} /> : null}
          ListEmptyComponent={
            <EmptyState
              title={mine ? "You haven't uploaded any notes yet" : saved ? "No saved notes yet" : filtering ? "No notes match your search" : "No community notes yet"}
              hint={mine ? "Tap Upload notes to share your first PDF." : saved ? "Tap the bookmark in a note to keep it here." : "Be the first to share one."}
            />
          }
        />
      )}
    </View>
  );
}

const getStyles = (colors) =>
  StyleSheet.create({
    header: { paddingHorizontal: 16, paddingTop: 10 },
    uploadButton: { flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, backgroundColor: colors.accent, borderRadius: radius.pill, paddingVertical: 11, marginBottom: 10 },
    uploadButtonText: { color: colors.accentText, fontWeight: "800", fontSize: 14.5 },
    searchBar: { flexDirection: "row", alignItems: "center", gap: 8, backgroundColor: colors.surfaceSolid, borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 10 },
    searchInput: { flex: 1, color: colors.text, padding: 0 },
    chip: { flexDirection: "row", alignItems: "center", gap: 4, borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 6 },
    chipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
    chipText: { color: colors.muted, fontSize: 12.5, fontWeight: "700" },
    chipTextActive: { color: colors.accentText },
    sortRow: { flexDirection: "row", gap: 16, paddingBottom: 8 },
    sortText: { color: colors.muted, fontSize: 12.5, fontWeight: "700" },
    list: { padding: 16, paddingTop: 4 },
  });
