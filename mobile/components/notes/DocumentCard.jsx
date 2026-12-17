import { Ionicons } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import { useEffect, useState } from "react";
import { Image, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useAppTheme } from "../../context/ThemeContext.jsx";
import { tokenStore } from "../../services/api.js";
import { thumbnailUrl } from "../../services/documents.js";
import { radius } from "../../constants/theme.js";

// Thumbnail of a community note. Public notes need no sign-in; anything else (my pending notes) is only
// served to the people allowed to see it, so the sign-in header is sent along.
function Thumb({ doc, colors }) {
  const restricted = Boolean((doc.status && doc.status !== "approved") || (doc.visibility && doc.visibility !== "public"));
  const [headers, setHeaders] = useState(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!restricted) return;
    tokenStore.get().then((token) => setHeaders(token ? { Authorization: `Bearer ${token}` } : {}));
  }, [restricted]);

  const ready = doc.hasThumbnail && !failed && (!restricted || headers);
  return (
    <View style={[styles.thumb, { backgroundColor: colors.bgSoft }]}>
      {ready ? (
        <Image source={{ uri: thumbnailUrl(doc.slug), headers: headers || undefined }} style={styles.thumbImage} onError={() => setFailed(true)} />
      ) : (
        <Ionicons name="document-text-outline" size={28} color={colors.accent} />
      )}
    </View>
  );
}

export default function DocumentCard({ doc }) {
  const router = useRouter();
  const { colors } = useAppTheme();
  return (
    <TouchableOpacity
      style={[styles.card, { backgroundColor: colors.surfaceSolid, borderColor: colors.border }]}
      activeOpacity={0.8}
      onPress={() => router.push(`/doc/${doc.slug}`)}
      accessibilityLabel={`Read ${doc.title}`}
    >
      <Thumb doc={doc} colors={colors} />
      <View style={styles.body}>
        <View style={styles.chips}>
          <Text style={[styles.subject, { color: colors.accent }]} numberOfLines={1}>{doc.subject}</Text>
          {doc.hasCode ? <Ionicons name="code-slash" size={12} color={colors.muted} /> : null}
          {doc.visibility && doc.visibility !== "public" ? <Ionicons name="lock-closed" size={12} color={colors.muted} /> : null}
        </View>
        <Text style={[styles.title, { color: colors.text }]} numberOfLines={2}>{doc.title}</Text>
        <Text style={[styles.meta, { color: colors.muted }]} numberOfLines={1}>
          {[doc.uploader, doc.pages ? `${doc.pages} ${doc.pages === 1 ? "page" : "pages"}` : "", doc.views > 0 ? `${doc.views} reads` : ""].filter(Boolean).join(" · ")}
        </Text>
        {doc.status && doc.status !== "approved" ? <Text style={[styles.status, { color: colors.warning }]}>{doc.status}</Text> : null}
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", gap: 12, borderRadius: radius.lg, borderWidth: 1, padding: 10, marginBottom: 10 },
  thumb: { width: 64, height: 84, borderRadius: radius.md, alignItems: "center", justifyContent: "center", overflow: "hidden" },
  thumbImage: { width: "100%", height: "100%" },
  body: { flex: 1, gap: 3, justifyContent: "center" },
  chips: { flexDirection: "row", alignItems: "center", gap: 6 },
  subject: { fontSize: 11, fontWeight: "800", textTransform: "uppercase", flexShrink: 1 },
  title: { fontSize: 15, fontWeight: "700" },
  meta: { fontSize: 12 },
  status: { fontSize: 11, fontWeight: "800", textTransform: "capitalize" },
});
