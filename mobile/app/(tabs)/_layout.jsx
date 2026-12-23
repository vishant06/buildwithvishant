import { Ionicons } from "@expo/vector-icons";
import { Tabs } from "expo-router";
import { View } from "react-native";
import Logo from "../../components/Logo.jsx";
import TabAvatar from "../../components/TabAvatar.jsx";
import { useAppTheme } from "../../context/ThemeContext.jsx";

const ICONS = {
  index: "home",
  notes: "book",
  playground: "code-slash",
  ai: "sparkles",
};

export default function TabsLayout() {
  const { colors } = useAppTheme();

  return (
    <Tabs
      // Back returns to the tab you came from (the default jumps to Home).
      backBehavior="history"
      screenOptions={({ route }) => ({
        headerStyle: { backgroundColor: colors.bg },
        headerTintColor: colors.text,
        headerShadowVisible: false,
        headerLeft: () => <View style={{ marginLeft: 12 }}><Logo size={26} /></View>,
        tabBarHideOnKeyboard: true,
        tabBarStyle: { flexDirection: "row", backgroundColor: colors.surface, borderTopColor: colors.border },
        tabBarActiveTintColor: colors.accent,
        tabBarInactiveTintColor: colors.muted,
        tabBarIcon: ({ color, size, focused }) =>
          route.name === "profile" ? (
            <TabAvatar focused={focused} color={color} size={size} />
          ) : (
            <Ionicons name={ICONS[route.name] || "ellipse"} color={color} size={size} />
          ),
      })}
    >
      <Tabs.Screen name="index" options={{ title: "Home", headerShown: false }} />
      <Tabs.Screen name="notes" options={{ title: "Notes" }} />
      <Tabs.Screen name="playground" options={{ title: "Playground" }} />
      <Tabs.Screen name="ai" options={{ title: "AI" }} />
      <Tabs.Screen name="profile" options={{ title: "Profile" }} />
    </Tabs>
  );
}
