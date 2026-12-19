import { useRouter } from "expo-router";
import { useMemo } from "react";
import { ActivityIndicator, View } from "react-native";
import Ide from "../../components/playground/Ide.jsx";
import Screen from "../../components/Screen.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { useAppTheme } from "../../context/ThemeContext.jsx";
import { createDraftStore, namespaceFor } from "../../lib/playgroundCore.js";
import { playgroundClient } from "../../services/playground.js";
import { draftBackend } from "../../utils/draftBackend.js";

// Multi-file Playground. The IDE is keyed by account: signing in, out or switching accounts mounts a fresh IDE with
// that account's own local draft, so one person's code is never shown to (or saved for) another.
export default function Playground() {
  const router = useRouter();
  const { colors } = useAppTheme();
  const { user, isAuthenticated, booting } = useAuth();
  const namespace = namespaceFor(isAuthenticated ? user : null);
  const store = useMemo(() => createDraftStore(draftBackend, namespace), [namespace]);

  if (booting) {
    return <Screen><View style={{ flex: 1, alignItems: "center", justifyContent: "center" }}><ActivityIndicator color={colors.accent} /></View></Screen>;
  }
  return <Ide key={namespace} store={store} client={playgroundClient} isAuthenticated={isAuthenticated} onLogin={() => router.push("/login")} />;
}
