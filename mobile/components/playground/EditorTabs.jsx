import { Ionicons } from "@expo/vector-icons";
import { useEffect, useRef } from "react";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useAppTheme } from "../../context/ThemeContext.jsx";
import * as S from "../../lib/shared/state.js";
import { nameOf } from "../../lib/shared/tree.js";

// Open files, VS Code style: tap to switch, x to close, a dot while a file has unsaved changes.
export default function EditorTabs({ ws, onActivate, onClose }) {
  const { colors } = useAppTheme();
  const styles = getStyles(colors);
  const scroller = useRef(null);
  const positions = useRef({});
  useEffect(() => {
    const x = positions.current[ws.activeId];
    if (x !== undefined) scroller.current?.scrollTo({ x: Math.max(0, x - 40), animated: true });
  }, [ws.activeId]);

  if (!ws.openIds.length) return null;
  return (
    <ScrollView ref={scroller} horizontal showsHorizontalScrollIndicator={false} style={styles.bar} contentContainerStyle={{ alignItems: "flex-end" }} keyboardShouldPersistTaps="handled">
      {ws.openIds.map((id) => {
        const node = S.nodeById(ws, id);
        if (!node) return null;
        const active = id === ws.activeId;
        const dirty = S.isFileDirty(ws, id);
        return (
          <View key={id} style={[styles.tab, active && styles.tabActive]} onLayout={(e) => { positions.current[id] = e.nativeEvent.layout.x; }}>
            <TouchableOpacity style={styles.tabMain} onPress={() => onActivate(id)} accessibilityRole="tab" accessibilityState={{ selected: active }}>
              <Text style={[styles.tabText, active && styles.tabTextActive]} numberOfLines={1}>{nameOf(node)}</Text>
              {dirty ? <View style={styles.dot} /> : null}
            </TouchableOpacity>
            <TouchableOpacity onPress={() => onClose(id)} hitSlop={8} accessibilityLabel={`Close ${nameOf(node)}`}><Ionicons name="close" size={14} color={colors.muted} /></TouchableOpacity>
          </View>
        );
      })}
    </ScrollView>
  );
}

const getStyles = (colors) =>
  StyleSheet.create({
    bar: { flexGrow: 0, backgroundColor: colors.bgSoft, borderBottomWidth: 1, borderBottomColor: colors.border },
    tab: { flexDirection: "row", alignItems: "center", gap: 8, paddingLeft: 12, paddingRight: 10, height: 38, borderRightWidth: 1, borderRightColor: colors.border },
    tabActive: { backgroundColor: colors.bg, borderTopWidth: 2, borderTopColor: colors.accent },
    tabMain: { flexDirection: "row", alignItems: "center", gap: 6, maxWidth: 150 },
    tabText: { color: colors.muted, fontSize: 13, fontWeight: "600", flexShrink: 1 },
    tabTextActive: { color: colors.text },
    dot: { width: 7, height: 7, borderRadius: 4, backgroundColor: colors.warning },
  });
