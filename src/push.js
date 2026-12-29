// Web Push for One More: VAPID signing (RFC 8292) and payload
// encryption (RFC 8291, aes128gcm) with WebCrypto only, so it runs in
// the Worker and in plain node tests. No dependencies.
//
// The VAPID private key lives only as a Cloudflare secret
// (VAPID_PRIVATE_KEY, base64url raw 32 bytes). The public key is
// handed to the browser so it can subscribe. Subscription endpoints
// are validated against known push services so the Worker can never
// be pointed at an arbitrary internal address.

import { dateInTimezone, endDate } from "./logic.js";

export const PUSH_TTL_SECONDS = 12 * 60 * 60;
// Evening streak reminder window, challenge local time. Once a day,
// never in quiet hours.
export const REMINDER_START_HOUR = 19;
export const QUIET_START_HOUR = 22;
export const QUIET_END_HOUR = 8;
// Approval waiting reminder: after 4 hours, before the 24 hour window ends.
export const APPROVAL_REMINDER_AFTER_MS = 4 * 60 * 60 * 1000;
export const APPROVAL_WINDOW_MS = 24 * 60 * 60 * 1000;
// Spam caps.
export const PUSH_DAILY_CAP = 30;
export const CHAT_PUSH_COOLDOWN_MS = 15 * 60 * 1000;

const PUSH_HOSTS = [
  "fcm.googleapis.com",
  "android.googleapis.com",
  "updates.push.services.mozilla.com",
  "web.push.apple.com",
];
const PUSH_HOST_SUFFIXES = [
  ".push.apple.com",
  ".notify.windows.com",
  ".push.services.mozilla.com",
];

export function isKnownPushHost(hostname) {
  const host = String(hostname || "").toLowerCase();
  return PUSH_HOSTS.includes(host)
    || PUSH_HOST_SUFFIXES.some((suffix) => host.endsWith(suffix));
}

export function base64UrlEncode(bytes) {
  const buf = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  let binary = "";
  for (const b of buf) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function base64UrlDecode(text) {
  const clean = String(text || "").replace(/-/g, "+").replace(/_/g, "/");
  const padded = clean + "=".repeat((4 - (clean.length % 4)) % 4);
  const binary = atob(padded);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function concatBytes(...parts) {
  const total = parts.reduce((sum, p) => sum + p.length, 0);
  const out = new Uint8Array(total);
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}

// Validate a PushSubscription JSON from the browser. Returns a plain
// error string, or null and the cleaned subscription.
export function validateSubscription(input) {
  if (!input || typeof input !== "object") return { error: "That notification subscription does not look right." };
  const endpoint = String(input.endpoint || "").trim();
  if (!endpoint || endpoint.length > 1024) return { error: "That notification subscription does not look right." };
  let url;
  try { url = new URL(endpoint); } catch { return { error: "That notification subscription does not look right." }; }
  if (url.protocol !== "https:" || url.username || url.password) {
    return { error: "That notification subscription does not look right." };
  }
  if (!isKnownPushHost(url.hostname)) {
    return { error: "That notification service is not supported." };
  }
  const keys = input.keys || {};
  let p256dh;
  let auth;
  try {
    p256dh = base64UrlDecode(String(keys.p256dh || ""));
    auth = base64UrlDecode(String(keys.auth || ""));
  } catch {
    return { error: "That notification subscription does not look right." };
  }
  // p256dh is an uncompressed P-256 point: 0x04 || x(32) || y(32).
  if (p256dh.length !== 65 || p256dh[0] !== 0x04) {
    return { error: "That notification subscription does not look right." };
  }
  if (auth.length < 16 || auth.length > 64) {
    return { error: "That notification subscription does not look right." };
  }
  return {
    subscription: {
      endpoint,
      keys: { p256dh: base64UrlEncode(p256dh), auth: base64UrlEncode(auth) },
    },
  };
}

async function hmacSha256(keyBytes, dataBytes) {
  const key = await crypto.subtle.importKey(
    "raw", keyBytes, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]
  );
  return new Uint8Array(await crypto.subtle.sign("HMAC", key, dataBytes));
}

// HKDF expand only; the extract step is a plain HMAC in RFC 8291.
async function hkdfExpand(prk, info, length) {
  const out = [];
  let previous = new Uint8Array(0);
  let produced = 0;
  for (let counter = 1; produced < length; counter++) {
    previous = await hmacSha256(prk, concatBytes(previous, info, new Uint8Array([counter])));
    out.push(previous);
    produced += previous.length;
  }
  return concatBytes(...out).slice(0, length);
}

const encoder = new TextEncoder();

// RFC 8291 aes128gcm encryption of one payload for one subscription.
export async function encryptPushPayload(subscription, plaintext) {
  const uaPublic = base64UrlDecode(subscription.keys.p256dh);
  const authSecret = base64UrlDecode(subscription.keys.auth);
  const salt = crypto.getRandomValues(new Uint8Array(16));

  const ephemeral = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]
  );
  const asPublic = new Uint8Array(await crypto.subtle.exportKey("raw", ephemeral.publicKey));
  const uaKey = await crypto.subtle.importKey(
    "raw", uaPublic, { name: "ECDH", namedCurve: "P-256" }, false, []
  );
  const ecdhSecret = new Uint8Array(
    await crypto.subtle.deriveBits({ name: "ECDH", public: uaKey }, ephemeral.privateKey, 256)
  );

  const prkKey = await hmacSha256(authSecret, ecdhSecret);
  const keyInfo = concatBytes(encoder.encode("WebPush: info"), new Uint8Array([0]), uaPublic, asPublic);
  const ikm = await hkdfExpand(prkKey, keyInfo, 32);
  const prk = await hmacSha256(salt, ikm);
  const cek = await hkdfExpand(prk, concatBytes(encoder.encode("Content-Encoding: aes128gcm"), new Uint8Array([0])), 16);
  const nonce = await hkdfExpand(prk, concatBytes(encoder.encode("Content-Encoding: nonce"), new Uint8Array([0])), 12);

  // Single record: payload plus the 0x02 final-record delimiter.
  const padded = concatBytes(encoder.encode(plaintext), new Uint8Array([2]));
  const aesKey = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["encrypt"]);
  const ciphertext = new Uint8Array(
    await crypto.subtle.encrypt({ name: "AES-GCM", iv: nonce, tagLength: 128 }, aesKey, padded)
  );

  const header = new Uint8Array(16 + 4 + 1 + asPublic.length);
  header.set(salt, 0);
  new DataView(header.buffer).setUint32(16, 4096);
  header[20] = asPublic.length;
  header.set(asPublic, 21);
  return concatBytes(header, ciphertext);
}

