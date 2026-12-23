
import { useEffect, useState } from "react";
import { useRouter } from "expo-router";
import { ActivityIndicator, Text, TouchableOpacity, View } from "react-native";
import KeyboardForm, { FormInput } from "../components/KeyboardForm.jsx";
import Screen from "../components/Screen.jsx";
import { useAppTheme } from "../context/ThemeContext.jsx";
import { sendReset, verifyReset, finishReset } from "../services/auth.js";

export default function ForgotPassword() {
  const { colors } = useAppTheme();
  const router = useRouter();
  const [step, setStep] = useState("email");
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [token, setToken] = useState("");
  const [sent, setSent] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const remaining = Math.max(0, Math.ceil((sent + 120000 - now) / 1000));
  const run = async action => {
    setBusy(true); setError("");
    try { await action(); } catch (e) { setError(e.message); } finally { setBusy(false); }
  };
  const send = async () => { await sendReset(email.trim()); setSent(Date.now()); setCode(""); setStep("code"); };
  const submit = () => run(async () => {
    if (step === "email") return send();
    if (step === "code") { const data = await verifyReset(email.trim(), code); setToken(data.resetToken); setStep("password"); return; }
    if (password.length < 8 || password !== confirm) throw new Error("Use at least 8 characters and matching passwords.");
    await finishReset(email.trim(), token, password); setToken(""); setStep("done");
  });
  const input = { color: colors.text, borderColor: colors.border, borderWidth: 1, borderRadius: 10, padding: 12 };
  const button = { backgroundColor: colors.accent, padding: 14, borderRadius: 12, alignItems: "center" };
  const field = (value, change, placeholder, props = {}) => <FormInput style={input} value={value} onChangeText={change} placeholder={placeholder} placeholderTextColor={colors.muted} {...props} />;
  return <Screen><KeyboardForm contentContainerStyle={{ padding: 24, gap: 12 }}>
    <Text style={{ color: colors.text, fontSize: 26, fontWeight: "800" }}>Reset password</Text>
    {step === "email" && field(email, setEmail, "Email", { keyboardType: "email-address", autoCapitalize: "none" })}
    {step === "code" && <><Text style={{ color: colors.muted }}>If an account exists, a code was sent. It expires in 10 minutes.</Text>{field(code, v => setCode(v.replace(/\D/g, "")), "Six-digit code", { keyboardType: "number-pad", maxLength: 6 })}</>}
    {step === "password" && <>{field(password, setPassword, "New password", { secureTextEntry: true })}{field(confirm, setConfirm, "Confirm password", { secureTextEntry: true })}</>}
    {error ? <Text style={{ color: colors.danger }}>{error}</Text> : null}
    {step === "done" ? <Text style={{ color: colors.text }}>Password updated successfully.</Text> :
      <TouchableOpacity style={button} disabled={busy} onPress={submit}>{busy ? <ActivityIndicator /> : <Text style={{ color: colors.accentText }}>{step === "email" ? "Send code" : step === "code" ? "Verify code" : "Update password"}</Text>}</TouchableOpacity>}
    {step === "code" && <TouchableOpacity disabled={busy || remaining > 0} onPress={() => run(send)}><Text style={{ color: colors.accent }}>Resend {remaining ? `(${remaining}s)` : "code"}</Text></TouchableOpacity>}
    <TouchableOpacity onPress={() => router.replace("/login")}><Text style={{ color: colors.accent }}>Back to login</Text></TouchableOpacity>
  </KeyboardForm></Screen>;
}
