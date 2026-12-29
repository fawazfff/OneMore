// Forgot password helpers. Pure pieces live here so unit tests can
// cover them without a database. The code itself is never stored or
// logged: the database keeps only a salted hash (see index.js).

export const RESET_CODE_TTL_MS = 15 * 60 * 1000;
export const RESET_MAX_ATTEMPTS = 5;
export const RESET_GENERIC_MESSAGE =
  "If that email has an account, we sent a code. Check your inbox.";

// Six digits from the crypto RNG, rejection sampled so every code from
// 000000 to 999999 is equally likely. Leading zeros are kept.
export function generateResetCode() {
  const buf = new Uint32Array(1);
  let n;
  do {
    crypto.getRandomValues(buf);
    n = buf[0];
  } while (n >= 4294000000); // largest multiple of 1,000,000 below 2^32
  return String(n % 1000000).padStart(6, "0");
}

export function isResetCodeFormat(value) {
  return /^[0-9]{6}$/.test(String(value || "").trim());
}

// The email: code big and plain, a reset link carrying the same code,
// the expiry, and a clear ignore line. No em dashes, short copy.
export function resetEmailContent({ email, code, origin, googleOnly }) {
  const link = `${origin}/reset?email=${encodeURIComponent(email)}&code=${encodeURIComponent(code)}`;
  const googleLine = googleOnly
    ? "You usually sign in with Google. This sets a password too, so either way works after."
    : "";
  const textContent = [
    "Your One More code is:",
    "",
    code,
    "",
    "Enter it in the app to set a new password. It works for 15 minutes and only once.",
    "",
    `Or open this link: ${link}`,
    ...(googleLine ? ["", googleLine] : []),
    "",
    "If you did not ask for this, ignore this email. Your password stays the same.",
  ].join("\n");
  const htmlContent =
    '<div style="font-family:-apple-system,Segoe UI,Roboto,Helvetica,Arial,sans-serif;color:#2B1A0E;background:#FFF6E9;padding:28px 20px">' +
    '<div style="max-width:440px;margin:0 auto;background:#FFFFFF;border:1.5px solid #F3E2C8;border-radius:24px;padding:28px 26px">' +
    '<p style="font-size:19px;font-weight:800;margin:0 0 6px">One More</p>' +
    '<p style="margin:0 0 18px;color:#6B4A33">Your code to set a new password:</p>' +
    `<p style="font-size:44px;font-weight:900;letter-spacing:8px;text-align:center;margin:0 0 18px;color:#A84302">${code}</p>` +
    '<p style="margin:0 0 16px">Enter it in the app. It works for 15 minutes and only once.</p>' +
    `<p style="margin:0 0 16px"><a href="${link}" style="display:inline-block;background:#FF8A1E;color:#2B1200;font-weight:800;text-decoration:none;padding:13px 22px;border-radius:999px">Set a new password</a></p>` +
    (googleLine ? `<p style="margin:0 0 16px;color:#6B4A33">${googleLine}</p>` : "") +
    '<p style="margin:0;color:#6B4A33">If you did not ask for this, ignore this email. Your password stays the same.</p>' +
    "</div></div>";
  return { subject: "Your One More code", textContent, htmlContent, link };
}