// VAPID JWT (ES256). Private key is raw 32 bytes, public raw 65 bytes,
// both base64url. Audience is the push service origin.
export async function vapidAuthorization(env, endpoint, nowMs = Date.now()) {
  const publicKey = String(env.VAPID_PUBLIC_KEY || "");
  const privateKey = String(env.VAPID_PRIVATE_KEY || "");
  if (!publicKey || !privateKey) return null;
  const pub = base64UrlDecode(publicKey);
  if (pub.length !== 65 || pub[0] !== 0x04) return null;
  const jwk = {
    kty: "EC",
    crv: "P-256",
    x: base64UrlEncode(pub.slice(1, 33)),
    y: base64UrlEncode(pub.slice(33, 65)),
    d: privateKey,
  };
  const key = await crypto.subtle.importKey(
    "jwk", jwk, { name: "ECDSA", namedCurve: "P-256" }, false, ["sign"]
  );
  const header = base64UrlEncode(encoder.encode(JSON.stringify({ typ: "JWT", alg: "ES256" })));
  const claims = base64UrlEncode(encoder.encode(JSON.stringify({
    aud: new URL(endpoint).origin,
    exp: Math.floor(nowMs / 1000) + 12 * 60 * 60,
    sub: String(env.VAPID_SUBJECT || "mailto:fawazsibrahim@gmail.com"),
  })));
  const signingInput = `${header}.${claims}`;
  const signature = new Uint8Array(await crypto.subtle.sign(
    { name: "ECDSA", hash: "SHA-256" }, key, encoder.encode(signingInput)
  ));
  return `vapid t=${signingInput}.${base64UrlEncode(signature)}, k=${publicKey}`;
}

export function pushConfigured(env) {
  return Boolean(env && env.VAPID_PUBLIC_KEY && env.VAPID_PRIVATE_KEY);
}

// Send one encrypted push. PUSH_STUB_URL exists so local tests can
// capture sends at a 127.0.0.1 stub and never touch a real push
// service; production leaves it unset, and only localhost is allowed.
export async function sendPush(env, subscription, payload, fetchImpl = fetch) {
  if (!pushConfigured(env)) return { ok: false, skipped: true, status: 0 };
  const checked = validateSubscription(subscription);
  if (checked.error) return { ok: false, gone: true, status: 0 };
  const body = await encryptPushPayload(checked.subscription, JSON.stringify(payload));
  const authorization = await vapidAuthorization(env, checked.subscription.endpoint);
  if (!authorization) return { ok: false, skipped: true, status: 0 };
  let target = checked.subscription.endpoint;
  const stub = String(env.PUSH_STUB_URL || "").replace(/\/+$/, "");
  if (stub && /^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(stub)) {
    target = `${stub}/push`;
  }
  const headers = {
    authorization,
    "content-encoding": "aes128gcm",
    "content-type": "application/octet-stream",
    ttl: String(PUSH_TTL_SECONDS),
    urgency: payload.urgency || "normal",
  };
  if (payload.tag) headers.topic = String(payload.tag).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 32);
  try {
    const res = await fetchImpl(target, { method: "POST", headers, body });
    return { ok: res.ok, status: res.status, gone: res.status === 404 || res.status === 410 };
  } catch {
    return { ok: false, status: 0 };
  }
}

// ---------- notification wording ----------
// Payloads stay minimal: first names the friend already sees, never
// chat text, notes, emails or video details.
function firstName(name) {
  return String(name || "Your friend").trim().split(/\s+/)[0] || "Your friend";
}

