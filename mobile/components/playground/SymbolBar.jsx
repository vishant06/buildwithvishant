import { Ionicons } from "@expo/vector-icons";
import { ScrollView, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useAppTheme } from "../../context/ThemeContext.jsx";

// Keys a phone keyboard makes awkward while coding.
const KEYS = ["{", "}", "(", ")", "[", "]", ";", ":", '"', "'", "<", ">", "=", "/", "\\", "|", "&", "!", "_", "#", "$", "*", "+", "-", "."];

export default function SymbolBar({ onInsert, onIndent, onOutdent, onUndo, onRedo, canUndo, canRedo, disabled }) {
  const { colors } = useAppTheme();
  const styles = getStyles(colors);
  const Key = ({ children, onPress, off }) => (
    <TouchableOpacity style={[styles.key, off && { opacity: 0.35 }]} onPress={onPress} disabled={off || disabled} accessibilityLabel={typeof children === "string" ? `Insert ${children}` : undefined}>{children}</TouchableOpacity>
  );
  return (
    <View style={styles.bar}>
      <Key onPress={onUndo} off={!canUndo}><Ionicons name="arrow-undo" size={17} color={colors.text} /></Key>
      <Key onPress={onRedo} off={!canRedo}><Ionicons name="arrow-redo" size={17} color={colors.text} /></Key>
      <Key onPress={onOutdent}><Ionicons name="arrow-back" size={17} color={colors.text} /></Key>
      <Key onPress={onIndent}><Text style={styles.keyText}>Tab</Text></Key>
      <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={{ alignItems: "center" }}>
        {KEYS.map((key) => <Key key={key} onPress={() => onInsert(key)}><Text style={styles.keyText}>{key}</Text></Key>)}
      </ScrollView>
    </View>
  );
}

const getStyles = (colors) =>
  StyleSheet.create({
    bar: { flexDirection: "row", alignItems: "center", backgroundColor: colors.bgSoft, borderTopWidth: 1, borderTopColor: colors.border, paddingHorizontal: 4 },
    key: { minWidth: 38, height: 38, alignItems: "center", justifyContent: "center", paddingHorizontal: 8 },
    keyText: { color: colors.text, fontSize: 16, fontWeight: "700", fontFamily: "monospace" },
  });
