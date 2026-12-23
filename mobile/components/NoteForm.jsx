import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { BLOCK_TYPES, CALLOUT_TYPES, cleanBlocks, createBlock, legacyToBlocks } from "../lib/blockTypes.js";
import { parseMarkdownToBlocks } from "../lib/markdownImport.js";
import * as ImagePicker from "expo-image-picker";
import { useState } from "react";
import { ActivityIndicator, Image, ScrollView, StyleSheet, Switch, Text, TextInput, TouchableOpacity, View } from "react-native";
import { uploadThumbnail } from "../services/notes.js";
import { absoluteAsset } from "../services/api.js";
import { useAppTheme } from "../context/ThemeContext.jsx";
import { radius } from "../constants/theme.js";
import { prepareImageForUpload } from "../utils/image.js";

const DIFFICULTIES = ["Beginner", "Intermediate", "Advanced"];

export default function NoteForm({ initial, onSubmit, submitLabel = "Save note" }) {
  const { colors } = useAppTheme();
  const styles = getStyles(colors);

  const [form, setForm] = useState({
    title: initial?.title || "",
    description: initial?.description || "",
    category: initial?.category || "",
    difficulty: initial?.difficulty || "Beginner",
    tags: initial?.tags?.join(", ") || "",
    thumbnail: initial?.thumbnail || "",
    content: initial?.content || "",
    published: initial?.published || false,
  });
  const [blocks, setBlocks] = useState(initial?.blocks?.length ? initial.blocks : legacyToBlocks(initial));
  const [importText, setImportText] = useState("");
  const [importing, setImporting] = useState(false);
  const [blockType, setBlockType] = useState("text");
  const updateBlock = (index, patch) => setBlocks(current => current.map((b, i) => i === index ? { ...b, ...patch } : b));
  const moveBlock = (index, offset) => setBlocks(current => {
    const next = [...current]; const target = index + offset;
    if (target < 0 || target >= next.length) return current;
    [next[index], next[target]] = [next[target], next[index]]; return next;
  });
  const importFile = async () => {
    try {
      const result = await DocumentPicker.getDocumentAsync({ type: ["text/plain", "text/markdown", "application/octet-stream"], copyToCacheDirectory: true });
      if (!result.canceled) setImportText(await new File(result.assets[0].uri).text());
    } catch (e) { setError(e.message); }
  };
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const set = (key) => (value) => setForm((current) => ({ ...current, [key]: value }));

  const pickThumbnail = async () => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return setError("Photo library permission is required.");
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8 });
    if (result.canceled) return;

    setUploading(true);
    setError("");
    try {
      const prepared = await prepareImageForUpload(result.assets[0], 1200);
      const { url } = await uploadThumbnail(prepared);
      set("thumbnail")(url);
    } catch (err) {
      setError(err.message);
    } finally {
      setUploading(false);
    }
  };

  const pickBlockImage = async index => {
    const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!permission.granted) return setError("Photo library permission is required.");
    const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8 });
    if (result.canceled) return;
    setUploading(true); setError("");
    try {
      const image = await prepareImageForUpload(result.assets[0], 1200);
      const { url } = await uploadThumbnail(image);
      updateBlock(index, { url });
    } catch (e) { setError(e.message); } finally { setUploading(false); }
  };

  const submit = async () => {
    if (!form.title.trim() || !form.description.trim() || !form.category.trim()) {
      return setError("Title, description and category are required.");
    }
    setSaving(true);
    setError("");
    try {
      await onSubmit({ ...form, blocks: cleanBlocks(blocks) });
    } catch (err) {
      setError(err.message);
    } finally {
      setSaving(false);
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.form}>
      <Field label="Title" styles={styles}><TextInput value={form.title} onChangeText={set("title")} style={styles.input} placeholderTextColor={colors.muted} /></Field>
      <Field label="Description" styles={styles}><TextInput value={form.description} onChangeText={set("description")} style={[styles.input, styles.multiline]} multiline placeholderTextColor={colors.muted} /></Field>
      <Field label="Category" styles={styles}><TextInput value={form.category} onChangeText={set("category")} placeholder="e.g. Java, React, Node.js" style={styles.input} placeholderTextColor={colors.muted} /></Field>

      <Field label="Difficulty" styles={styles}>
        <View style={styles.pillRow}>
          {DIFFICULTIES.map((item) => (
            <TouchableOpacity key={item} style={[styles.pill, form.difficulty === item && styles.pillActive]} onPress={() => set("difficulty")(item)}>
              <Text style={[styles.pillText, form.difficulty === item && styles.pillTextActive]}>{item}</Text>
            </TouchableOpacity>
          ))}
        </View>
      </Field>

      <Field label="Tags (comma-separated)" styles={styles}><TextInput value={form.tags} onChangeText={set("tags")} placeholder="loops, arrays, oop" style={styles.input} placeholderTextColor={colors.muted} /></Field>

      <Field label="Thumbnail" styles={styles}>
        <View style={styles.thumbnailRow}>
          {form.thumbnail ? (
            <Image source={{ uri: absoluteAsset(form.thumbnail) }} style={styles.thumbnailPreview} />
          ) : (
            <View style={[styles.thumbnailPreview, styles.thumbnailEmpty]}><Text style={{ color: colors.muted, fontSize: 10 }}>No image</Text></View>
          )}
          <TouchableOpacity style={styles.uploadButton} onPress={pickThumbnail} disabled={uploading}>
            {uploading ? <ActivityIndicator color={colors.accentText} size="small" /> : <Text style={styles.uploadButtonText}>{form.thumbnail ? "Replace image" : "Upload image"}</Text>}
          </TouchableOpacity>
        </View>
      </Field>

      <Field label="Content blocks" styles={styles}>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
          {BLOCK_TYPES.map(t => <TouchableOpacity key={t.type} style={[styles.pill, blockType === t.type && styles.pillActive]} onPress={() => setBlockType(t.type)}>
            <Text style={[styles.pillText, blockType === t.type && styles.pillTextActive]}>{t.label}</Text>
          </TouchableOpacity>)}
        </View>
        <TouchableOpacity style={styles.uploadButton} onPress={() => setBlocks(b => [...b, createBlock(blockType)])}><Text style={styles.uploadButtonText}>Add block</Text></TouchableOpacity>
      </Field>
      {blocks.map((block, index) => <View key={index} style={styles.codeExampleCard}>
        <Text style={styles.label}>{index + 1}. {block.type}</Text>
        {block.type === "heading" && <View style={styles.pillRow}>{[1,2,3,4].map(level =>
          <TouchableOpacity key={level} style={styles.pill} onPress={() => updateBlock(index, { level })}><Text style={styles.pillText}>{block.level === level ? "● " : ""}H{level}</Text></TouchableOpacity>)}</View>}
        {block.type === "callout" && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{CALLOUT_TYPES.map(type =>
          <TouchableOpacity key={type} style={styles.pill} onPress={() => updateBlock(index, { calloutType: type })}><Text style={styles.pillText}>{block.calloutType === type ? "● " : ""}{type}</Text></TouchableOpacity>)}</View>}
        {block.type === "code" && <TextInput style={styles.input} value={block.language} onChangeText={language => updateBlock(index, { language })} placeholder="Language" autoCapitalize="none" placeholderTextColor={colors.muted} />}
        {block.type === "image" ? ["url", "alt", "caption"].map(key => <TextInput key={key} style={styles.input} value={block[key] || ""} onChangeText={v => updateBlock(index, { [key]: v })} placeholder={key} placeholderTextColor={colors.muted} />) :
         block.type === "table" ? <>
           <Text style={styles.label}>Headers separated by |</Text>
           <TextInput style={styles.input} value={(block.headers || []).join("|")} onChangeText={v => updateBlock(index, { headers: v.split("|") })} />
           <Text style={styles.label}>Rows separated by line, cells by |</Text>
           <TextInput multiline style={[styles.input, styles.multiline]} value={(block.rows || []).map(r => r.cells.join("|")).join("\n")}
             onChangeText={v => updateBlock(index, { rows: v.split("\n").map(r => ({ cells: r.split("|") })) })} />
         </> : ["bulletList", "numberedList"].includes(block.type) ?
           <TextInput multiline style={[styles.input, styles.multiline]} value={(block.items || []).join("\n")}
             onChangeText={v => updateBlock(index, { items: v.split("\n") })} placeholder="One item per line" placeholderTextColor={colors.muted} /> :
         block.type !== "divider" && <TextInput multiline style={[styles.input, styles.multiline]} value={block.content || ""}
           onChangeText={content => updateBlock(index, { content })} placeholder="Content" placeholderTextColor={colors.muted} />}
        {block.type === "image" && <TouchableOpacity disabled={uploading} onPress={() => pickBlockImage(index)}><Text style={styles.addLink}>Upload image</Text></TouchableOpacity>}
        <View style={{ flexDirection: "row", gap: 16 }}>
          <TouchableOpacity onPress={() => moveBlock(index, -1)}><Text style={styles.addLink}>Up</Text></TouchableOpacity>
          <TouchableOpacity onPress={() => moveBlock(index, 1)}><Text style={styles.addLink}>Down</Text></TouchableOpacity>
          <TouchableOpacity onPress={() => setBlocks(b => b.filter((_, i) => i !== index))}><Text style={styles.removeLink}>Remove</Text></TouchableOpacity>
        </View>
      </View>)}
      <TouchableOpacity onPress={() => setImporting(v => !v)}><Text style={styles.addLink}>Import Markdown</Text></TouchableOpacity>
      {importing && <View style={{ gap: 8 }}>
        <TextInput multiline value={importText} onChangeText={setImportText} placeholder="Paste Markdown" placeholderTextColor={colors.muted} style={[styles.input, styles.multiline]} />
        <TouchableOpacity onPress={importFile}><Text style={styles.addLink}>Choose text file</Text></TouchableOpacity>
        <TouchableOpacity onPress={() => {
          const parsed = parseMarkdownToBlocks(importText);
          if (!parsed.length) return setError("No content recognized.");
          setBlocks(b => [...b, ...parsed]); setImportText(""); setImporting(false); setError("");
        }}><Text style={styles.addLink}>Add imported blocks</Text></TouchableOpacity>
      </View>}
      <View style={styles.switchRow}>
        <Text style={styles.label}>Published</Text>
        <Switch value={form.published} onValueChange={set("published")} trackColor={{ true: colors.accent }} />
      </View>

      {error ? <Text style={styles.error}>{error}</Text> : null}

      <TouchableOpacity style={styles.submitButton} onPress={submit} disabled={saving || uploading}>
        {saving ? <ActivityIndicator color={colors.accentText} /> : <Text style={styles.submitText}>{submitLabel}</Text>}
      </TouchableOpacity>
    </ScrollView>
  );
}

