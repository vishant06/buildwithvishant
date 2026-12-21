import { Ionicons } from "@expo/vector-icons";
import { useState } from "react";
import { Image, StyleSheet, Text, View } from "react-native";
import { useAuth } from "../context/AuthContext.jsx";
import { useAppTheme } from "../context/ThemeContext.jsx";
import { absoluteAsset } from "../services/api.js";

// The Profile tab's icon: the signed-in person's own photo (from /auth/me, so it is the same for Google and
// email accounts and updates the moment AuthContext's `user` changes), in a circle with a ring when the tab is
// active. No photo -> their initial; signed out -> a plain person glyph. Nothing is hardcoded.
export default function TabAvatar({ focused, color, size = 24 }) {
  const { user, isAuthenticated } = useAuth();
  const { colors } = useAppTheme();
  const [failedUri, setFailedUri] = useState(""); // remembers the URL that failed, so a NEW photo is tried again

  const uri = isAuthenticated && user?.avatar?.url ? absoluteAsset(user.avatar.url) : "";
  const showPhoto = Boolean(uri) && failedUri !== uri;
  const initial = (user?.name || user?.username || "").trim().charAt(0).toUpperCase();

  const diameter = size + 4;
  const inner = diameter - 4; // 2px ring on each side, always reserved so the tab never shifts size
  const ring = focused ? colors.accent : "transparent";

  return (
    <View
      accessibilityLabel="Profile"
      style={[styles.ring, { width: diameter, height: diameter, borderRadius: diameter / 2, borderColor: ring }]}
    >
      {showPhoto ? (
        <Image
          key={uri}
          source={{ uri }}
          onError={() => setFailedUri(uri)}
          style={{ width: inner, height: inner, borderRadius: inner / 2, backgroundColor: colors.bgSoft }}
        />
      ) : (
        <View style={[styles.fallback, { width: inner, height: inner, borderRadius: inner / 2, backgroundColor: focused ? colors.accent : colors.bgSoft, borderColor: colors.border }]}>
          {initial ? (
            <Text style={{ color: focused ? colors.accentText : color, fontSize: inner * 0.5, fontWeight: "800" }}>{initial}</Text>
          ) : (
            <Ionicons name="person" size={inner * 0.62} color={focused ? colors.accentText : color} />
          )}
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  ring: { borderWidth: 2, alignItems: "center", justifyContent: "center" },
  fallback: { alignItems: "center", justifyContent: "center", borderWidth: StyleSheet.hairlineWidth },
});
