
const RESEND_API_URL = 'https://api.resend.com/emails';

const isEmailConfigured = () => {
  return Boolean(
    process.env.RESEND_API_KEY &&
    process.env.EMAIL_FROM
  );
};

const clientUrl = () => {
  return (process.env.CLIENT_URL || 'http://localhost:5173').replace(/\/$/, '');
};

export const sendEmail = async ({ to, subject, text, html, replyTo }) => {
  if (!isEmailConfigured()) {
    throw new Error('Resend email configuration is missing.');
  }

  const response = await fetch(RESEND_API_URL, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      from: process.env.EMAIL_FROM,
      to: Array.isArray(to) ? to : [to],
      subject,
      text,
      ...(html ? { html } : {}),
      ...(replyTo ? { reply_to: replyTo } : {})
    }),
    signal: AbortSignal.timeout(15000)
  });

  const result = await response.json().catch(() => ({}));

  if (!response.ok) {
    console.error('Resend API error:', response.status, result);
    throw new Error(
      result.message || `Email delivery failed (${response.status}).`
    );
  }

  return result;
};

export const sendVerificationEmail = async (user, rawToken) => {
  if (!isEmailConfigured()) {
    throw new Error('Resend email configuration is missing.');
  }

  const expiresMinutes = Number(
    process.env.EMAIL_VERIFICATION_EXPIRES_MINUTES || 60
  );

  const verifyLink = `${clientUrl()}/verify-email/${rawToken}`;

  await sendEmail({
    to: user.email,
    subject: 'Verify your email address',
    text: `Hi ${user.name},

Please verify your email address by visiting the link below:

${verifyLink}

This link expires in ${expiresMinutes} minutes.
If you did not create this account, you can safely ignore this email.`,
    html: `
      <p>Hi ${user.name},</p>
      <p>Please verify your email address by clicking the link below:</p>
      <p><a href="${verifyLink}">Verify my email</a></p>
      <p>This link expires in ${expiresMinutes} minutes.</p>
      <p>If you did not create this account, you can safely ignore this email.</p>
    `
  });

  return true;
};

export { isEmailConfigured };

export default {
  sendEmail,
  sendVerificationEmail,
  isEmailConfigured
};
