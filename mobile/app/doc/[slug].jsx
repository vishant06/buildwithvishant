import { Ionicons } from "@expo/vector-icons";
import { useLocalSearchParams, useNavigation, useRouter } from "expo-router";
import * as Sharing from "expo-sharing";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, Modal, ScrollView, Share, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { WebView } from "react-native-webview";
import DocAiPanel from "../../components/notes/DocAiPanel.jsx";
import ReportSheet from "../../components/notes/ReportSheet.jsx";
import { EmptyState, LoadingState } from "../../components/RequestStates.jsx";
import Screen from "../../components/Screen.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import { useAppTheme } from "../../context/ThemeContext.jsx";
import { WEB_ORIGIN } from "../../constants/web.js";
import { buildViewerHtml } from "../../lib/pdfViewerHtml.js";
import { cacheFs } from "../../utils/cacheFs.js";
import * as docs from "../../services/documents.js";
import { radius } from "../../constants/theme.js";

const fmt = (value) => (value ? new Date(value).toLocaleDateString(undefined, { year: "numeric", month: "long", day: "numeric" }) : "");

// In-app reader for a community PDF note. The PDF is drawn by PDF.js inside a WebView (see lib/pdfViewerHtml.js);
// the sign-in header is passed along so private / pending notes open for the people allowed to see them.
export default function DocumentReader() {
  const { slug } = useLocalSearchParams();
  const router = useRouter();
  const navigation = useNavigation();
  const { colors } = useAppTheme();
  const { isAuthenticated } = useAuth();
  const styles = getStyles(colors);
  const web = useRef(null);
  const html = useMemo(() => buildViewerHtml(), []);

  const [doc, setDoc] = useState(null);
  const [error, setError] = useState("");
  const [related, setRelated] = useState({ items: [], guides: [] });
  const [page, setPage] = useState(1);
  const [pages, setPages] = useState(0);
  const [progress, setProgress] = useState(0);
  const [viewerError, setViewerError] = useState("");
  const [selection, setSelection] = useState(null);
  const [saved, setSaved] = useState(false);
  const [sheet, setSheet] = useState(""); // "" | info | ai | report
  const [busy, setBusy] = useState("");
  const [toast, setToast] = useState("");

  const flash = (text) => { setToast(text); setTimeout(() => setToast(""), 2600); };

  useEffect(() => {
    let cancelled = false;
    setDoc(null); setError(""); setPages(0); setPage(1); setViewerError("");
    docs.getDocument(slug)
      .then((data) => {
        if (cancelled) return;
        setDoc(data);
        setSaved(Boolean(data.bookmarked));
        navigation.setOptions({ title: data.title });
        if (!data.statusOnly) docs.related(slug).then((r) => !cancelled && setRelated(r)).catch(() => undefined);
      })
      .catch((e) => !cancelled && setError(e.status === 404 ? "This note is private, was removed, or does not exist." : e.message));
    return () => { cancelled = true; };
  }, [slug, isAuthenticated, navigation]);

  const loadPdf = useCallback(async () => {
    const source = await docs.viewerSource(slug);
    const payload = JSON.stringify({ ...source, dark: colors.mode === "dark" });
    web.current?.injectJavaScript(`window.bwvViewer && window.bwvViewer.load(${payload}); true;`);
  }, [slug, colors.mode]);

  // theme switch while reading: only the page background changes, the reading position stays
  useEffect(() => {
    web.current?.injectJavaScript(`document.body.classList.toggle('dark', ${colors.mode === "dark"}); true;`);
  }, [colors.mode]);

  const onMessage = (event) => {
    let message;
    try { message = JSON.parse(event.nativeEvent.data); } catch { return; }
    if (message.type === "loaded") loadPdf();
    else if (message.type === "ready") { setPages(message.pages); setViewerError(""); }
    else if (message.type === "page") setPage(message.page);
    else if (message.type === "progress") setProgress(message.percent);
    else if (message.type === "selection") setSelection(message.text ? { text: message.text, page: message.page } : null);
    else if (message.type === "error") setViewerError(message.message);
  };

  const run = (script) => web.current?.injectJavaScript(`${script}; true;`);
  const goTo = useCallback((n) => run(`window.bwvViewer.goTo(${Number(n) || 1})`), []);

  const requireLogin = () => { if (isAuthenticated) return false; router.push("/login"); return true; };

  const toggleSave = async () => {
    if (requireLogin()) return;
    try {
      if (saved) await docs.unbookmark(slug); else await docs.bookmark(slug);
      setSaved(!saved);
    } catch (e) { flash(e.message); }
  };

  const download = async () => {
    if (requireLogin()) return;
    setBusy("download");
    try {
      const uri = await docs.downloadDocument(slug, cacheFs);
      if (await Sharing.isAvailableAsync()) await Sharing.shareAsync(uri, { mimeType: "application/pdf", dialogTitle: doc?.title, UTI: "com.adobe.pdf" });
      else flash("Saved to the app cache.");
    } catch (e) { flash(e.message); }
    setBusy("");
  };

  const shareLink = () => Share.share({ message: `${doc?.title} — ${WEB_ORIGIN}/notes/doc/${slug}` }).catch(() => undefined);

  if (error) {
    return <Screen><EmptyState title={error} hint="Go back to the notes list." /></Screen>;
  }
  if (!doc) return <Screen><LoadingState label="Opening note..." /></Screen>;
  if (doc.statusOnly) {
    return (
      <Screen>
        <EmptyState title={`"${doc.title}" was removed by an administrator.`} hint={doc.removalReason ? `Reason: ${doc.removalReason}` : undefined} />
      </Screen>
    );
  }

  const published = !doc.status || doc.status === "approved";

  return (
    <Screen>
      {!published && (
        <View style={[styles.banner, { backgroundColor: doc.status === "rejected" ? colors.danger : colors.warning }]}>
          <Text style={styles.bannerText}>
            {doc.status === "pending" ? "Waiting for review. Only you and administrators can see this note." : `Not approved.${doc.rejectionReason ? ` Reason: ${doc.rejectionReason}` : ""}`}
          </Text>
        </View>
      )}

      <View style={{ flex: 1 }}>
        <WebView
          ref={web}
          source={{ html, baseUrl: WEB_ORIGIN }}
          originWhitelist={["*"]}
          javaScriptEnabled
          onMessage={onMessage}
          setSupportMultipleWindows={false}
          allowFileAccess={false}
          mixedContentMode="never"
          style={{ flex: 1, backgroundColor: colors.mode === "dark" ? "#0b1220" : "#e8ecf3" }}
          onError={() => setViewerError("The reader could not start. Check your connection and try again.")}
        />
        {pages === 0 && !viewerError ? (
          <View style={styles.overlay} pointerEvents="none">
            <ActivityIndicator color={colors.accent} />
            {progress > 0 && progress < 100 ? <Text style={styles.overlayText}>{progress}%</Text> : null}
          </View>
        ) : null}
        {viewerError ? (
          <View style={styles.overlay}>
            <Text style={[styles.overlayText, { color: colors.danger }]}>{viewerError}</Text>
            <TouchableOpacity style={styles.retry} onPress={() => { setViewerError(""); web.current?.reload(); }}><Text style={styles.retryText}>Retry</Text></TouchableOpacity>
          </View>
        ) : null}
        {toast ? <View style={styles.toast}><Text style={styles.toastText}>{toast}</Text></View> : null}
      </View>

      <View style={styles.bar}>
        <TouchableOpacity style={styles.iconBtn} onPress={() => run("window.bwvViewer.zoomBy(1/1.25)")} accessibilityLabel="Zoom out"><Ionicons name="remove" size={20} color={colors.text} /></TouchableOpacity>
        <TouchableOpacity style={styles.iconBtn} onPress={() => run("window.bwvViewer.zoomBy(1.25)")} accessibilityLabel="Zoom in"><Ionicons name="add" size={20} color={colors.text} /></TouchableOpacity>
        <TouchableOpacity style={styles.iconBtn} onPress={() => run("window.bwvViewer.fit()")} accessibilityLabel="Fit to width"><Ionicons name="contract-outline" size={19} color={colors.text} /></TouchableOpacity>
        <Text style={styles.pageText}>{pages ? `${page} / ${pages}` : "–"}</Text>
        <TouchableOpacity style={styles.iconBtn} onPress={toggleSave} accessibilityLabel={saved ? "Remove bookmark" : "Bookmark"}><Ionicons name={saved ? "bookmark" : "bookmark-outline"} size={20} color={saved ? colors.accent : colors.text} /></TouchableOpacity>
        {published && <TouchableOpacity style={styles.iconBtn} onPress={() => setSheet("ai")} accessibilityLabel="Study assistant"><Ionicons name="sparkles" size={20} color={colors.accent} /></TouchableOpacity>}
        <TouchableOpacity style={styles.iconBtn} onPress={() => setSheet("info")} accessibilityLabel="Details"><Ionicons name="information-circle-outline" size={22} color={colors.text} /></TouchableOpacity>
      </View>

      <DocAiPanel
        visible={sheet === "ai"}
        onClose={() => setSheet("")}
        slug={slug}
        hasCode={Boolean(doc.hasCode)}
        hasText={Boolean(doc.hasText)}
        currentPage={page}
        selection={selection}
        isAuthenticated={isAuthenticated}
        onCite={goTo}
      />
      <ReportSheet visible={sheet === "report"} slug={slug} onClose={() => setSheet("")} />

      <Modal visible={sheet === "info"} animationType="slide" transparent onRequestClose={() => setSheet("")}>
        <View style={styles.backdrop}>
          <View style={styles.sheet}>
            <View style={styles.sheetHeader}>
              <Text style={styles.sheetTitle} numberOfLines={2}>{doc.title}</Text>
              <TouchableOpacity onPress={() => setSheet("")} accessibilityLabel="Close"><Ionicons name="close" size={22} color={colors.text} /></TouchableOpacity>
            </View>
            <ScrollView contentContainerStyle={{ gap: 12 }}>
              <View style={styles.chips}>
                {[doc.subject, doc.category, doc.language, ...(doc.tags || []).map((t) => `#${t}`)].filter(Boolean).map((chip) => <Text key={chip} style={styles.chip}>{chip}</Text>)}
              </View>
              {doc.description ? <Text style={styles.body}>{doc.description}</Text> : null}
              <Text style={styles.meta}>
                {[`By ${doc.uploader}`, fmt(doc.approvedAt || doc.createdAt), doc.pages ? `${doc.pages} pages` : "", doc.university, doc.course, doc.semester, doc.subjectCode].filter(Boolean).join(" · ")}
              </Text>
              <Text style={styles.meta}>Community-contributed, not official material.</Text>

              <View style={styles.actions}>
                <TouchableOpacity style={styles.action} onPress={shareLink}><Ionicons name="share-social-outline" size={16} color={colors.text} /><Text style={styles.actionText}>Share link</Text></TouchableOpacity>
                <TouchableOpacity style={styles.action} onPress={download} disabled={busy === "download"}>
                  {busy === "download" ? <ActivityIndicator size="small" color={colors.accent} /> : <Ionicons name="download-outline" size={16} color={colors.text} />}
                  <Text style={styles.actionText}>Download PDF</Text>
                </TouchableOpacity>
                {published && doc.myRole === "viewer" && (
                  <TouchableOpacity style={styles.action} onPress={() => { if (!requireLogin()) setSheet("report"); else setSheet(""); }}><Ionicons name="flag-outline" size={16} color={colors.text} /><Text style={styles.actionText}>Report</Text></TouchableOpacity>
                )}
              </View>

              {related.items.length > 0 && (
                <View style={{ gap: 6 }}>
                  <Text style={styles.section}>Related notes</Text>
                  {related.items.map((item) => (
                    <TouchableOpacity key={item.slug} style={styles.link} onPress={() => { setSheet(""); router.push(`/doc/${item.slug}`); }}>
                      <Text style={styles.linkText} numberOfLines={2}>{item.title}</Text>
                      <Text style={styles.meta}>{item.subject}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
              {related.guides.length > 0 && (
                <View style={{ gap: 6 }}>
                  <Text style={styles.section}>Related guides</Text>
                  {related.guides.map((guide) => (
                    <TouchableOpacity key={guide.slug} style={styles.link} onPress={() => { setSheet(""); router.push(`/notes/${guide.slug}`); }}>
                      <Text style={styles.linkText} numberOfLines={2}>{guide.title}</Text>
                      <Text style={styles.meta}>{guide.category}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>
    </Screen>
  );
}

const getStyles = (colors) =>
  StyleSheet.create({
    banner: { paddingHorizontal: 14, paddingVertical: 8 },
    bannerText: { color: "#0b1220", fontSize: 12.5, fontWeight: "700" },
    overlay: { position: "absolute", inset: 0, alignItems: "center", justifyContent: "center", gap: 10, padding: 24 },
    overlayText: { color: colors.muted, fontSize: 14, textAlign: "center" },
    retry: { backgroundColor: colors.accent, borderRadius: radius.pill, paddingHorizontal: 18, paddingVertical: 9 },
    retryText: { color: colors.accentText, fontWeight: "800" },
    toast: { position: "absolute", bottom: 12, alignSelf: "center", backgroundColor: colors.surfaceSolid, borderColor: colors.border, borderWidth: 1, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8 },
    toastText: { color: colors.text, fontSize: 13 },
    bar: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingHorizontal: 8, paddingVertical: 4, backgroundColor: colors.surface, borderTopWidth: 1, borderTopColor: colors.border },
    iconBtn: { padding: 10 },
    pageText: { color: colors.muted, fontSize: 13, fontWeight: "700", minWidth: 56, textAlign: "center" },
    backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(2,6,23,0.55)" },
    sheet: { maxHeight: "85%", backgroundColor: colors.bg, borderTopLeftRadius: 20, borderTopRightRadius: 20, padding: 16, gap: 12, borderWidth: 1, borderColor: colors.border },
    sheetHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "flex-start", gap: 12 },
    sheetTitle: { flex: 1, color: colors.text, fontSize: 17, fontWeight: "800" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 6 },
    chip: { color: colors.accent, fontSize: 11.5, fontWeight: "700", backgroundColor: colors.bgSoft, paddingHorizontal: 9, paddingVertical: 3, borderRadius: radius.pill, overflow: "hidden" },
    body: { color: colors.text, fontSize: 14, lineHeight: 21 },
    meta: { color: colors.muted, fontSize: 12.5, lineHeight: 18 },
    actions: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    action: { flexDirection: "row", alignItems: "center", gap: 6, borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 8, backgroundColor: colors.surfaceSolid },
    actionText: { color: colors.text, fontSize: 13, fontWeight: "700" },
    section: { color: colors.text, fontSize: 14, fontWeight: "800", marginTop: 4 },
    link: { backgroundColor: colors.surfaceSolid, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 10, gap: 2 },
    linkText: { color: colors.text, fontSize: 14, fontWeight: "700" },
  });
