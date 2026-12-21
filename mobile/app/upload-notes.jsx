import { Ionicons } from "@expo/vector-icons";
import * as DocumentPicker from "expo-document-picker";
import { useRouter } from "expo-router";
import { useCallback, useEffect, useRef, useState } from "react";
import { ActivityIndicator, Animated, ScrollView, StyleSheet, Text, TextInput, TouchableOpacity, View } from "react-native";
import ResendVerification from "../components/ResendVerification.jsx";
import { ErrorState, LoadingState } from "../components/RequestStates.jsx";
import Screen from "../components/Screen.jsx";
import { useAuth } from "../context/AuthContext.jsx";
import { useAppTheme } from "../context/ThemeContext.jsx";
import useKeyboardOverlap from "../hooks/useKeyboardOverlap.js";
import * as docs from "../services/documents.js";
import { radius } from "../constants/theme.js";
import { LIMITS, buildUploadFields, fieldErrorsFromServer, formatBytes, submissionKey, successMessage, validatePdf, validateUploadForm } from "../utils/uploadNotes.js";

const EMPTY = { title: "", subject: "", description: "", semester: "", category: "", rightsConfirmed: false };

// Community Notes upload. Uses the website's own endpoint (POST /api/documents), so authentication, the 15 MB / page
// limits, duplicate detection, daily quotas and the admin review queue are all enforced by the server exactly as on the web.
export default function UploadNotes() {
  const router = useRouter();
  const { colors } = useAppTheme();
  const { user, isAuthenticated, isAdmin, refreshUser } = useAuth();
  const styles = getStyles(colors);
  const keyboard = useKeyboardOverlap();

  const [config, setConfig] = useState(null);
  const [configStatus, setConfigStatus] = useState("loading"); // loading | idle | error
  const [values, setValues] = useState(EMPTY);
  const [file, setFile] = useState(null);
  const [errors, setErrors] = useState({});
  const [progress, setProgress] = useState(0);
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [done, setDone] = useState(null); // { doc }
  const [checking, setChecking] = useState(false);
  const submitting = useRef(false); // synchronous guard: two quick taps can never start two uploads
  const accepted = useRef(new Set()); // submissions the server already took in this session

  const loadConfig = useCallback(async () => {
    setConfigStatus("loading");
    try {
      setConfig(await docs.uploadConfig());
      setConfigStatus("idle");
    } catch (_error) {
      setConfigStatus("error");
    }
  }, []);

  useEffect(() => { if (isAuthenticated) loadConfig(); }, [isAuthenticated, loadConfig]);

  const maxFileMb = config?.maxFileMb || 15;
  const set = (key) => (value) => {
    setValues((current) => ({ ...current, [key]: value }));
    if (errors[key]) setErrors((current) => ({ ...current, [key]: undefined }));
  };

  const pickPdf = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: "application/pdf", copyToCacheDirectory: true, multiple: false });
      if (result.canceled || !result.assets?.length) return;
      const asset = result.assets[0];
      const problem = validatePdf(asset, maxFileMb);
      if (problem) {
        setFile(null);
        setErrors((current) => ({ ...current, pdf: problem }));
        return;
      }
      setFile(asset);
      setErrors((current) => ({ ...current, pdf: undefined }));
      // a sensible default title from the file name, only when the person has not typed one yet
      setValues((current) => (current.title.trim() ? current : { ...current, title: String(asset.name || "").replace(/\.pdf$/i, "").replace(/[_-]+/g, " ").trim().slice(0, LIMITS.title.max) }));
    } catch (_error) {
      setErrors((current) => ({ ...current, pdf: "Could not open the file picker. Please try again." }));
    }
  };

  const submit = async () => {
    if (submitting.current || busy) return;
    setFormError("");
    const found = validateUploadForm(values, file, { maxFileMb, categories: config?.categories || [] });
    setErrors(found);
    if (Object.keys(found).length) return;
    const key = submissionKey(values, file);
    if (accepted.current.has(key)) {
      setFormError("You already uploaded this file. Check My uploads for its status.");
      return;
    }

    submitting.current = true;
    setBusy(true);
    setProgress(0);
    try {
      const doc = await docs.uploadDocument({ fields: buildUploadFields(values), file: { uri: file.uri, name: file.name || "notes.pdf" }, onProgress: setProgress });
      accepted.current.add(key);
      setDone({ doc });
    } catch (error) {
      const serverFields = fieldErrorsFromServer(error);
      if (Object.keys(serverFields).length) setErrors(serverFields);
      if (error.status === 409) accepted.current.add(key); // the server already has this PDF
      setFormError(error.message || "Upload failed. Please try again.");
    } finally {
      submitting.current = false;
      setBusy(false);
    }
  };

  const checkVerified = async () => {
    setChecking(true);
    try { await refreshUser(); } catch (_error) { /* stays unverified; the message below remains */ } finally { setChecking(false); }
  };

  const goToUploads = () => router.replace({ pathname: "/notes", params: { tab: "community", view: "mine", t: String(Date.now()) } });
  const uploadAnother = () => { setValues(EMPTY); setFile(null); setErrors({}); setFormError(""); setProgress(0); setDone(null); };

  if (!isAuthenticated) {
    return (
      <Screen>
        <View style={styles.center}>
          <Ionicons name="lock-closed-outline" size={34} color={colors.accent} />
          <Text style={styles.title}>Log in to upload notes</Text>
          <Text style={[styles.muted, styles.centered]}>Uploads are linked to your account so you can track them and so others can see who shared them.</Text>
          <TouchableOpacity style={styles.primary} onPress={() => router.push("/login")}>
            <Text style={styles.primaryText}>Log in</Text>
          </TouchableOpacity>
        </View>
      </Screen>
    );
  }

  if (configStatus === "loading") return <Screen><LoadingState label="Preparing upload..." /></Screen>;
  if (configStatus === "error") return <Screen><ErrorState onRetry={loadConfig} /></Screen>;

  if (config?.requireVerifiedEmail && !user?.isEmailVerified && !isAdmin) {
    return (
      <Screen>
        <View style={styles.center}>
          <Ionicons name="mail-unread-outline" size={34} color={colors.warning} />
          <Text style={styles.title}>Verify your email first</Text>
          <Text style={[styles.muted, styles.centered]}>To keep the library trustworthy, only accounts with a verified email address can upload notes. Open the link we emailed you, then come back here.</Text>
          <ResendVerification />
          <TouchableOpacity style={styles.ghost} onPress={checkVerified} disabled={checking}>
            {checking ? <ActivityIndicator color={colors.accent} /> : <Text style={styles.ghostText}>I have verified my email</Text>}
          </TouchableOpacity>
        </View>
      </Screen>
    );
  }

  if (done) {
    return (
      <Screen>
        <View style={styles.center}>
          <Ionicons name="checkmark-circle" size={52} color={colors.success} />
          <Text style={styles.title}>Upload complete</Text>
          <Text style={[styles.muted, styles.centered]}>{successMessage(done.doc)}</Text>
          <TouchableOpacity style={styles.primary} onPress={goToUploads}>
            <Text style={styles.primaryText}>View my uploads</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.ghost} onPress={uploadAnother}>
            <Text style={styles.ghostText}>Upload another</Text>
          </TouchableOpacity>
        </View>
      </Screen>
    );
  }

  const categories = config?.categories || [];

  return (
    <Screen>
      <Animated.View ref={keyboard.ref} onLayout={keyboard.onLayout} style={{ flex: 1, paddingBottom: keyboard.paddingBottom }}>
        <ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled" keyboardDismissMode="on-drag">
          <Text style={styles.heading}>Share your notes</Text>
          <Text style={styles.muted}>PDF only, up to {maxFileMb} MB. New uploads are reviewed before they appear publicly.</Text>

          <Text style={styles.label}>PDF file *</Text>
          {file ? (
            <View style={[styles.fileCard, errors.pdf && styles.fieldError]}>
              <Ionicons name="document-text" size={30} color={colors.accent} />
              <View style={{ flex: 1 }}>
                <Text style={styles.fileName} numberOfLines={2}>{file.name}</Text>
                <Text style={styles.muted}>PDF{file.size ? ` · ${formatBytes(file.size)}` : ""}</Text>
              </View>
              {!busy && (
                <TouchableOpacity onPress={pickPdf} hitSlop={8} accessibilityLabel="Choose a different PDF">
                  <Text style={styles.link}>Change</Text>
                </TouchableOpacity>
              )}
            </View>
          ) : (
            <TouchableOpacity style={[styles.picker, errors.pdf && styles.fieldError]} onPress={pickPdf} accessibilityLabel="Select a PDF file">
              <Ionicons name="cloud-upload-outline" size={28} color={colors.accent} />
              <Text style={styles.pickerText}>Select a PDF from your device</Text>
            </TouchableOpacity>
          )}
          {errors.pdf ? <Text style={styles.error}>{errors.pdf}</Text> : null}

          <Field label="Title *" error={errors.title} styles={styles}>
            <TextInput value={values.title} onChangeText={set("title")} placeholder="e.g. DBMS Unit 3 - Normalization" placeholderTextColor={colors.muted} style={styles.input} maxLength={LIMITS.title.max} editable={!busy} />
          </Field>
          <Field label="Subject *" error={errors.subject} styles={styles}>
            <TextInput value={values.subject} onChangeText={set("subject")} placeholder="e.g. Database Management Systems" placeholderTextColor={colors.muted} style={styles.input} maxLength={LIMITS.subject.max} editable={!busy} />
          </Field>

          <Text style={styles.label}>Category *</Text>
          <View style={styles.chips}>
            {categories.map((name) => {
              const active = values.category === name;
              return (
                <TouchableOpacity key={name} style={[styles.chip, active && styles.chipActive]} onPress={() => !busy && set("category")(name)} accessibilityState={{ selected: active }}>
                  <Text style={[styles.chipText, active && styles.chipTextActive]}>{name}</Text>
                </TouchableOpacity>
              );
            })}
          </View>
          {errors.category ? <Text style={styles.error}>{errors.category}</Text> : null}

          <Field label={`Description * (${LIMITS.description.min}+ characters)`} error={errors.description} styles={styles}>
            <TextInput value={values.description} onChangeText={set("description")} placeholder="What do these notes cover?" placeholderTextColor={colors.muted} style={[styles.input, styles.multiline]} multiline maxLength={LIMITS.description.max} editable={!busy} textAlignVertical="top" />
          </Field>
          <Field label="Semester (optional)" error={errors.semester} styles={styles}>
            <TextInput value={values.semester} onChangeText={set("semester")} placeholder="e.g. 5th semester" placeholderTextColor={colors.muted} style={styles.input} maxLength={LIMITS.semester.max} editable={!busy} />
          </Field>

          <TouchableOpacity style={styles.checkRow} onPress={() => !busy && set("rightsConfirmed")(!values.rightsConfirmed)} accessibilityRole="checkbox" accessibilityState={{ checked: values.rightsConfirmed }}>
            <Ionicons name={values.rightsConfirmed ? "checkbox" : "square-outline"} size={22} color={values.rightsConfirmed ? colors.accent : colors.muted} />
            <Text style={styles.checkText}>I created these notes or have permission to share them, and I understand they are shown with my name.</Text>
          </TouchableOpacity>
          {errors.rightsConfirmed ? <Text style={styles.error}>{errors.rightsConfirmed}</Text> : null}

          {formError ? <Text style={[styles.error, styles.formError]}>{formError}</Text> : null}

          {busy ? (
            <View style={styles.progressWrap} accessibilityLabel={`Uploading ${progress} percent`}>
              <View style={styles.progressTrack}><View style={[styles.progressFill, { width: `${Math.max(4, progress)}%` }]} /></View>
              <Text style={styles.muted}>{progress < 100 ? `Uploading... ${progress}%` : "Checking your PDF..."}</Text>
            </View>
          ) : null}

          <TouchableOpacity style={[styles.primary, busy && { opacity: 0.6 }]} onPress={submit} disabled={busy} accessibilityLabel="Upload notes">
            {busy ? <ActivityIndicator color={colors.accentText} /> : <Text style={styles.primaryText}>Upload notes</Text>}
          </TouchableOpacity>
        </ScrollView>
      </Animated.View>
    </Screen>
  );
}