const Field = ({ label, children, styles }) => (
  <View style={{ gap: 6 }}>
    <Text style={styles.label}>{label}</Text>
    {children}
  </View>
);

const getStyles = (colors) =>
  StyleSheet.create({
    form: { padding: 16, gap: 16, paddingBottom: 60 },
    label: { color: colors.muted, fontSize: 12, fontWeight: "800", textTransform: "uppercase" },
    input: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, color: colors.text, padding: 12, backgroundColor: colors.surfaceSolid },
    multiline: { minHeight: 80, textAlignVertical: "top" },
    multilineLarge: { minHeight: 140, textAlignVertical: "top" },
    pillRow: { flexDirection: "row", gap: 8 },
    pill: { borderWidth: 1, borderColor: colors.border, borderRadius: radius.pill, paddingHorizontal: 12, paddingVertical: 6 },
    pillActive: { backgroundColor: colors.accent, borderColor: colors.accent },
    pillText: { color: colors.muted, fontSize: 12, fontWeight: "700" },
    pillTextActive: { color: colors.accentText },
    thumbnailRow: { flexDirection: "row", alignItems: "center", gap: 12 },
    thumbnailPreview: { width: 64, height: 64, borderRadius: radius.md },
    thumbnailEmpty: { backgroundColor: colors.surfaceSolid, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: colors.border },
    uploadButton: { backgroundColor: colors.accent, borderRadius: radius.pill, paddingHorizontal: 14, paddingVertical: 10 },
    uploadButtonText: { color: colors.accentText, fontWeight: "800", fontSize: 12.5 },
    sectionHeader: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    addLink: { color: colors.accent, fontWeight: "700", fontSize: 13 },
    removeLink: { color: colors.danger, fontWeight: "700", fontSize: 12.5, alignSelf: "flex-end" },
    codeExampleCard: { gap: 8, borderWidth: 1, borderColor: colors.border, borderRadius: radius.md, padding: 12, backgroundColor: colors.surface },
    switchRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    error: { color: colors.danger, fontSize: 13 },
    submitButton: { backgroundColor: colors.accent, borderRadius: radius.pill, padding: 14, alignItems: "center" },
    submitText: { color: colors.accentText, fontWeight: "800" },
  });
