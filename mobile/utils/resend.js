// Outcome of "resend verification email" as something a screen can show directly.
// Uses only the existing POST /auth/resend-verification endpoint; the server owns the rate limit (429) and the
// "already verified" check (400), so their messages are shown as they come back.
export const RESEND_COOLDOWN_SECONDS = 60; // UI courtesy only; the server enforces the real limit

export const runResend = async (resendFn) => {
  try {
    const data = await resendFn();
    return { status: "success", message: data?.message || "Verification email sent. Check your inbox and spam folder." };
  } catch (error) {
    if (error?.status === 400 && /already verified/i.test(error.message || "")) {
      return { status: "verified", message: error.message };
    }
    return { status: "error", message: error?.message || "Could not send the email. Please try again." };
  }
};