function Field({ label, error, children, styles }) {
  return (
    <View style={{ gap: 6 }}>
      <Text style={styles.label}>{label}</Text>
      {children}
      {error ? <Text style={styles.error}>{error}</Text> : null}
    </View>
  );
}

const getStyles = (colors) =>
  StyleSheet.create({
    content: { padding: 16, gap: 12, paddingBottom: 32 },
    center: { flex: 1, alignItems: "center", justifyContent: "center", padding: 24, gap: 12 },
    heading: { color: colors.text, fontSize: 22, fontWeight: "800" },
    title: { color: colors.text, fontSize: 19, fontWeight: "800", textAlign: "center" },
    muted: { color: colors.muted, fontSize: 13, lineHeight: 19 },
    centered: { textAlign: "center" },
    label: { color: colors.text, fontSize: 13, fontWeight: "700", marginTop: 4 },
    input: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, paddingHorizontal: 14, paddingVertical: 10, color: colors.text, backgroundColor: colors.surfaceSolid },
    multiline: { minHeight: 96 },
    picker: { alignItems: "center", gap: 6, paddingVertical: 24, borderWidth: 1.5, borderStyle: "dashed", borderColor: colors.accent, borderRadius: radius.lg, backgroundColor: colors.surfaceSolid },
    pickerText: { color: colors.text, fontWeight: "700" },
    fileCard: { flexDirection: "row", alignItems: "center", gap: 12, padding: 14, borderWidth: 1, borderColor: colors.border, borderRadius: radius.lg, backgroundColor: colors.surfaceSolid },
    fileName: { color: colors.text, fontWeight: "700", fontSize: 14 },
    link: { color: colors.accent, fontWeight: "800", fontSize: 13 },
    fieldError: { borderColor: colors.danger },
    error: { color: colors.danger, fontSize: 12.5 },
    formError: { fontSize: 13.5, fontWeight: "600" },
    chips: { flexDirection: "row", flexWrap: "wrap", gap: 8 },
    chip: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 6 },
    chipActive: { backgroundColor: colors.accent, borderColor: colors.accent },
    chipText: { color: colors.muted, fontSize: 12.5, fontWeight: "700" },
    chipTextActive: { color: colors.accentText },
    checkRow: { flexDirection: "row", alignItems: "flex-start", gap: 10, marginTop: 6 },
    checkText: { flex: 1, color: colors.text, fontSize: 13, lineHeight: 19 },
    progressWrap: { gap: 6 },
    progressTrack: { height: 8, borderRadius: 4, backgroundColor: colors.bgSoft, overflow: "hidden", borderWidth: 1, borderColor: colors.border },
    progressFill: { height: "100%", backgroundColor: colors.accent },
    primary: { backgroundColor: colors.accent, borderRadius: radius.pill, paddingVertical: 13, alignItems: "center", justifyContent: "center", minWidth: 180, marginTop: 6 },
    primaryText: { color: colors.accentText, fontWeight: "800", fontSize: 15 },
    ghost: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingVertical: 11, paddingHorizontal: 22, alignItems: "center" },
    ghostText: { color: colors.text, fontWeight: "700" },
  });
