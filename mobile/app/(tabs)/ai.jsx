import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "expo-router";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import {
  ActivityIndicator,
  Animated,
  FlatList,
  Modal,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from "react-native";
import { EmptyState } from "../../components/RequestStates.jsx";
import Screen from "../../components/Screen.jsx";
import { useAppTheme } from "../../context/ThemeContext.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import useKeyboardOverlap from "../../hooks/useKeyboardOverlap.js";
import * as aiApi from "../../services/ai.js";
import { radius } from "../../constants/theme.js";
import RichMessage from "../../components/ai/RichMessage.jsx";

const now = () => new Date().toISOString();
const suggestions = [
  { icon: "bulb-outline", title: "Explain a concept", prompt: "Explain a programming concept to me with a practical example." },
  { icon: "bug-outline", title: "Debug my code", prompt: "Help me debug my code. I will share the code and error." },
  { icon: "git-network-outline", title: "Learn DSA", prompt: "Help me learn data structures and algorithms with examples." },
  { icon: "briefcase-outline", title: "Interview prep", prompt: "Prepare me for technical interviews with practice questions." },
];

export default function AiChat() {
  const { colors } = useAppTheme();
  const { isAuthenticated } = useAuth();
  const navigation = useNavigation();
  const styles = getStyles(colors);

  const [messages, setMessages] = useState([]);
  const [text, setText] = useState("");
  const [loading, setLoading] = useState(false);
  const [conversationId, setConversationId] = useState(null);
  const [saving, setSaving] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [savedChats, setSavedChats] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [fullscreen, setFullscreen] = useState(false);
  const listRef = useRef(null);
  // Pads the chat area by exactly the part the keyboard covers, so the input bar + Send button always sit above it.
  const keyboard = useKeyboardOverlap();

  // Fullscreen here means: hide the tab bar and header for a more
  // immersive, distraction-free chat — the mobile equivalent of the
  // website's fullscreen chat mode (there's no browser chrome to hide).
  useLayoutEffect(() => {
    navigation.setOptions({
      headerShown: !fullscreen,
      tabBarStyle: fullscreen ? { display: "none" } : undefined,
    });
    return () => navigation.setOptions({ tabBarStyle: undefined });
  }, [fullscreen, navigation]);

  useEffect(() => {
    listRef.current?.scrollToEnd({ animated: true });
  }, [messages, loading]);

  const loadHistory = async () => {
    if (!isAuthenticated) return;
    setHistoryLoading(true);
    try {
      setSavedChats(await aiApi.listConversations());
    } catch (_error) {
      // Leave whatever list is already on screen; the modal itself has no error state, this is low-stakes.
    } finally {
      setHistoryLoading(false);
    }
  };

  const openHistory = () => {
    setHistoryOpen(true);
    loadHistory();
  };

  const newChat = () => {
    setMessages([]);
    setConversationId(null);
    setText("");
    setHistoryOpen(false);
  };

  const openConversation = async (id) => {
    try {
      const conversation = await aiApi.getConversation(id);
      setMessages(conversation.messages?.length ? conversation.messages : []);
      setConversationId(conversation._id);
    } catch (_error) {
      setSavedChats((current) => current.filter((item) => item._id !== id));
    } finally {
      setHistoryOpen(false);
    }
  };

  const removeConversation = async (id) => {
    try {
      await aiApi.deleteConversation(id);
      setSavedChats((current) => current.filter((item) => item._id !== id));
      if (conversationId === id) newChat();
    } catch (_error) {
      // Leave the list as-is; user can retry.
    }
  };

  const saveChat = async () => {
    if (!isAuthenticated) return;
    const toSave = messages.filter((message) => !message.isWelcome);
    if (!toSave.length) return;
    setSaving(true);
    try {
      if (conversationId) {
        await aiApi.updateConversation(conversationId, { messages: toSave });
      } else {
        const created = await aiApi.saveConversation(toSave);
        setConversationId(created._id);
      }
    } catch (_error) {
      // Non-critical — the conversation just stays unsaved for now.
    } finally {
      setSaving(false);
    }
  };

  const send = async () => {
    const message = text.trim();
    if (!message || loading) return;
    setText("");

    // The backend requires auth on /ai/chat (see aiRoutes.js) — same rule
    // the website enforces in Assistant.jsx. Without this check, a logged-
    // out user's message would round-trip to a 401 and show a confusing
    // raw auth error instead of a clear next step.
    if (!isAuthenticated) {
      setMessages((items) => [
        ...items,
        { role: "user", content: message, time: now() },
        { role: "assistant", content: "Please login to use the connected AI assistant.", time: now() },
      ]);
      return;
    }

    const userMessage = { role: "user", content: message, time: now() };
    const next = [...messages, userMessage];
    setMessages(next);
    setLoading(true);

    try {
      const data = await aiApi.chat(message, next.filter((m) => !m.isWelcome).slice(-8));
      const reply = { role: "assistant", content: data?.reply || "I couldn't generate a response. Please try again.", time: now() };
      const withReply = [...next, reply];
      setMessages(withReply);
      // Auto-save once a conversation already exists, same as the website.
      if (conversationId) {
        aiApi.updateConversation(conversationId, { messages: withReply.filter((m) => !m.isWelcome) }).catch(() => {});
      }
    } catch (error) {
      setMessages((current) => [...current, { role: "assistant", content: `Sorry, ${error.message || "something went wrong."}`, time: now() }]);
    } finally {
      setLoading(false);
    }
  };

  return (
    <Screen>
      {!fullscreen && (
        <View style={styles.toolbar}>
          <TouchableOpacity style={styles.toolbarButton} onPress={newChat}>
            <Ionicons name="add" size={16} color={colors.text} />
            <Text style={styles.toolbarButtonText}>New</Text>
          </TouchableOpacity>
          {isAuthenticated && (
            <TouchableOpacity style={styles.toolbarButton} onPress={saveChat} disabled={saving || messages.length === 0}>
              {saving ? <ActivityIndicator size="small" color={colors.text} /> : <Ionicons name="bookmark-outline" size={16} color={colors.text} />}
              <Text style={styles.toolbarButtonText}>Save</Text>
            </TouchableOpacity>
          )}
          {isAuthenticated && (
            <TouchableOpacity style={styles.toolbarButton} onPress={openHistory}>
              <Ionicons name="time-outline" size={16} color={colors.text} />
              <Text style={styles.toolbarButtonText}>History</Text>
            </TouchableOpacity>
          )}
          <TouchableOpacity style={styles.toolbarButton} onPress={() => setFullscreen(true)}>
            <Ionicons name="expand-outline" size={16} color={colors.text} />
          </TouchableOpacity>
        </View>
      )}

      <Animated.View ref={keyboard.ref} onLayout={keyboard.onLayout} style={{ flex: 1, paddingBottom: keyboard.paddingBottom }}>
        {fullscreen && (
          <TouchableOpacity style={styles.exitFullscreen} onPress={() => setFullscreen(false)}>
            <Ionicons name="contract-outline" size={16} color={colors.text} />
            <Text style={styles.toolbarButtonText}>Exit fullscreen</Text>
          </TouchableOpacity>
        )}
        <FlatList
          ref={listRef}
          data={messages}
          ListEmptyComponent={<Welcome colors={colors} styles={styles} onSelect={(prompt) => setText(prompt)} />}
          keyExtractor={(_, index) => String(index)}
          contentContainerStyle={styles.list}
          onContentSizeChange={() => listRef.current?.scrollToEnd({ animated: true })}
          onLayout={() => listRef.current?.scrollToEnd({ animated: false })} // list shrank (keyboard opened): keep the latest message visible
          keyboardShouldPersistTaps="handled"
          renderItem={({ item }) => <MessageBubble message={item} colors={colors} />}
        />
        {loading && (
          <View style={styles.typingRow}>
            <ActivityIndicator size="small" color={colors.accent} />
            <Text style={styles.typingText}>Thinking...</Text>
          </View>
        )}

        <View style={styles.inputBar}>
          <TextInput
            value={text}
            onChangeText={setText}
            placeholder="Ask about code or concepts..."
            placeholderTextColor={colors.muted}
            style={styles.input}
            multiline
            textAlignVertical="top"
            accessibilityLabel="Message"
          />
          <TouchableOpacity accessibilityLabel="Send message" style={[styles.sendButton, (!text.trim() || loading) && { opacity: 0.5 }]} onPress={send} disabled={!text.trim() || loading}>
            <Ionicons name="send" size={17} color={colors.accentText} />
          </TouchableOpacity>
        </View>
      </Animated.View>

      <Modal visible={historyOpen} animationType="slide" onRequestClose={() => setHistoryOpen(false)}>
        <Screen>
          <View style={styles.historyHeader}>
            <Text style={styles.historyTitle}>Saved chats</Text>
            <TouchableOpacity onPress={() => setHistoryOpen(false)}>
              <Ionicons name="close" size={24} color={colors.text} />
            </TouchableOpacity>
          </View>
          {historyLoading ? (
            <ActivityIndicator style={{ marginTop: 20 }} color={colors.accent} />
          ) : (
            <FlatList
              data={savedChats}
              keyExtractor={(item) => item._id}
              contentContainerStyle={{ padding: 16 }}
              ListEmptyComponent={<EmptyState title="No saved chats yet" />}
              renderItem={({ item }) => (
                <View style={styles.historyRow}>
                  <TouchableOpacity style={{ flex: 1 }} onPress={() => openConversation(item._id)}>
                    <Text style={styles.historyRowTitle} numberOfLines={1}>{item.title}</Text>
                  </TouchableOpacity>
                  <TouchableOpacity onPress={() => removeConversation(item._id)} hitSlop={10}>
                    <Ionicons name="trash-outline" size={18} color={colors.danger} />
                  </TouchableOpacity>
                </View>
              )}
            />
          )}
        </Screen>
      </Modal>
    </Screen>
  );
}

function Welcome({ colors, styles, onSelect }) {
  return (
    <View style={styles.welcome}>
      <View style={styles.mark}><Ionicons name="sparkles" size={32} color={colors.accentText} /></View>
      <Text style={styles.eyebrow}>BUILDWITHVISHANT AI</Text>
      <Text style={styles.welcomeTitle}>Your coding companion</Text>
      <Text style={styles.subtitle}>Explore a concept, work through a bug, or practice for your next interview.</Text>
      <Text style={styles.sectionLabel}>START WITH A PROMPT</Text>
      <View style={styles.suggestions}>
        {suggestions.map((item) => (
          <TouchableOpacity key={item.title} style={styles.suggestion} onPress={() => onSelect(item.prompt)} accessibilityRole="button">
            <Ionicons name={item.icon} size={22} color={colors.accentStrong} />
            <Text style={styles.suggestionText}>{item.title}</Text>
            <Ionicons name="arrow-forward" size={14} color={colors.muted} />
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

function MessageBubble({ message, colors }) {
  const isUser = message.role === "user";
  return (
    <View style={[bubbleStyles.row, isUser ? bubbleStyles.rowUser : bubbleStyles.rowAssistant]}>
      {!isUser && <View style={[bubbleStyles.avatar, { backgroundColor: colors.bgSoft }]}><Ionicons name="sparkles" size={17} color={colors.accentStrong} /></View>}
      <View style={[bubbleStyles.body, isUser && { backgroundColor: colors.accent, borderRadius: 18, padding: 12 }]}>
        {!isUser && <Text style={{ color: colors.muted, fontSize: 11, fontWeight: "700", marginBottom: 5 }}>BuildWithVishant AI</Text>}
        {isUser ? <Text selectable style={{ color: colors.accentText, fontSize: 15, lineHeight: 22 }}>{message.content}</Text> : <RichMessage content={message.content} colors={colors} />}
      </View>
    </View>
  );
}

const bubbleStyles = StyleSheet.create({
  row: { marginVertical: 9, paddingHorizontal: 16, flexDirection: "row", gap: 9 },
  rowUser: { justifyContent: "flex-end" },
  rowAssistant: { alignItems: "flex-start" },
  avatar: { width: 30, height: 30, borderRadius: 10, alignItems: "center", justifyContent: "center" },
  body: { flexShrink: 1, maxWidth: "88%" },
});

const getStyles = (colors) =>
  StyleSheet.create({
    welcome: { paddingHorizontal: 20, paddingVertical: 22, gap: 8 },
    mark: { width: 64, height: 64, borderRadius: 21, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center", marginBottom: 8 },
    eyebrow: { fontSize: 11, fontWeight: "800", letterSpacing: 1.4, color: colors.accentStrong },
    welcomeTitle: { color: colors.text, fontSize: 30, fontWeight: "800", letterSpacing: -1 },
    subtitle: { color: colors.muted, fontSize: 15, lineHeight: 23, maxWidth: 440 },
    sectionLabel: { color: colors.muted, fontSize: 11, fontWeight: "800", letterSpacing: 1, marginTop: 18 },
    suggestions: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
    suggestion: { flexBasis: "46%", flexGrow: 1, backgroundColor: colors.surfaceSolid, borderColor: colors.border, borderWidth: 1, borderRadius: 16, padding: 14, gap: 8 },
    suggestionText: { color: colors.text, fontWeight: "700", fontSize: 14 },
    toolbar: { flexDirection: "row", gap: 8, padding: 12, borderBottomWidth: 1, borderBottomColor: colors.border },
    toolbarButton: { flexDirection: "row", alignItems: "center", gap: 4, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border },
    toolbarButtonText: { color: colors.text, fontSize: 12, fontWeight: "700" },
    exitFullscreen: { flexDirection: "row", alignItems: "center", gap: 6, alignSelf: "flex-start", margin: 10, paddingHorizontal: 10, paddingVertical: 6, borderRadius: radius.pill, borderWidth: 1, borderColor: colors.border },
    list: { paddingVertical: 8, flexGrow: 1 },
    typingRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 18, paddingBottom: 6 },
    typingText: { color: colors.muted, fontSize: 12.5 },
    inputBar: { flexDirection: "row", alignItems: "flex-end", gap: 8, marginHorizontal: 12, marginVertical: 8, padding: 8, borderWidth: 1, borderColor: colors.border, borderRadius: 24, backgroundColor: colors.surfaceSolid },
    input: { flex: 1, paddingHorizontal: 10, paddingVertical: 9, color: colors.text, fontSize: 15, minHeight: 42, maxHeight: 120 },
    sendButton: { width: 42, height: 42, borderRadius: 21, backgroundColor: colors.accent, alignItems: "center", justifyContent: "center" },
    historyHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", padding: 16, borderBottomWidth: 1, borderBottomColor: colors.border },
    historyTitle: { color: colors.text, fontSize: 18, fontWeight: "800" },
    historyRow: { flexDirection: "row", alignItems: "center", gap: 10, backgroundColor: colors.surfaceSolid, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 14, marginBottom: 8 },
    historyRowTitle: { color: colors.text, fontWeight: "700", fontSize: 14 },
  });
