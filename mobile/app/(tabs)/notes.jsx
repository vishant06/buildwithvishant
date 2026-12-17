import { useState } from "react";
import { StyleSheet, Text, TouchableOpacity, View } from "react-native";
import CommunityTab from "../../components/notes/CommunityTab.jsx";
import GuidesTab from "../../components/notes/GuidesTab.jsx";
import Screen from "../../components/Screen.jsx";
import { useAppTheme } from "../../context/ThemeContext.jsx";
import { radius } from "../../constants/theme.js";

const TABS = [
  { id: "guides", label: "Guides" },
  { id: "community", label: "Community PDFs" },
];

// Same split as the website: Guides are the written, block-based notes; Community PDFs are uploaded by readers.
export default function Notes() {
  const { colors } = useAppTheme();
  const styles = getStyles(colors);
  const [tab, setTab] = useState("guides");

  return (
    <Screen>
      <View style={styles.segment}>
        {TABS.map((item) => (
          <TouchableOpacity key={item.id} style={[styles.segmentItem, tab === item.id && styles.segmentActive]} onPress={() => setTab(item.id)} accessibilityRole="tab" accessibilityState={{ selected: tab === item.id }}>
            <Text style={[styles.segmentText, tab === item.id && styles.segmentTextActive]}>{item.label}</Text>
          </TouchableOpacity>
        ))}
      </View>
      {tab === "guides" ? <GuidesTab /> : <CommunityTab />}
    </Screen>
  );
}

const getStyles = (colors) =>
  StyleSheet.create({
    segment: { flexDirection: "row", marginHorizontal: 16, marginTop: 10, padding: 4, borderRadius: radius.pill, backgroundColor: colors.surfaceSolid, borderWidth: 1, borderColor: colors.border },
    segmentItem: { flex: 1, alignItems: "center", paddingVertical: 8, borderRadius: radius.pill },
    segmentActive: { backgroundColor: colors.accent },
    segmentText: { color: colors.muted, fontWeight: "700", fontSize: 13 },
    segmentTextActive: { color: colors.accentText },
  });
