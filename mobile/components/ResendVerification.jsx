import { useEffect, useState } from "react";
import { ActivityIndicator, StyleSheet, Text, TouchableOpacity, View } from "react-native";
import { useAuth } from "../context/AuthContext.jsx";
import { useAppTheme } from "../context/ThemeContext.jsx";
import { radius } from "../constants/theme.js";
import { RESEND_COOLDOWN_SECONDS, runResend } from "../utils/resend.js";

// "Resend verification email" with loading, success and error states. Needs a signed-in user
// (the endpoint is protected), which is the case right after signup.
export default function ResendVerification() {
  const { resendVerification } = useAuth();
  const { colors } = useAppTheme();
  const styles = getStyles(colors);
  const [state, setState] = useState({ status: "idle", message: "" }); // idle | sending | success | verified | error
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = setTimeout(() => setCooldown((value) => value - 1), 1000);
    return () => clearTimeout(timer);
  }, [cooldown]);

  const send = async () => {
    setState({ status: "sending", message: "" });
    const outcome = await runResend(resendVerification);
    setState(outcome);
    if (outcome.status === "success") setCooldown(RESEND_COOLDOWN_SECONDS);
  };

  const disabled = state.status === "sending" || state.status === "verified" || cooldown > 0;
  const color = state.status === "error" ? colors.danger : colors.success;

  return (
    <View style={styles.wrap}>
      <TouchableOpacity style={[styles.button, disabled && { opacity: 0.55 }]} onPress={send} disabled={disabled} accessibilityRole="button" accessibilityLabel="Resend verification email">
        {state.status === "sending" ? <ActivityIndicator color={colors.accent} /> : (
          <Text style={styles.buttonText}>{cooldown > 0 ? `Resend available in ${cooldown}s` : "Resend verification email"}</Text>
        )}
      </TouchableOpacity>
      {state.message ? <Text style={[styles.message, { color }]} accessibilityLiveRegion="polite">{state.message}</Text> : null}
    </View>
  );
}

const getStyles = (colors) =>
  StyleSheet.create({
    wrap: { gap: 8 },
    button: { borderWidth: 1, borderColor: colors.accent, borderRadius: radius.pill, padding: 13, alignItems: "center", justifyContent: "center", minHeight: 46 },
    buttonText: { color: colors.accent, fontWeight: "800" },
    message: { fontSize: 13, textAlign: "center" },
  });
