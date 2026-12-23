import { Ionicons } from "@expo/vector-icons";
import { FlatList, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useAppTheme } from "../../context/ThemeContext.jsx";
import * as S from "../../lib/shared/state.js";
import { buildTree } from "../../lib/shared/tree.js";

const fileIcon = (name) => {
  const ext = name.includes(".") ? name.slice(name.lastIndexOf(".")).toLowerCase() : "";
  if ([".html", ".htm", ".xml"].includes(ext)) return { icon: "logo-html5", color: "#e34c26" };
  if ([".css", ".scss"].includes(ext)) return { icon: "logo-css3", color: "#2965f1" };
  if ([".js", ".jsx", ".ts", ".tsx", ".mjs"].includes(ext)) return { icon: "logo-javascript", color: "#f7df1e" };
  if ([".py"].includes(ext)) return { icon: "logo-python", color: "#4b8bbe" };
  if ([".json", ".yml", ".yaml", ".toml"].includes(ext)) return { icon: "settings-outline", color: "#a1a1aa" };
  if ([".md", ".txt"].includes(ext)) return { icon: "document-text-outline", color: "#94a3b8" };
  return { icon: "code-slash-outline", color: "#38bdf8" };
};

// Flattens the tree into the rows that are currently visible (folders can be collapsed).
const visibleRows = (nodes, expanded) => {
  const open = new Set(expanded);
  const rows = [];
  const walk = (list, depth) => {
    for (const node of list) {
      rows.push({ node, depth });
      if (node.type === "folder" && open.has(node.id)) walk(node.children || [], depth + 1);
    }
  };
  walk(buildTree(nodes), 0);
  return rows;
};

export default function FileExplorer({ ws, readOnly, onOpenFile, onToggleFolder, onMenu, onNewFile, onNewFolder, onClose, onProjects }) {
  const { colors } = useAppTheme();
  const styles = getStyles(colors);
  const rows = visibleRows(ws.nodes, ws.expanded);
  const selected = S.nodeById(ws, ws.selectedId);
  // New items go into the selected folder (or the folder of the selected file); otherwise the project root.
  const targetDir = !selected ? "" : selected.type === "folder" ? selected.path : selected.path.includes("/") ? selected.path.slice(0, selected.path.lastIndexOf("/")) : "";

  return (
    <View style={styles.wrap}>
      <View style={styles.header}>
        <Text style={styles.heading}>EXPLORER</Text>
        <View style={styles.headerActions}>
          {!readOnly && (
            <>
              <TouchableOpacity onPress={() => onNewFile(targetDir)} hitSlop={8} accessibilityLabel="New file"><Ionicons name="document-outline" size={19} color={colors.text} /></TouchableOpacity>
              <TouchableOpacity onPress={() => onNewFolder(targetDir)} hitSlop={8} accessibilityLabel="New folder"><Ionicons name="folder-outline" size={19} color={colors.text} /></TouchableOpacity>
            </>
          )}
          <TouchableOpacity onPress={onProjects} hitSlop={8} accessibilityLabel="Saved projects"><Ionicons name="albums-outline" size={19} color={colors.text} /></TouchableOpacity>
          <TouchableOpacity onPress={onClose} hitSlop={8} accessibilityLabel="Close explorer panel"><Ionicons name="close" size={20} color={colors.text} /></TouchableOpacity>
        </View>
      </View>
      <Text style={styles.project} numberOfLines={1}>{ws.name}{targetDir ? `  ›  ${targetDir}` : ""}</Text>
      <FlatList
        data={rows}
        keyExtractor={(row) => row.node.id}
        keyboardShouldPersistTaps="handled"
        ListEmptyComponent={<Text style={styles.empty}>No files yet. Tap the new-file icon above.</Text>}
        renderItem={({ item: { node, depth } }) => {
          const isFolder = node.type === "folder";
          const isOpen = ws.expanded.includes(node.id);
          const selectedRow = ws.selectedId === node.id;
          const isActive = ws.activeId === node.id;
          const dirty = !isFolder && S.isFileDirty(ws, node.id);
          const meta = isFolder ? null : fileIcon(node.name);
          return (
            <TouchableOpacity
              style={[styles.row, selectedRow && styles.rowSelected, isActive && { backgroundColor: colors.bgSoft }]}
              onPress={() => (isFolder ? onToggleFolder(node.id) : onOpenFile(node.id))}
              onLongPress={() => onMenu(node)}
              delayLongPress={350}
              accessibilityLabel={`${isFolder ? "Folder" : "File"} ${node.name}`}
            >
              <View style={{ width: depth * 14 }} />
              {isFolder ? <Ionicons name={isOpen ? "chevron-down" : "chevron-forward"} size={14} color={colors.muted} /> : <View style={{ width: 14 }} />}
              <Ionicons name={isFolder ? (isOpen ? "folder-open" : "folder") : meta.icon} size={17} color={isFolder ? "#e8b04a" : meta.color} />
              <Text style={[styles.name, isActive && { color: colors.accent }]} numberOfLines={1}>{node.name}</Text>
              {ws.entryId === node.id ? <Text style={styles.badge}>ENTRY</Text> : null}
              {dirty ? <View style={styles.dot} /> : null}
              <TouchableOpacity onPress={() => onMenu(node)} hitSlop={10} accessibilityLabel={`Actions for ${node.name}`}><Ionicons name="ellipsis-vertical" size={16} color={colors.muted} /></TouchableOpacity>
            </TouchableOpacity>
          );
        }}
      />
    </View>
  );
}

const getStyles = (colors) =>
  StyleSheet.create({
    wrap: { flex: 1 },
    header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 14, paddingTop: 14, paddingBottom: 6 },
    heading: { color: colors.muted, fontSize: 11, fontWeight: "800", letterSpacing: 1 },
    headerActions: { flexDirection: "row", gap: 16 },
    project: { color: colors.text, fontSize: 13, fontWeight: "700", paddingHorizontal: 14, paddingBottom: 8 },
    row: { flexDirection: "row", alignItems: "center", gap: 6, paddingHorizontal: 10, paddingVertical: 10 },
    rowSelected: { borderLeftWidth: 2, borderLeftColor: colors.accent },
    name: { flex: 1, color: colors.text, fontSize: 14 },
    badge: { color: colors.accent, fontSize: 9.5, fontWeight: "800", borderWidth: 1, borderColor: colors.accent, borderRadius: 4, paddingHorizontal: 4, paddingVertical: 1 },
    dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.warning },
    empty: { color: colors.muted, padding: 16, fontSize: 13 },
  });
