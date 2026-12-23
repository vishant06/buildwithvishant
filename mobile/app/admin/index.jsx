import { useCallback, useState } from "react";
import { useFocusEffect, useRouter } from "expo-router";
import * as DocumentPicker from "expo-document-picker";
import * as ImagePicker from "expo-image-picker";
import { ActivityIndicator, Alert, Linking, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from "react-native";
import Screen from "../../components/Screen.jsx";
import { useAppTheme } from "../../context/ThemeContext.jsx";
import { useAuth } from "../../context/AuthContext.jsx";
import request, { absoluteAsset } from "../../services/api.js";
import * as notes from "../../services/notes.js";
import { admin as docs } from "../../services/documents.js";
import * as admin from "../../services/admin.js";

const modules = ["Overview", "Users", "Notes", "PDF moderation", "Categories", "Tags", "Reports", "Portfolio content", "Resume", "Android releases", "Messages"];
const statuses = ["pending", "approved", "rejected", "removed"];
const json = (path, method, body) => request(path, { method, body: JSON.stringify(body) });
const confirm = message => new Promise(resolve => Alert.alert("Confirm action", message, [
  { text: "Cancel", style: "cancel", onPress: () => resolve(false) },
  { text: "Confirm", style: "destructive", onPress: () => resolve(true) }
], { cancelable: true, onDismiss: () => resolve(false) }));
const pickFile = async type => {
  const result = await DocumentPicker.getDocumentAsync({ type, copyToCacheDirectory: true });
  return result.canceled ? null : result.assets[0];
};
const multipart = (fields, key, file) => {
  const body = new FormData();
  Object.entries(fields).forEach(([k, v]) => { if (v != null) body.append(k, String(v)); });
  if (file) body.append(key, { uri: file.uri, name: file.name || "image.jpg", type: file.mimeType || file.type || "application/octet-stream" });
  return body;
};

export default function AdminDashboard() {
  const { colors } = useAppTheme();
  const { user } = useAuth();
  const router = useRouter();
  const [section, setSection] = useState("Overview");
  const [status, setStatus] = useState("pending");
  const [items, setItems] = useState([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [editing, setEditing] = useState(null);
  const [form, setForm] = useState({});
  const [file, setFile] = useState(null);
  const [review, setReview] = useState(null);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const load = useCallback(async () => {
    setLoading(true);
    try {
      const loaders = {
        Overview: admin.stats, Users: admin.listUsers, Notes: notes.listAdminNotes,
        "PDF moderation": () => request(`/documents/admin/documents?status=${status}&page=${page}`),
        Categories: docs.categories, Tags: docs.tags, Reports: () => docs.reports("open"),
        "Portfolio content": () => request("/admin/portfolio"), Resume: () => request("/resume/latest").catch(e => { if (e.status === 404) return null; throw e; }),
        "Android releases": () => request("/app-versions/admin/all"), Messages: admin.listMessages
      };
      const result = await loaders[section]();
      setItems(Array.isArray(result) ? result : result ? [result] : []);
    } catch (e) { setMessage(e.message); setItems([]); }
    finally { setLoading(false); }
  }, [section, status, page]);
  useFocusEffect(useCallback(() => { load(); }, [load]));
  const changeSection = s => { setSection(s); setEditing(null); setReview(null); setFile(null); setMessage(""); setPage(1); };
  const run = async (action, success = "Changes saved.") => {
    setBusy(true); setMessage("");
    try { await action(); setEditing(null); setReview(null); setFile(null); setMessage(success); await load(); }
    catch (e) { setMessage(e.message); } finally { setBusy(false); }
  };
  const edit = (item = {}) => { setEditing(item); setForm({ ...item, technologies: item.technologies?.join(", ") || "" }); setFile(null); setMessage(""); };
  const field = (key, label, multiline = false) => <View key={key} style={{ gap: 4 }}>
    <Text style={{ color: colors.muted }}>{label}</Text>
    <TextInput value={String(form[key] ?? "")} onChangeText={v => setForm(f => ({ ...f, [key]: v }))}
      multiline={multiline} style={{ borderWidth: 1, borderColor: colors.border, color: colors.text, padding: 12, borderRadius: 10 }} />
  </View>;
  const button = (label, action, danger = false, disabled = false) => <TouchableOpacity key={label} disabled={busy || disabled}
    onPress={action} style={{ padding: 11, borderRadius: 10, borderWidth: 1, borderColor: danger ? colors.danger : colors.border,
      backgroundColor: colors.surfaceSolid, opacity: busy || disabled ? 0.5 : 1 }}>
    <Text style={{ color: danger ? colors.danger : colors.accent, fontWeight: "700" }}>{label}</Text>
  </TouchableOpacity>;
  const remove = (label, action) => async () => { if (await confirm(label)) run(action, "Action completed."); };
  const save = () => {
    if (section === "Users") return run(() => admin.updateUser(editing._id, { name: form.name, username: form.username, email: form.email }));
    if (section === "Categories") return run(() => editing.id ? docs.renameCategory(editing.id, form.name) : docs.addCategory(form.name));
    if (section === "Tags") return run(() => docs.renameTag(editing.name, form.name));
    if (section === "Portfolio content") return run(() => request(editing._id ? `/admin/portfolio/${editing._id}` : "/admin/portfolio", {
      method: editing._id ? "PUT" : "POST", body: multipart({
        title: form.title, description: form.description, technologies: form.technologies, githubLink: form.githubLink,
        liveLink: form.liveLink, featured: !!form.featured
      }, "image", file)
    }));
    if (section === "Android releases") {
      const data = { version: form.version, releaseTitle: form.releaseTitle, description: form.description || "",
        releaseType: form.releaseType || "stable", releaseDate: form.releaseDate || new Date().toISOString().slice(0, 10),
        setLatest: !!form.setLatest };
      return run(() => editing._id ? json(`/app-versions/${editing._id}`, "PATCH", data)
        : request("/app-versions", { method: "POST", body: multipart(data, "apk", file), timeoutMs: 1200000 }));
    }
  };
  const openReview = item => run(async () => {
    const doc = await request(`/documents/admin/documents/${item.id}`);
    setReview(doc);
  }, "Review loaded.").then(() => {});
  // Review loading keeps the selected document open.
  const reviewDocument = async item => {
    setBusy(true); setMessage("");
    try { setReview(await request(`/documents/admin/documents/${item.id}`)); setForm({ reason: "" }); }
    catch (e) { setMessage(e.message); } finally { setBusy(false); }
  };
  const docAction = action => async () => {
    if (["reject", "remove"].includes(action) && (!form.reason || form.reason.trim().length < 3)) {
      setMessage("Enter a reason of at least three characters."); return;
    }
    if (await confirm(`${action} this document?`)) run(() => docs.act(review.id, action, { reason: form.reason }));
  };
  const filePick = async kind => {
    try {
      if (kind === "image") {
        const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
        if (!permission.granted) throw new Error("Photo permission is required.");
        const result = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 0.8 });
        if (!result.canceled) setFile(result.assets[0]);
      } else setFile(await pickFile(kind === "pdf" ? "application/pdf" : "*/*"));
    } catch (e) { setMessage(e.message); }
  };
  const card = item => {
    const id = item._id || item.id;
    const title = item.title || item.name || item.releaseTitle || item.document?.title || item.subject || item.version;
    return <View key={id || title} style={{ backgroundColor: colors.surfaceSolid, borderWidth: 1, borderColor: colors.border, borderRadius: 14, padding: 14, gap: 9 }}>
      <Text style={{ color: colors.text, fontSize: 17, fontWeight: "800" }}>{title || "Item"}</Text>
      <Text style={{ color: colors.muted }}>{[item.email, item.username, item.role, item.status, item.category, item.reason, item.version].filter(Boolean).join(" · ")}</Text>
      {(item.message || item.details || item.description) && <Text style={{ color: colors.text }}>{item.message || item.details || item.description}</Text>}
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
        {section === "Users" && <>{button("Edit", () => edit(item))}
          {button(item.role === "admin" ? "Make user" : "Make admin", remove("Change this user's role?", () => admin.updateUserRole(id, item.role === "admin" ? "user" : "admin")))}
          {button("Delete", remove("Permanently delete this user?", () => admin.deleteUser(id)), true, id === user?.id)}</>}
        {section === "Notes" && <>{button("Edit", () => router.push(`/admin/notes/${id}`))}
          {button("Delete", remove("Delete this note?", () => notes.deleteNote(id)), true)}</>}
        {section === "PDF moderation" && button("Review", () => reviewDocument(item))}
        {section === "Reports" && <>{button("Dismiss", remove("Dismiss this report?", () => docs.resolveReport(id, { action: "dismiss" })))}
          {button("Remove note", remove("Remove the note and close this report?", () => docs.resolveReport(id, { action: "remove", note: "Removed after a report" })), true, !item.document)}</>}
        {section === "Categories" && <>{button("Rename", () => edit(item))}
          {button("Delete", remove("Delete this category?", () => docs.deleteCategory(id)), true, !!item.documents)}</>}
        {section === "Tags" && <>{button("Rename or merge", () => edit(item))}
          {button("Delete", remove("Remove this tag from all notes?", () => docs.deleteTag(item.name)), true)}</>}
        {section === "Portfolio content" && <>{button("Edit", () => edit(item))}
          {button("Delete", remove("Delete this portfolio entry?", () => request(`/admin/portfolio/${id}`, { method: "DELETE" })), true)}</>}
        {section === "Android releases" && <>{button("Edit", () => edit(item))}
          {button("Make latest", remove("Set this release as latest?", () => json(`/app-versions/${id}/latest`, "PATCH", {})), false, item.isLatest || !item.isActive)}
          {button(item.isActive ? "Deactivate" : "Activate", remove("Change release availability?", () => json(`/app-versions/${id}`, "PATCH", { isActive: !item.isActive })))}
          {button("Delete", remove(`Delete version ${item.version}${item.managed ? " and its GitHub release and APK" : ""}?`, () => request(`/app-versions/${id}?confirm=${encodeURIComponent(item.version)}`, { method: "DELETE" })), true)}</>}
      </View>
    </View>;
  };
  return <Screen><ScrollView contentContainerStyle={{ padding: 16, gap: 12 }}>
    <Text style={{ color: colors.text, fontSize: 25, fontWeight: "800" }}>Admin dashboard</Text>
    <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 7 }}>{modules.map(m => button((m === section ? "● " : "") + m, () => changeSection(m)))}</View>
    <Text style={{ color: colors.text, fontSize: 21, fontWeight: "800" }}>{section}</Text>
    {message ? <Text accessibilityLiveRegion="polite" style={{ color: colors.accent }}>{message}</Text> : null}
    {section === "PDF moderation" && <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>{statuses.map(s => button((status === s ? "● " : "") + s, () => { setStatus(s); setPage(1); setReview(null); }))}</View>}
    {section === "Notes" && button("Add note", () => router.push("/admin/notes/new"))}
    {section === "Resume" && items[0]?.fileUrl && button("View current resume", () => Linking.openURL(absoluteAsset(items[0].fileUrl)))}
    {section === "Resume" && button("Upload PDF resume", async () => {
      const selected = await pickFile("application/pdf");
      if (selected && await confirm("Replace the website resume?")) run(() => request("/resume/upload", { method: "POST", body: multipart({}, "resume", selected) }));
    })}
    {["Categories", "Portfolio content", "Android releases"].includes(section) && !editing && button("Add", () => edit())}
    {editing && <View style={{ gap: 10 }}>
      {section === "Users" && <>{field("name", "Name")}{field("username", "Username")}{field("email", "Email")}</>}
      {["Categories", "Tags"].includes(section) && field("name", "Name")}
      {section === "Portfolio content" && <>
        {field("title", "Title")}{field("description", "Description", true)}{field("technologies", "Technologies, comma separated")}
        {field("githubLink", "GitHub link")}{field("liveLink", "Live link")}
        <Text style={{ color: colors.text }}>Featured</Text><Switch value={!!form.featured} onValueChange={v => setForm(f => ({ ...f, featured: v }))} />
        {button("Choose image", () => filePick("image"))}
      </>}
      {section === "Android releases" && <>
        {field("version", "Version")}{field("releaseTitle", "Release title")}{field("description", "Description", true)}
        {field("releaseType", "Release type (stable or beta)")}{field("releaseDate", "Release date (YYYY-MM-DD)")}
        <Text style={{ color: colors.text }}>Set latest</Text><Switch value={!!form.setLatest} onValueChange={v => setForm(f => ({ ...f, setLatest: v }))} />
        {!editing._id && button("Choose APK or import existing GitHub release", () => filePick("*/*"))}
      </>}
      {file && <Text style={{ color: colors.muted }}>{file.name || "Image selected"}</Text>}
      {button("Save", save)}{button("Cancel", () => setEditing(null))}
    </View>}
    {review && <View style={{ gap: 10 }}>
      <Text style={{ color: colors.text, fontWeight: "800" }}>{review.title} · {review.status}</Text>
      <Text style={{ color: colors.muted }}>{review.description}</Text>
      {(review.audit || []).map((entry, i) => <Text key={i} style={{ color: colors.muted }}>{entry.at ? new Date(entry.at).toLocaleDateString() : ""} · {entry.action} · {entry.reason}</Text>)}
      {button("Open PDF", () => router.push(`/doc/${review.slug}`))}
      {field("reason", "Reason for rejection or removal", true)}
      {["pending", "rejected"].includes(review.status) && button("Approve", docAction("approve"))}
      {review.status === "pending" && button("Reject", docAction("reject"), true)}
      {review.status === "approved" && button("Unpublish", docAction("unpublish"))}
      {review.status === "removed" ? button("Restore", docAction("restore")) : button("Remove", docAction("remove"), true)}
      {button("Close review", () => setReview(null))}
    </View>}
    {loading || busy ? <ActivityIndicator color={colors.accent} /> : section === "Overview" ?
      items.map(item => <View key="stats" style={{ gap: 10 }}>{Object.entries(item).map(([k, v]) => <Text key={k} style={{ color: colors.text, fontSize: 17 }}>{k}: {String(v)}</Text>)}</View>) :
      items.length ? items.map(card) : <Text style={{ color: colors.muted }}>No items yet.</Text>}
    {section === "PDF moderation" && <View style={{ flexDirection: "row", gap: 8 }}>
      {button("Previous", () => setPage(p => p - 1), false, page === 1)}
      {button("Next", () => setPage(p => p + 1), false, items.length < 25)}
    </View>}
    {button("Refresh", load)}
  </ScrollView></Screen>;
}