export function pushMessage(type, data = {}) {
  const name = firstName(data.fromName);
  const challengeUrl = data.challengeId ? `/#/challenge/${data.challengeId}` : "/#/home";
  switch (type) {
    case "proof_posted":
      return {
        title: `${name} posted proof`,
        body: "Watch the short clip and approve it so today counts.",
        url: challengeUrl, tag: `proof-${data.proofId || data.challengeId || "today"}`,
      };
    case "approval_waiting":
      return {
        title: `${name} is still waiting`,
        body: "Approve their proof before the 24 hours run out.",
        url: challengeUrl, tag: `approve-${data.proofId || data.challengeId || "today"}`,
      };
    case "approved":
      return {
        title: `${name} approved your proof`,
        body: "Today counts. Your streak is alive.",
        url: challengeUrl, tag: `approved-${data.proofId || data.challengeId || "today"}`,
      };
    case "nudge":
      return {
        title: `${name} nudged you`,
        body: "Post today's short clip. Ten seconds is enough.",
        url: "/#/record", tag: `nudge-${data.challengeId || "today"}`, urgency: "high",
      };
    case "invite":
      return {
        title: `${name} challenged you`,
        body: data.challengeName
          ? `${String(data.challengeName).slice(0, 60)}. Open One More to accept or decline.`
          : "Open One More to accept or decline.",
        url: "/#/friends", tag: `invite-${data.challengeId || "new"}`,
      };
    case "chat":
      return {
        title: `${name} sent you a message`,
        body: "Open One More to read it.",
        url: data.fromUserId ? `/#/chat/${data.fromUserId}` : "/#/friends",
        tag: `chat-${data.fromUserId || "friend"}`,
      };
    case "streak_risk":
      return {
        title: "Your streak is at risk",
        body: "Post today's short clip before midnight. Ten seconds is enough.",
        url: "/#/record", tag: `streak-${data.challengeId || "today"}`, urgency: "high",
      };
    case "test":
      return {
        title: "Notifications are on",
        body: "This is how One More will reach you when your friend posts.",
        url: "/#/home", tag: "test",
      };
    default:
      return { title: "One More", body: "Open One More to see what is new.", url: "/#/home", tag: "one-more" };
  }
}

// ---------- reminder selection (pure, unit tested) ----------

export function hourInTimezone(now, timeZone) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone, hour: "2-digit", hourCycle: "h23",
  }).formatToParts(now);
  return Number(parts.find((p) => p.type === "hour").value) % 24;
}

export function isQuietHour(hour) {
  return hour >= QUIET_START_HOUR || hour < QUIET_END_HOUR;
}

// candidates: [{ userId, challengeId, timezone, startDate,
//   durationDays, postedToday, out, pushEnabled, hasSubscription }]
// alreadySent: Set of dedupe keys already in push_log.
// Returns one reminder per user per challenge per local day, only in
// the evening window, never in quiet hours, never for people who
// posted, are out, opted out, or have no subscription.
export function selectStreakReminders(candidates, now, alreadySent = new Set()) {
  const out = [];
  for (const c of candidates || []) {
    if (!c || c.postedToday || c.out || !c.pushEnabled || !c.hasSubscription) continue;
    let today;
    let hour;
    try {
      today = dateInTimezone(now, c.timezone);
      hour = hourInTimezone(now, c.timezone);
    } catch { continue; }
    if (today < c.startDate || today > endDate(c.startDate, c.durationDays)) continue;
    if (hour < REMINDER_START_HOUR || isQuietHour(hour)) continue;
    const dedupeKey = `streak-risk:${c.challengeId}:${c.userId}:${today}`;
    if (alreadySent.has(dedupeKey)) continue;
    out.push({ userId: c.userId, challengeId: c.challengeId, dedupeKey, today });
  }
  return out;
}

// proofs: [{ proofId, challengeId, timezone, createdAt, approvedAt,
//   posterId, posterName, approverIds: [] }]
// One reminder per proof, only while approval is still possible and
// it is not quiet hours where the challenge lives.
export function selectApprovalReminders(proofs, now, alreadySent = new Set()) {
  const out = [];
  for (const p of proofs || []) {
    if (!p || p.approvedAt) continue;
    const age = now.getTime() - Date.parse(p.createdAt);
    if (!(age >= APPROVAL_REMINDER_AFTER_MS && age < APPROVAL_WINDOW_MS)) continue;
    let hour;
    try { hour = hourInTimezone(now, p.timezone); } catch { continue; }
    if (isQuietHour(hour)) continue;
    for (const approverId of p.approverIds || []) {
      if (!approverId || approverId === p.posterId) continue;
      const dedupeKey = `approval-waiting:${p.proofId}:${approverId}`;
      if (alreadySent.has(dedupeKey)) continue;
      out.push({
        userId: approverId, challengeId: p.challengeId, proofId: p.proofId,
        posterName: p.posterName, dedupeKey,
      });
    }
  }
  return out;
}
