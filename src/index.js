// One More: a single Cloudflare Worker serving the app, the API and auth.
// Data in D1 (binding DB), videos in KV (binding VIDEOS, see storage.js).

import {
  DURATION_DAYS, addDays, dayNumber, endDate, repsForDay, totalReps,
  dateInTimezone, msUntilMidnight, teamStreak, evaluateMembers,
  bestStreak, personalStreak, weekOf,
  validateUsername, normalizeUsername, usernameBase, friendshipPair, approvalStatus,
} from "./logic.js";
import { KvVideoStorage, MAX_VIDEO_BYTES } from "./storage.js";
import { verifyGoogleIdToken } from "./google-auth.js";
import {
  normalizeEmail, isValidEmail, validatePassword, hashPassword, verifyPassword,
} from "./password.js";
import { HTML, PRIVACY_HTML, MANIFEST, ICON_SVG, SERVICE_WORKER } from "./ui.js";
import {
  RESET_CODE_TTL_MS, RESET_MAX_ATTEMPTS, RESET_GENERIC_MESSAGE,
  generateResetCode, isResetCodeFormat, resetEmailContent,
} from "./reset.js";
import { ICON_192_PNG_B64, ICON_512_PNG_B64 } from "./icons.js";
import { OG_PNG_B64 } from "./og.js";
import {
  validateSubscription, sendPush, pushMessage, pushConfigured,
  selectStreakReminders, selectApprovalReminders,
  PUSH_DAILY_CAP, CHAT_PUSH_COOLDOWN_MS,
} from "./push.js";

const SESSION_DAYS = 30;
const VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime", "video/x-m4v", "video/3gpp", "video/mpeg"];
const AVATAR_TYPES = ["image/jpeg", "image/png", "image/webp"];

// The declared MIME type is client-controlled, so check the file header
// matches it before storing. MP4/MOV/M4V/3GP carry an ftyp box, WebM
// starts with the EBML header, MPEG with a start code.
export function videoMagicOk(type, head) {
  const ascii = (from, to) => String.fromCharCode(...head.slice(from, to));
  if (type === "video/webm") {
    return head[0] === 0x1a && head[1] === 0x45 && head[2] === 0xdf && head[3] === 0xa3;
  }
  if (type === "video/mpeg") {
    return head[0] === 0x00 && head[1] === 0x00 && head[2] === 0x01
      && (head[3] === 0xba || head[3] === 0xb3);
  }
  return head.length >= 12 && ascii(4, 8) === "ftyp" && /^[ -~]{4}$/.test(ascii(8, 12));
}
const MAX_AVATAR_BYTES = 2 * 1024 * 1024; // after the browser resizes to about 512px

function json(data, status = 200, extraHeaders = {}) {
  const headers = new Headers({ "content-type": "application/json; charset=utf-8", "cache-control": "no-store" });
  for (const [k, v] of Object.entries(extraHeaders)) {
    if (k === "set-cookie" && Array.isArray(v)) v.forEach((c) => headers.append("set-cookie", c));
    else headers.set(k, v);
  }
  return new Response(JSON.stringify(data), { status, headers });
}
function fail(message, status = 400) {
  return json({ error: message }, status);
}

// Security headers on every response, including errors, media and range
// replies. The CSP allows the app's own inline script and styles (single
// file frontend), Google Identity Services script and frame, Google
// profile photos, and same-origin/blob video. Nothing else loads.
const CSP = [
  "default-src 'self'",
  "script-src 'self' 'unsafe-inline' https://accounts.google.com",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob: https:",
  "media-src 'self' blob:",
  "connect-src 'self' https://accounts.google.com",
  "frame-src https://accounts.google.com",
  "worker-src 'self'",
  "manifest-src 'self'",
  "font-src 'self'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");
function withSecurity(response, request) {
  const headers = new Headers(response.headers);
  headers.set("content-security-policy", CSP);
  headers.set("x-content-type-options", "nosniff");
  // The reset link carries the code in its query string, so that page
  // sends no referrer at all. Everywhere else keeps the normal policy.
  headers.set("referrer-policy",
    new URL(request.url).pathname === "/reset" ? "no-referrer" : "strict-origin-when-cross-origin");
  headers.set("x-frame-options", "DENY");
  headers.set("permissions-policy", "camera=(self), microphone=(self), geolocation=(), payment=(), usb=()");
  headers.set("cross-origin-opener-policy", "same-origin-allow-popups");
  // Public preview/icon images must be loadable by other sites'
  // link-preview fetchers (Instagram, WhatsApp, X), so they opt out
  // of the same-origin resource policy that protects everything else.
  const publicImage = ["/og.png", "/icon-192.png", "/icon-512.png", "/icon.svg"]
    .includes(new URL(request.url).pathname);
  headers.set("cross-origin-resource-policy", publicImage ? "cross-origin" : "same-origin");
  if (new URL(request.url).protocol === "https:") {
    headers.set("strict-transport-security", "max-age=31536000; includeSubDomains");
  }
  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}
function etagFor(text) {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return `"v5-${text.length}-${h.toString(36)}"`;
}
function notModified(request, etag) {
  return request.headers.get("if-none-match") === etag;
}
function timingSafeEqual(a, b) {
  const left = String(a || "");
  const right = String(b || "");
  let diff = left.length ^ right.length;
  const len = Math.max(left.length, right.length);
  for (let i = 0; i < len; i++) {
    diff |= (left.charCodeAt(i) || 0) ^ (right.charCodeAt(i) || 0);
  }
  return diff === 0 && left.length > 0;
}
// Second CSRF layer: browsers send Origin on POSTs. When present it must
// be this origin. Requests with no Origin or Referer (curl, tests) still
// need the CSRF token, which a cross-site form cannot read.
function originOk(request) {
  const origin = request.headers.get("origin");
  const expected = new URL(request.url).origin;
  if (origin) return origin === expected;
  const referer = request.headers.get("referer");
  if (referer) {
    try { return new URL(referer).origin === expected; } catch { return false; }
  }
  return true;
}
class HttpError extends Error {
  constructor(message, status) { super(message); this.status = status; }
}
async function readJson(request, maxBytes = 65536) {
  const declared = Number(request.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new HttpError("That request is too large.", 413);
  const text = await request.text().catch(() => "");
  if (text.length > maxBytes) throw new HttpError("That request is too large.", 413);
  if (!text) return {};
  try {
    const parsed = JSON.parse(text);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed) ? parsed : {};
  } catch { return {}; }
}
function cleanInviteUsername(value) {
  const username = normalizeUsername(String(value || "").slice(0, 32));
  return validateUsername(username) ? null : username;
}
function randomToken(bytes = 32) {
  const buf = new Uint8Array(bytes);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => b.toString(16).padStart(2, "0")).join("");
}
async function sha256(text) {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
function inviteCode() {
  const alphabet = "ABCDEFGHJKMNPQRSTUVWXYZ23456789"; // no lookalike letters
  const buf = new Uint8Array(6);
  crypto.getRandomValues(buf);
  return [...buf].map((b) => alphabet[b % alphabet.length]).join("");
}
function parseCookies(request) {
  const out = {};
  for (const part of (request.headers.get("cookie") || "").split(";")) {
    const i = part.indexOf("=");
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}
function cookie(name, value, request, { httpOnly = true, maxAge = SESSION_DAYS * 86400 } = {}) {
  const secure = new URL(request.url).protocol === "https:" ? "; Secure" : "";
  return `${name}=${encodeURIComponent(value)}; Path=/; Max-Age=${maxAge}; SameSite=Lax${httpOnly ? "; HttpOnly" : ""}${secure}`;
}

// ---------- sessions ----------
async function createSession(env, request, userId) {
  const token = randomToken();
  const csrf = randomToken(16);
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 86400000);
  // Rotate on every sign-in: any session this browser presented before
  // login is killed, and expired sessions for the user are swept.
  const presented = parseCookies(request).om_session;
  const statements = [
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ? AND expires_at < ?")
      .bind(userId, now.toISOString()),
    env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
      .bind(await sha256(token + (env.SESSION_SECRET || "")), userId, expires.toISOString(), now.toISOString()),
  ];
  if (presented) {
    statements.unshift(env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?")
      .bind(await sha256(presented + (env.SESSION_SECRET || ""))));
  }
  await env.DB.batch(statements);
  return [
    cookie("om_session", token, request),
    cookie("om_csrf", csrf, request, { httpOnly: false }),
  ];
}

async function currentUser(env, request) {
  const token = parseCookies(request).om_session;
  if (!token) return null;
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.picture, u.username, u.bio, u.avatar_key, u.push_enabled, s.expires_at
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`
  ).bind(await sha256(token + (env.SESSION_SECRET || ""))).first();
  if (!row) return null;
  if (new Date(row.expires_at) < new Date()) return null;
  await ensureUsername(env, row);
  return publicUser(row);
}

function csrfOk(request) {
  const cookies = parseCookies(request);
  const header = request.headers.get("x-csrf-token");
  return Boolean(cookies.om_csrf && header && timingSafeEqual(cookies.om_csrf, header));
}

// An uploaded photo wins, then the Google photo, then initials in the UI.
// The version in the URL is the tail of the KV key, so a new photo gets a
// new URL and caches never serve the old face.
function pictureOf(row) {
  if (!row) return null;
  if (row.avatar_key) {
    const version = String(row.avatar_key).split("/").at(-1);
    return `/avatars/${encodeURIComponent(row.id)}?v=${encodeURIComponent(version)}`;
  }
  return row.picture || null;
}

function publicUser(row) {
  if (!row) return null;
  return {
    id: row.id, email: row.email, name: row.name, picture: pictureOf(row),
    username: row.username || null, bio: row.bio || null,
    hasUploadedPhoto: Boolean(row.avatar_key),
    pushEnabled: row.push_enabled === undefined ? true : Boolean(row.push_enabled),
  };
}

// Every account gets a username, generated from their name or email the
// first time we see them without one. They can change it in Edit profile.
async function ensureUsername(env, row) {
  if (!row || row.username) return row;
  const base = usernameBase(row.name, row.email);
  for (let attempt = 0; attempt < 50; attempt++) {
    const candidate = attempt === 0 ? base : `${base.slice(0, 24 - String(attempt).length - 1)}_${attempt}`;
    try {
      const res = await env.DB.prepare(
        "UPDATE users SET username = ? WHERE id = ? AND username IS NULL"
      ).bind(candidate, row.id).run();
      if (res.meta && res.meta.changes) { row.username = candidate; return row; }
      const fresh = await env.DB.prepare("SELECT username FROM users WHERE id = ?").bind(row.id).first();
      if (fresh && fresh.username) { row.username = fresh.username; return row; }
    } catch {
      // Unique index: somebody else holds that name. Try the next suffix.
    }
  }
  return row;
}

async function addFriendship(env, aId, bId) {
  if (!aId || !bId || aId === bId) return false;
  const [low, high] = friendshipPair(aId, bId);
  const res = await env.DB.prepare(
    "INSERT INTO friendships (user_low, user_high, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING"
  ).bind(low, high, new Date().toISOString()).run();
  return Boolean(res.meta && res.meta.changes);
}

async function areFriends(env, aId, bId) {
  if (!aId || !bId || aId === bId) return false;
  const [low, high] = friendshipPair(aId, bId);
  const row = await env.DB.prepare(
    "SELECT 1 AS ok FROM friendships WHERE user_low = ? AND user_high = ?"
  ).bind(low, high).first();
  return Boolean(row);
}

async function userByUsername(env, username) {
  return env.DB.prepare("SELECT * FROM users WHERE username = ?")
    .bind(normalizeUsername(username)).first();
}

// ---------- challenge helpers ----------
async function getChallenge(env, id) {
  return env.DB.prepare("SELECT * FROM challenges WHERE id = ?").bind(id).first();
}
async function isMember(env, challengeId, userId) {
  const row = await env.DB.prepare("SELECT 1 AS ok FROM members WHERE challenge_id = ? AND user_id = ?")
    .bind(challengeId, userId).first();
  return Boolean(row);
}

async function challengeState(env, challenge, user, origin) {
  const today = dateInTimezone(new Date(), challenge.timezone);
  const start = challenge.start_date;
  const end = endDate(start, challenge.duration_days);
  const phase = today < start ? "before" : today > end ? "finished" : "active";
  const day = Math.min(Math.max(dayNumber(start, today), 1), challenge.duration_days);

  const memberRows = (await env.DB.prepare(
    `SELECT u.id, u.name, u.picture, u.username, u.bio, u.avatar_key, m.joined_at FROM members m
     JOIN users u ON u.id = m.user_id WHERE m.challenge_id = ? ORDER BY m.joined_at`
  ).bind(challenge.id).all()).results;

  const proofRows = (await env.DB.prepare(
    "SELECT id, user_id, day_date, note, created_at, updated_at, approved_by, approved_at, auto_approved FROM proofs WHERE challenge_id = ?"
  ).bind(challenge.id).all()).results;

  const nowMs = Date.now();
  const proofsByUser = new Map(memberRows.map((m) => [m.id, []]));
  const pendingByUser = new Map(memberRows.map((m) => [m.id, []]));
  const todayProofByUser = new Map();
  for (const p of proofRows) {
    p.status = approvalStatus(p, nowMs);
    if (!proofsByUser.has(p.user_id)) proofsByUser.set(p.user_id, []);
    if (!pendingByUser.has(p.user_id)) pendingByUser.set(p.user_id, []);
    if (p.status === "approved") proofsByUser.get(p.user_id).push(p.day_date);
    if (p.status === "pending") pendingByUser.get(p.user_id).push(p.day_date);
    if (p.day_date === today) todayProofByUser.set(p.user_id, p);
  }

  const evaluated = evaluateMembers(
    memberRows.map((m) => ({
      userId: m.id,
      joinedDate: dateInTimezone(new Date(m.joined_at), challenge.timezone),
      proofDates: proofsByUser.get(m.id) || [],
      pendingDates: pendingByUser.get(m.id) || [],
    })),
    {
      startDate: start,
      durationDays: challenge.duration_days,
      startReps: challenge.start_reps,
      dailyIncrease: challenge.daily_increase,
    },
    today
  );
  const evalByUser = new Map(evaluated.members.map((m) => [m.userId, m]));

  const nudges = (await env.DB.prepare(
    `SELECT n.id, u.name AS from_name FROM nudges n JOIN users u ON u.id = n.from_user
     WHERE n.challenge_id = ? AND n.to_user = ? AND n.seen_at IS NULL ORDER BY n.created_at DESC LIMIT 5`
  ).bind(challenge.id, user.id).all()).results;

  return {
    id: challenge.id,
    name: challenge.name,
    exercise: challenge.activity || challenge.exercise,
    activity: challenge.activity || challenge.exercise,
    unit: challenge.unit || challenge.activity || challenge.exercise,
    stake: challenge.stake,
    timezone: challenge.timezone,
    startDate: start,
    endDate: end,
    startReps: challenge.start_reps,
    dailyIncrease: challenge.daily_increase,
    durationDays: challenge.duration_days,
    today,
    phase,
    dayNumber: day,
    repsToday: repsForDay(day, challenge.start_reps, challenge.daily_increase),
    repsOnLastDay: repsForDay(challenge.duration_days, challenge.start_reps, challenge.daily_increase),
    totalReps: totalReps(challenge.duration_days, challenge.start_reps, challenge.daily_increase),
    msToMidnight: phase === "active" ? msUntilMidnight(new Date(), challenge.timezone) : 0,
    streak: teamStreak(evaluated.completeDates, today > end ? end : today, start),
    bestStreak: bestStreak(evaluated.completeDates),
    completeDatesCount: evaluated.completeDates.length,
    week: weekOf(today).map((date) => ({
      date,
      complete: evaluated.completeDates.includes(date),
      isToday: date === today,
      isFuture: date > today,
    })),
    winner: evaluated.winnerId,
    restaurant: challenge.restaurant,
    inviteCode: challenge.invite_code,
    inviteUrl: `${origin}/join/${challenge.invite_code}`,
    nudgesForMe: nudges.map((n) => ({ id: n.id, fromName: n.from_name })),
    pendingApprovals: proofRows
      .filter((p) => p.status === "pending" && p.user_id !== user.id)
      .map((p) => ({
        proofId: p.id, userId: p.user_id, dayDate: p.day_date,
        name: (memberRows.find((m) => m.id === p.user_id) || {}).name || "Your friend",
      })),
    solo: memberRows.length < 2,
    members: memberRows.map((m) => {
      const e = evalByUser.get(m.id);
      const proof = todayProofByUser.get(m.id);
      return {
        userId: m.id,
        name: m.name,
        username: m.username || null,
        picture: pictureOf(m),
        isMe: m.id === user.id,
        out: e.out,
        outDate: e.outDate,
        postedToday: e.postedToday,
        approvedToday: e.approvedToday,
        pendingToday: e.pendingToday,
        repsDone: e.repsDone,
        daysPosted: e.daysPosted,
        streak: personalStreak(proofsByUser.get(m.id) || [], today > end ? end : today),
        todayProof: proof ? {
          id: proof.id, note: proof.note, createdAt: proof.created_at,
          status: proof.status, autoApproved: Boolean(proof.auto_approved),
          canApprove: proof.status === "pending" && m.id !== user.id,
        } : null,
      };
    }),
  };
}


// ---------- push notifications ----------
// One place decides whether a push goes out: opt-out, subscription
// presence, dedupe key, per-actor cooldown and a daily cap all live
// here. Payloads come from pushMessage and stay minimal. Sends are
// best effort; a dead endpoint (404/410) is deleted.
async function notifyUser(env, userId, type, data = {}, options = {}) {
  try {
    if (!userId || !pushConfigured(env)) return { sent: 0, skipped: true };
    const target = await env.DB.prepare(
      "SELECT id, push_enabled FROM users WHERE id = ?"
    ).bind(userId).first();
    if (!target || !target.push_enabled) return { sent: 0, skipped: true };
    const subs = (await env.DB.prepare(
      "SELECT id, endpoint, p256dh, auth FROM push_subscriptions WHERE user_id = ?"
    ).bind(userId).all()).results;
    if (!subs.length) return { sent: 0, skipped: true };

    const now = new Date();
    if (options.cooldownMs && options.actorId) {
      const recent = await env.DB.prepare(
        `SELECT 1 AS ok FROM push_log WHERE user_id = ? AND actor_id = ? AND type = ?
         AND created_at >= ? LIMIT 1`
      ).bind(userId, options.actorId, type,
        new Date(now.getTime() - options.cooldownMs).toISOString()).first();
      if (recent) return { sent: 0, skipped: true, cooldown: true };
    }
    const dayCount = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM push_log WHERE user_id = ? AND created_at >= ?"
    ).bind(userId, new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString()).first();
    if (dayCount && dayCount.n >= PUSH_DAILY_CAP) return { sent: 0, skipped: true, capped: true };

    // Claim the dedupe key before sending so a cron retry or double
    // tap can never send the same reminder twice.
    try {
      await env.DB.prepare(
        "INSERT INTO push_log (id, user_id, actor_id, type, dedupe_key, created_at) VALUES (?, ?, ?, ?, ?, ?)"
      ).bind(crypto.randomUUID(), userId, options.actorId || null, type,
        options.dedupeKey || null, now.toISOString()).run();
    } catch {
      return { sent: 0, skipped: true, duplicate: true };
    }

    const payload = pushMessage(type, data);
    let sent = 0;
    for (const sub of subs) {
      const result = await sendPush(env, {
        endpoint: sub.endpoint,
        keys: { p256dh: sub.p256dh, auth: sub.auth },
      }, payload);
      if (result.ok) sent++;
      if (result.gone) {
        await env.DB.prepare("DELETE FROM push_subscriptions WHERE id = ?").bind(sub.id).run().catch(() => {});
      }
    }
    return { sent };
  } catch {
    return { sent: 0, skipped: true };
  }
}

function notifyLater(ctx, env, userId, type, data, options) {
  const job = notifyUser(env, userId, type, data, options);
  if (ctx && ctx.waitUntil) ctx.waitUntil(job.catch(() => {}));
  return job;
}

// Cron work: evening streak reminders and approval waiting reminders.
// Selection rules are pure in push.js; this gathers candidates and
// sends through notifyUser so opt-out, caps and dedupe still apply.
export async function runPushReminders(env, now = new Date()) {
  const summary = { streakReminders: 0, approvalReminders: 0 };
  if (!pushConfigured(env)) return summary;

  const challengeRows = (await env.DB.prepare("SELECT * FROM challenges").all()).results;
  const candidates = [];
  const approvalProofs = [];
  for (const challenge of challengeRows) {
    const today = dateInTimezone(now, challenge.timezone);
    if (today < challenge.start_date || today > endDate(challenge.start_date, challenge.duration_days)) {
      // Still check pending approvals from the final day below.
    }
    const memberRows = (await env.DB.prepare(
      `SELECT u.id, u.name, u.push_enabled, m.joined_at,
              EXISTS(SELECT 1 FROM push_subscriptions ps WHERE ps.user_id = u.id) AS has_sub
       FROM members m JOIN users u ON u.id = m.user_id WHERE m.challenge_id = ?`
    ).bind(challenge.id).all()).results;
    if (!memberRows.length) continue;
    const proofRows = (await env.DB.prepare(
      "SELECT id, user_id, day_date, created_at, approved_at FROM proofs WHERE challenge_id = ?"
    ).bind(challenge.id).all()).results;
    const evaluated = evaluateMembers(
      memberRows.map((m) => ({
        userId: m.id,
        joinedDate: dateInTimezone(new Date(m.joined_at), challenge.timezone),
        proofDates: proofRows.filter((p) => p.user_id === m.id && p.approved_at).map((p) => p.day_date),
        pendingDates: proofRows.filter((p) => p.user_id === m.id && !p.approved_at).map((p) => p.day_date),
      })),
      {
        startDate: challenge.start_date,
        durationDays: challenge.duration_days,
        startReps: challenge.start_reps,
        dailyIncrease: challenge.daily_increase,
      },
      today
    );
    const evalByUser = new Map(evaluated.members.map((m) => [m.userId, m]));
    for (const m of memberRows) {
      const e = evalByUser.get(m.id);
      candidates.push({
        userId: m.id, challengeId: challenge.id, timezone: challenge.timezone,
        startDate: challenge.start_date, durationDays: challenge.duration_days,
        postedToday: Boolean(e && e.postedToday), out: Boolean(e && e.out),
        pushEnabled: Boolean(m.push_enabled), hasSubscription: Boolean(m.has_sub),
      });
    }
    for (const proof of proofRows) {
      if (proof.approved_at) continue;
      const poster = memberRows.find((m) => m.id === proof.user_id);
      approvalProofs.push({
        proofId: proof.id, challengeId: challenge.id, timezone: challenge.timezone,
        createdAt: proof.created_at, approvedAt: proof.approved_at,
        posterId: proof.user_id, posterName: poster ? poster.name : "Your friend",
        approverIds: memberRows.filter((m) => m.id !== proof.user_id).map((m) => m.id),
      });
    }
  }

  const sentRows = (await env.DB.prepare(
    "SELECT dedupe_key FROM push_log WHERE dedupe_key IS NOT NULL AND created_at >= ?"
  ).bind(new Date(now.getTime() - 48 * 60 * 60 * 1000).toISOString()).all()).results;
  const alreadySent = new Set(sentRows.map((r) => r.dedupe_key));

  for (const reminder of selectStreakReminders(candidates, now, alreadySent)) {
    const result = await notifyUser(env, reminder.userId, "streak_risk",
      { challengeId: reminder.challengeId }, { dedupeKey: reminder.dedupeKey });
    if (result.sent) summary.streakReminders++;
  }
  for (const reminder of selectApprovalReminders(approvalProofs, now, alreadySent)) {
    const result = await notifyUser(env, reminder.userId, "approval_waiting",
      { challengeId: reminder.challengeId, proofId: reminder.proofId, fromName: reminder.posterName },
      { dedupeKey: reminder.dedupeKey });
    if (result.sent) summary.approvalReminders++;
  }
  return summary;
}

// ---------- auth routes ----------
// Rate limiting for password auth: at most 10 failed attempts for one
// email and IP pair in 15 minutes. Every attempt is recorded with its
// outcome, but only failures count towards the limit, so signing in
// fine a few times never locks a real user out.
const AUTH_WINDOW_MS = 15 * 60 * 1000;
const AUTH_MAX_FAILURES = 10;

function clientIp(request) {
  return request.headers.get("cf-connecting-ip")
    || (request.headers.get("x-forwarded-for") || "").split(",")[0].trim()
    || "unknown";
}

async function attemptCount(env, key, ip, failuresOnly = true) {
  const since = new Date(Date.now() - AUTH_WINDOW_MS).toISOString();
  const row = await env.DB.prepare(
    `SELECT COUNT(*) AS n FROM auth_attempts WHERE email = ? AND ip = ? ${failuresOnly ? "AND success = 0" : ""} AND created_at >= ?`
  ).bind(key, ip, since).first();
  return row ? row.n : 0;
}
async function authRateLimited(env, email, ip) {
  return (await attemptCount(env, email, ip)) >= AUTH_MAX_FAILURES;
}

async function recordAuthAttempt(env, email, ip, success) {
  const now = new Date();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO auth_attempts (id, email, ip, created_at, success) VALUES (?, ?, ?, ?, ?)"
    ).bind(crypto.randomUUID(), String(email).slice(0, 254), String(ip).slice(0, 64), now.toISOString(), success ? 1 : 0),
    // Old attempts are no use to anyone. Keep the table small.
    env.DB.prepare("DELETE FROM auth_attempts WHERE created_at < ?")
      .bind(new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString()),
  ]);
}

// Counts for keys that span IPs (per email) and IPs that span keys
// (per IP), used by password reset rate limits.
async function attemptCountForKey(env, key) {
  const since = new Date(Date.now() - AUTH_WINDOW_MS).toISOString();
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM auth_attempts WHERE email = ? AND created_at >= ?"
  ).bind(key, since).first();
  return row ? row.n : 0;
}
async function attemptCountForIp(env, keyPrefix, ip) {
  const since = new Date(Date.now() - AUTH_WINDOW_MS).toISOString();
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM auth_attempts WHERE ip = ? AND email LIKE ? AND created_at >= ?"
  ).bind(ip, `${keyPrefix}%`, since).first();
  return row ? row.n : 0;
}

// One Brevo sender for bug reports and reset codes. Returns true only
// when Brevo confirms. BREVO_API_BASE_URL exists so local tests can
// point at a stub and never send real email; production leaves it unset.
async function sendBrevoEmail(env, { to, subject, textContent, htmlContent, replyTo }) {
  if (!env.BREVO_API_KEY) return false;
  const base = String(env.BREVO_API_BASE_URL || "https://api.brevo.com").replace(/\/+$/, "");
  if (!/^https:\/\//.test(base) && !/^http:\/\/(127\.0\.0\.1|localhost)(:\d+)?$/.test(base)) return false;
  try {
    const res = await fetch(`${base}/v3/smtp/email`, {
      method: "POST",
      headers: { "content-type": "application/json", "api-key": env.BREVO_API_KEY },
      body: JSON.stringify({
        sender: { name: "One More", email: "fawazsibrahim@gmail.com" },
        to: [{ email: to }],
        replyTo: replyTo ? { email: replyTo } : undefined,
        subject,
        textContent,
        htmlContent,
      }),
    });
    return res.ok;
  } catch {
    return false;
  }
}

async function userByEmail(env, email) {
  return env.DB.prepare("SELECT * FROM users WHERE lower(email) = ?").bind(email).first();
}

async function startSession(env, request, userRow, status = 200, inviteUsername = null) {
  await ensureUsername(env, userRow);
  // Signing up or signing in from someone's personal link makes you
  // friends straight away. That is the whole point of the link.
  let friendAdded = null;
  inviteUsername = cleanInviteUsername(inviteUsername);
  if (inviteUsername) {
    const inviter = await userByUsername(env, inviteUsername);
    if (inviter && inviter.id !== userRow.id) {
      await addFriendship(env, userRow.id, inviter.id);
      friendAdded = { name: inviter.name, username: inviter.username };
    }
  }
  const sessionCookies = await createSession(env, request, userRow.id);
  return json({ ok: true, user: publicUser(userRow), friendAdded }, status, { "set-cookie": sessionCookies });
}

async function register(env, request) {
  const body = await readJson(request);
  const name = String(body.name || "").trim();
  const email = normalizeEmail(body.email);
  const password = String(body.password || "");
  if (!name) return fail("Enter your name.");
  if (name.length > 80) return fail("Use a name with 80 characters or fewer.");
  if (!isValidEmail(email)) return fail("Enter a valid email address.");
  const passwordError = validatePassword(password);
  if (passwordError) return fail(passwordError);

  const ip = clientIp(request);
  if (await authRateLimited(env, email, ip)) {
    return fail("Too many tries. Wait 15 minutes and try again.", 429);
  }

  const existing = await userByEmail(env, email);
  if (existing) {
    // One message for every existing-account case, so registering cannot
    // be used to learn how an email signs in.
    await recordAuthAttempt(env, email, ip, false);
    return fail("An account with that email may already exist. Sign in instead.", 409);
  }

  const hashed = await hashPassword(password);
  const id = crypto.randomUUID();
  try {
    await env.DB.prepare(
      `INSERT INTO users (id, google_sub, email, name, picture, password_hash, password_salt,
       password_iterations, created_at) VALUES (?, NULL, ?, ?, NULL, ?, ?, ?, ?)`
    ).bind(id, email, name, hashed.hash, hashed.salt, hashed.iterations, new Date().toISOString()).run();
  } catch {
    // The unique email index caught a race with another sign-up.
    await recordAuthAttempt(env, email, ip, false);
    return fail("An account with that email may already exist. Sign in instead.", 409);
  }
  await recordAuthAttempt(env, email, ip, true);
  return startSession(env, request, { id, email, name, picture: null }, 201, body.inviteUsername);
}

async function passwordLogin(env, request) {
  const body = await readJson(request);
  const email = normalizeEmail(body.email);
  const password = String(body.password || "");
  const ip = clientIp(request);
  if (email && await authRateLimited(env, email, ip)) {
    return fail("Too many tries. Wait 15 minutes and try again.", 429);
  }

  // One plain message for every failure, so nobody can probe which
  // emails have accounts or which ones only use Google.
  const user = email ? await userByEmail(env, email) : null;
  // Unknown email and Google-only accounts run the same PBKDF2 work
  // against a dummy hash, so response timing does not reveal which
  // emails have password accounts.
  const ok = user && user.password_hash
    ? await verifyPassword(password, {
        hash: user.password_hash, salt: user.password_salt, iterations: user.password_iterations,
      })
    : await verifyPassword(password, {
        hash: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=",
        salt: "AAAAAAAAAAAAAAAAAAAAAA==",
        iterations: 100000,
      }).then(() => false);
  if (!ok) {
    if (email) await recordAuthAttempt(env, email, ip, false);
    return fail("Email or password is wrong.", 401);
  }
  await recordAuthAttempt(env, email, ip, true);
  if (user.email !== email) {
    // Normalise an older mixed-case email. If another row somehow holds
    // the lowercase form, keep the stored value and sign in anyway.
    await env.DB.prepare("UPDATE users SET email = ? WHERE id = ?").bind(email, user.id).run().catch(() => {});
    user.email = email;
  }
  return startSession(env, request, user, 200, body.inviteUsername);
}

// The browser signs in with Google Identity Services and posts the ID
// token here. We verify it on the server (see google-auth.js), then start
// the normal session. Only the public client ID is needed, no secret.
// A Google sign-in with the same email as a password account links to
// that account. A display name the user edited is never overwritten.
async function googleLogin(env, request) {
  if (!env.GOOGLE_CLIENT_ID) {
    return fail("Google sign-in is not set up on this server yet.", 501);
  }
  const ip = clientIp(request);
  if (await authRateLimited(env, "google", ip)) {
    return fail("Too many sign-in attempts. Wait 15 minutes and try again.", 429);
  }
  const body = await readJson(request);
  const credential = String(body.credential || "");
  if (!credential || credential.length > 10000) {
    await recordAuthAttempt(env, "google", ip, false);
    return fail("Google sign-in could not be verified. Try again.", 401);
  }
  let claims;
  try {
    claims = await verifyGoogleIdToken(credential, env.GOOGLE_CLIENT_ID);
  } catch {
    await recordAuthAttempt(env, "google", ip, false);
    return fail("Google sign-in could not be verified. Try again.", 401);
  }
  const email = claims.email ? normalizeEmail(claims.email) : null;
  const fillName = claims.name && claims.name.trim() ? claims.name.trim().slice(0, 80) : null;
  const googlePicture = typeof claims.picture === "string" && claims.picture.startsWith("https://")
    ? claims.picture.slice(0, 500) : null;

  let user = await env.DB.prepare("SELECT * FROM users WHERE google_sub = ?").bind(claims.sub).first();
  if (!user && email) {
    const byEmail = await userByEmail(env, email);
    if (byEmail && byEmail.google_sub && byEmail.google_sub !== claims.sub) {
      return fail("That email is linked to a different Google account.", 409);
    }
    user = byEmail;
  }

  if (!user) {
    const id = crypto.randomUUID();
    await env.DB.prepare(
      "INSERT INTO users (id, google_sub, email, name, picture, created_at) VALUES (?, ?, ?, ?, ?, ?)"
    ).bind(id, claims.sub, email, fillName || "No name", googlePicture, new Date().toISOString()).run();
    user = { id, email, name: fillName || "No name", picture: googlePicture };
  } else {
    // Attach the Google identity if this was a password account, fill
    // only what is missing, and lowercase the stored email.
    const name = (!user.name || user.name === "No name") && fillName ? fillName : user.name;
    const picture = user.picture || googlePicture;
    const storedEmail = user.email ? normalizeEmail(user.email) : email;
    try {
      await env.DB.prepare(
        "UPDATE users SET google_sub = ?, email = ?, name = ?, picture = ? WHERE id = ?"
      ).bind(claims.sub, storedEmail, name, picture, user.id).run();
      user = { ...user, email: storedEmail, name, picture };
    } catch {
      // Lowercasing clashed with another row. Link and fill the rest,
      // leave the email exactly as stored.
      await env.DB.prepare(
        "UPDATE users SET google_sub = ?, name = ?, picture = ? WHERE id = ?"
      ).bind(claims.sub, name, picture, user.id).run();
      user = { ...user, name, picture };
    }
  }
  return startSession(env, request, user, 200, body.inviteUsername);
}

// ---------- forgot password ----------
// Same answer whether the email has an account or not, whether it is
// rate limited, and whether Brevo accepts the email, so this endpoint
// cannot be used to learn which emails are registered. Only the hash
// of the code is stored. The code goes out by email and in the reset
// link in that same email, and nowhere else: never logged, never in a
// response. Google-only accounts get a code too, and resetting sets a
// password on that account, so Google and password both work after.
async function resetCodeHash(env, userId, code) {
  return sha256(`pwreset:${userId}:${code}:${env.SESSION_SECRET || ""}`);
}

async function forgotPassword(env, request, url) {
  const body = await readJson(request);
  const email = normalizeEmail(body.email);
  const generic = () => json({ ok: true, message: RESET_GENERIC_MESSAGE });
  if (!isValidEmail(email)) return generic();
  const ip = clientIp(request);
  const emailKey = `pwreset-req:${email}`;
  const [byEmail, byIp] = await Promise.all([
    attemptCountForKey(env, emailKey),
    attemptCountForIp(env, "pwreset-req:", ip),
  ]);
  await recordAuthAttempt(env, emailKey, ip, true);
  if (byEmail >= 5 || byIp >= 30) return generic();

  const user = await userByEmail(env, email);
  const code = generateResetCode();
  if (!user) {
    // Same hashing work as the real path, then the same answer.
    await resetCodeHash(env, "no-account", code);
    return generic();
  }
  const now = new Date();
  await env.DB.batch([
    // A new code kills every older one for this account.
    env.DB.prepare(
      "UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL"
    ).bind(now.toISOString(), user.id),
    env.DB.prepare(
      `INSERT INTO password_resets (id, user_id, email, code_hash, attempts, expires_at, used_at, created_at)
       VALUES (?, ?, ?, ?, 0, ?, NULL, ?)`
    ).bind(
      crypto.randomUUID(), user.id, email,
      await resetCodeHash(env, user.id, code),
      new Date(now.getTime() + RESET_CODE_TTL_MS).toISOString(),
      now.toISOString()
    ),
    // Old reset rows are no use to anyone. Keep the table small.
    env.DB.prepare("DELETE FROM password_resets WHERE created_at < ?")
      .bind(new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString()),
  ]);
  const content = resetEmailContent({
    email, code, origin: url.origin, googleOnly: !user.password_hash,
  });
  await sendBrevoEmail(env, {
    to: email,
    subject: content.subject,
    textContent: content.textContent,
    htmlContent: content.htmlContent,
  });
  return generic();
}

async function resetPassword(env, request) {
  const body = await readJson(request);
  const email = normalizeEmail(body.email);
  const code = String(body.code || "").trim();
  const password = String(body.password || "");
  if (!isValidEmail(email)) return fail("Enter a valid email address.");
  if (!isResetCodeFormat(code)) return fail("Enter the 6-digit code from your email.");
  const passwordError = validatePassword(password);
  if (passwordError) return fail(passwordError);

  const ip = clientIp(request);
  const verifyKey = `pwreset-verify:${email}`;
  if ((await attemptCountForIp(env, "pwreset-verify:", ip)) >= 30) {
    return fail("Too many tries. Wait 15 minutes and try again.", 429);
  }
  await recordAuthAttempt(env, verifyKey, ip, false);

  const wrong = () => fail("That code is wrong or has expired. Check your email or send a new code.", 400);
  const user = await userByEmail(env, email);
  if (!user) {
    await resetCodeHash(env, "no-account", code);
    return wrong();
  }
  const row = await env.DB.prepare(
    `SELECT * FROM password_resets WHERE user_id = ? AND used_at IS NULL
     ORDER BY created_at DESC LIMIT 1`
  ).bind(user.id).first();
  if (!row) return wrong();
  const now = new Date();
  if (new Date(row.expires_at) < now || row.attempts >= RESET_MAX_ATTEMPTS) {
    await env.DB.prepare("UPDATE password_resets SET used_at = ? WHERE id = ?")
      .bind(now.toISOString(), row.id).run();
    return wrong();
  }
  const candidate = await resetCodeHash(env, user.id, code);
  if (!timingSafeEqual(candidate, row.code_hash)) {
    const attempts = row.attempts + 1;
    await env.DB.prepare(
      "UPDATE password_resets SET attempts = ?, used_at = ? WHERE id = ?"
    ).bind(attempts, attempts >= RESET_MAX_ATTEMPTS ? now.toISOString() : null, row.id).run();
    return wrong();
  }

  // Right code: set the new password, burn the code, and sign out
  // every existing session. Then sign in fresh on this device.
  const hashed = await hashPassword(password);
  await env.DB.batch([
    env.DB.prepare(
      `UPDATE users SET password_hash = ?, password_salt = ?, password_iterations = ?
       WHERE id = ?`
    ).bind(hashed.hash, hashed.salt, hashed.iterations, user.id),
    env.DB.prepare("UPDATE password_resets SET used_at = ? WHERE user_id = ? AND used_at IS NULL")
      .bind(now.toISOString(), user.id),
    env.DB.prepare("DELETE FROM sessions WHERE user_id = ?").bind(user.id),
  ]);
  return startSession(env, request, user, 200);
}

async function demoLogin(env, request) {
  if (env.ALLOW_DEMO_LOGIN !== "1") return fail("Demo login is off.", 404);
  const body = await readJson(request);
  const who = body.who === "friend" ? "friend" : "fawaz";
  const id = `demo-${who}`;
  const name = who === "friend" ? "Friend" : "Fawaz";
  await env.DB.prepare(
    "INSERT INTO users (id, google_sub, email, name, picture, created_at) VALUES (?, NULL, ?, ?, NULL, ?) ON CONFLICT(id) DO NOTHING"
  ).bind(id, `${who}@demo.local`, name, new Date().toISOString()).run();
  const row = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(id).first();
  return startSession(env, request, row, 200, body.inviteUsername);
}

// ---------- API routes ----------
async function api(env, request, url, ctx) {
  const path = url.pathname;
  const method = request.method;
  const storage = new KvVideoStorage(env.VIDEOS);

  if (path === "/api/me" && method === "GET") {
    const user = await currentUser(env, request);
    const extra = {};
    if (!parseCookies(request).om_csrf) {
      extra["set-cookie"] = [cookie("om_csrf", randomToken(16), request, { httpOnly: false })];
    }
    let pushSubscriptions = 0;
    if (user) {
      const row = await env.DB.prepare(
        "SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?"
      ).bind(user.id).first().catch(() => null);
      pushSubscriptions = row ? row.n : 0;
    }
    return json({
      user,
      demoAllowed: env.ALLOW_DEMO_LOGIN === "1",
      googleConfigured: Boolean(env.GOOGLE_CLIENT_ID),
      googleClientId: env.GOOGLE_CLIENT_ID || null,
      push: {
        configured: pushConfigured(env),
        publicKey: pushConfigured(env) ? env.VAPID_PUBLIC_KEY : null,
        enabled: user ? user.pushEnabled : true,
        subscriptions: pushSubscriptions,
      },
    }, 200, extra);
  }

  const inviteMatch = path.match(/^\/api\/invite\/([A-Za-z0-9]+)$/);
  if (inviteMatch && method === "GET") {
    const challenge = await env.DB.prepare(
      `SELECT c.*, u.name AS owner_name, u.username AS owner_username,
              u.picture AS owner_picture, u.avatar_key AS owner_avatar_key, u.id AS owner_user_id,
       (SELECT COUNT(*) FROM members m WHERE m.challenge_id = c.id) AS member_count
       FROM challenges c JOIN users u ON u.id = c.owner_id WHERE c.invite_code = ?`
    ).bind(inviteMatch[1].toUpperCase()).first();
    if (!challenge) return fail("That invite code does not exist. Check it and try again.", 404);
    const user = await currentUser(env, request);
    return json({
      challengeId: challenge.id,
      name: challenge.name,
      ownerName: challenge.owner_name,
      ownerUsername: challenge.owner_username || null,
      ownerPicture: pictureOf({ id: challenge.owner_user_id, picture: challenge.owner_picture, avatar_key: challenge.owner_avatar_key }),
      memberCount: challenge.member_count,
      exercise: challenge.activity || challenge.exercise,
      activity: challenge.activity || challenge.exercise,
      unit: challenge.unit || challenge.activity || challenge.exercise,
      durationDays: challenge.duration_days,
      startDate: challenge.start_date,
      startReps: challenge.start_reps,
      dailyIncrease: challenge.daily_increase,
      stake: challenge.stake,
      alreadyMember: user ? await isMember(env, challenge.id, user.id) : false,
    });
  }

  if (path === "/api/bug-report" && method === "POST") {
    if (!csrfOk(request)) return fail("Your session needs a refresh. Reload the page.", 403);
    const body = await readJson(request);
    const message = String(body.message || "").trim();
    const screens = ["Home", "Friends", "Record", "History", "Profile", "Challenge", "Sign in", "Invite link", "Other"];
    const screen = screens.includes(body.screen) ? body.screen : "Other";
    const contactEmail = body.contactEmail ? normalizeEmail(body.contactEmail) : null;
    if (message.length < 10) return fail("Tell us a bit more about what happened.");
    if (message.length > 2000) return fail("That report is too long. Keep it under 2000 characters.");
    if (contactEmail && !isValidEmail(contactEmail)) return fail("That contact email does not look right.");
    const ip = clientIp(request);
    const earlyViewer = await currentUser(env, request);
    const limitKey = earlyViewer ? `bug-report:${earlyViewer.id}` : "bug-report";
    if ((await attemptCount(env, limitKey, ip, false)) >= 5) {
      return fail("You have sent a few reports already. Wait a bit, or email Fawaz directly.", 429);
    }
    const viewer = await currentUser(env, request);
    const report = {
      id: crypto.randomUUID(),
      userId: viewer ? viewer.id : null,
      username: viewer ? viewer.username || null : null,
      screen,
      message,
      contactEmail,
      appVersion: String(body.appVersion || "").slice(0, 40) || null,
      page: String(body.page || "").slice(0, 200) || null,
      userAgent: String(body.userAgent || request.headers.get("user-agent") || "").slice(0, 300) || null,
      createdAt: new Date().toISOString(),
    };
    await recordAuthAttempt(env, limitKey, ip, true);
    await env.DB.prepare(
      `INSERT INTO bug_reports (id, user_id, username, screen, message, contact_email,
       app_version, page, user_agent, emailed, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?)`
    ).bind(report.id, report.userId, report.username, report.screen, report.message,
      report.contactEmail, report.appVersion, report.page, report.userAgent, report.createdAt).run();
    // Email is best effort and honest: only claim sent when Brevo
    // confirms. The report is saved either way, and the UI always
    // offers a prefilled mailto as the fallback.
    const emailed = await sendBrevoEmail(env, {
      to: "fawazsibrahim@gmail.com",
      replyTo: contactEmail || null,
      subject: `One More bug report: ${screen}`,
      textContent: [
        `Screen: ${screen}`,
        `From: ${report.username ? "@" + report.username : "signed out"}`,
        contactEmail ? `Contact: ${contactEmail}` : "Contact: not given",
        `App: ${report.appVersion || "unknown"}`,
        `Page: ${report.page || "unknown"}`,
        `Device: ${report.userAgent || "unknown"}`,
        "",
        message,
      ].join("\n"),
    });
    if (emailed) {
      await env.DB.prepare("UPDATE bug_reports SET emailed = 1 WHERE id = ?").bind(report.id).run().catch(() => {});
    }
    return json({ ok: true, saved: true, emailed }, 201);
  }

  const publicUserMatch = path.match(/^\/api\/users\/([A-Za-z0-9_]+)$/);
  if (publicUserMatch && method === "GET") {
    const profile = await userByUsername(env, publicUserMatch[1]);
    if (!profile) return fail("That person is not on One More. Check the link and try again.", 404);
    const viewer = await currentUser(env, request);
    const viewerIsFriend = viewer ? await areFriends(env, viewer.id, profile.id) : false;
    const challengeRows = (await env.DB.prepare(
      `SELECT c.* FROM challenges c JOIN members m ON m.challenge_id = c.id
       WHERE m.user_id = ? ORDER BY c.created_at DESC`
    ).bind(profile.id).all()).results;
    let streak = 0;
    const openChallenges = [];
    for (const row of challengeRows) {
      const state = await challengeState(env, row, { id: profile.id }, url.origin);
      streak = Math.max(streak, state.streak);
      if (state.phase !== "finished" && !state.winner) {
        openChallenges.push({
          id: state.id, name: state.name, activity: state.activity, unit: state.unit,
          phase: state.phase, startDate: state.startDate, dayNumber: state.dayNumber,
          durationDays: state.durationDays, repsToday: state.repsToday,
          memberCount: state.members.length,
          // Invite codes are join keys. Only the owner, a friend, or an
          // existing member sees one here. Everyone else challenges or
          // adds the person first.
          inviteCode: viewer && (viewer.id === profile.id || viewerIsFriend
            || state.members.some((m) => m.userId === viewer.id)) ? state.inviteCode : null,
          inviteUrl: viewer && (viewer.id === profile.id || viewerIsFriend
            || state.members.some((m) => m.userId === viewer.id)) ? state.inviteUrl : null,
          viewerIsMember: viewer ? state.members.some((m) => m.userId === viewer.id) : false,
        });
      }
    }
    return json({
      user: {
        id: profile.id, name: profile.name, username: profile.username,
        bio: profile.bio || null, picture: pictureOf(profile),
      },
      streak,
      challengeCount: challengeRows.length,
      openChallenges,
      isMe: Boolean(viewer && viewer.id === profile.id),
      isFriend: viewerIsFriend,
      signedIn: Boolean(viewer),
    });
  }

  const user = await currentUser(env, request);
  if (!user) return fail("Sign in first.", 401);
  if (method !== "GET" && !csrfOk(request)) return fail("Your session needs a refresh. Reload the page.", 403);


  if (path === "/api/push/subscribe" && method === "POST") {
    const body = await readJson(request);
    const checked = validateSubscription(body.subscription || body);
    if (checked.error) return fail(checked.error);
    const sub = checked.subscription;
    const now = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare("UPDATE users SET push_enabled = 1 WHERE id = ?").bind(user.id),
      env.DB.prepare(
        `INSERT INTO push_subscriptions (id, user_id, endpoint, p256dh, auth, user_agent, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(endpoint) DO UPDATE SET user_id = excluded.user_id,
           p256dh = excluded.p256dh, auth = excluded.auth,
           user_agent = excluded.user_agent, updated_at = excluded.updated_at`
      ).bind(crypto.randomUUID(), user.id, sub.endpoint, sub.keys.p256dh, sub.keys.auth,
        String(body.userAgent || request.headers.get("user-agent") || "").slice(0, 300) || null, now, now),
    ]);
    return json({ ok: true, enabled: true });
  }

  if (path === "/api/push/subscribe" && method === "DELETE") {
    const body = await readJson(request);
    const endpoint = String(body.endpoint || "").slice(0, 1024);
    if (endpoint) {
      await env.DB.prepare(
        "DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?"
      ).bind(user.id, endpoint).run();
    }
    return json({ ok: true });
  }

  if (path === "/api/push/preferences" && method === "POST") {
    const body = await readJson(request);
    const enabled = Boolean(body.enabled);
    if (enabled) {
      await env.DB.prepare("UPDATE users SET push_enabled = 1 WHERE id = ?").bind(user.id).run();
    } else {
      await env.DB.batch([
        env.DB.prepare("UPDATE users SET push_enabled = 0 WHERE id = ?").bind(user.id),
        env.DB.prepare("DELETE FROM push_subscriptions WHERE user_id = ?").bind(user.id),
      ]);
    }
    return json({ ok: true, enabled });
  }

  if (path === "/api/push/status" && method === "GET") {
    const row = await env.DB.prepare(
      "SELECT COUNT(*) AS n FROM push_subscriptions WHERE user_id = ?"
    ).bind(user.id).first();
    return json({
      configured: pushConfigured(env),
      publicKey: pushConfigured(env) ? env.VAPID_PUBLIC_KEY : null,
      enabled: user.pushEnabled,
      subscriptions: row ? row.n : 0,
    });
  }

  if (path === "/api/push/test" && method === "POST") {
    const key = `push-test:${user.id}`;
    if ((await attemptCount(env, key, clientIp(request), false)) >= 5) {
      return fail("A few test notifications went out already. Wait a bit.", 429);
    }
    await recordAuthAttempt(env, key, clientIp(request), true);
    const result = await notifyUser(env, user.id, "test", {});
    if (!result.sent) {
      return fail("No notification went out. Turn notifications on for this device first.");
    }
    return json({ ok: true, sent: result.sent });
  }

  if (path === "/api/feed" && method === "GET") {
    const rows = (await env.DB.prepare(
      `SELECT p.id, p.challenge_id, c.name AS challenge_name,
              c.activity, c.unit, c.exercise, p.user_id,
              u.name, u.username, u.picture, u.avatar_key, p.day_date, p.reps, p.note, p.created_at, p.updated_at, p.approved_at, p.auto_approved,
              (SELECT COUNT(*) FROM reactions r WHERE r.proof_id = p.id) AS kudos_count,
              EXISTS(SELECT 1 FROM reactions r WHERE r.proof_id = p.id AND r.user_id = ?) AS kudos_by_me
       FROM proofs p
       JOIN challenges c ON c.id = p.challenge_id
       JOIN members m ON m.challenge_id = p.challenge_id AND m.user_id = ?
       JOIN users u ON u.id = p.user_id
       ORDER BY p.created_at DESC, p.id DESC
       LIMIT 30`
    ).bind(user.id, user.id).all()).results;
    return json({
      proofs: rows.map((p) => ({
        id: p.id,
        challengeId: p.challenge_id,
        challengeName: p.challenge_name,
        activity: p.activity || p.exercise,
        unit: p.unit || p.activity || p.exercise,
        userId: p.user_id,
        name: p.name,
        username: p.username || null,
        picture: pictureOf({ id: p.user_id, picture: p.picture, avatar_key: p.avatar_key }),
        isMe: p.user_id === user.id,
        dayDate: p.day_date,
        reps: p.reps,
        note: p.note,
        createdAt: p.created_at,
        kudosCount: p.kudos_count,
        kudosByMe: Boolean(p.kudos_by_me),
        status: approvalStatus(p, Date.now()),
        canApprove: approvalStatus(p, Date.now()) === "pending" && p.user_id !== user.id,
      })),
    });
  }

  const approveMatch = path.match(/^\/api\/proofs\/([A-Za-z0-9-]+)\/approve$/);
  if (approveMatch && method === "POST") {
    const proof = await env.DB.prepare("SELECT * FROM proofs WHERE id = ?")
      .bind(approveMatch[1]).first();
    if (!proof || !(await isMember(env, proof.challenge_id, user.id))) {
      return fail("Proof not found.", 404);
    }
    if (proof.user_id === user.id) return fail("You cannot approve your own proof. Your friend does that.");
    const status = approvalStatus(proof, Date.now());
    if (status === "approved") return json({ ok: true, status: "approved", already: true });
    if (status === "expired") {
      return fail("The 24 hour approval window has passed, so this day does not count.", 410);
    }
    await env.DB.prepare("UPDATE proofs SET approved_by = ?, approved_at = ? WHERE id = ? AND approved_at IS NULL")
      .bind(user.id, new Date().toISOString(), proof.id).run();
    notifyLater(ctx, env, proof.user_id, "approved",
      { challengeId: proof.challenge_id, proofId: proof.id, fromName: user.name },
      { actorId: user.id, dedupeKey: `approved:${proof.id}:${proof.user_id}` });
    return json({ ok: true, status: "approved" });
  }

  const kudosMatch = path.match(/^\/api\/proofs\/([A-Za-z0-9-]+)\/kudos$/);
  if (kudosMatch && method === "POST") {
    const proof = await env.DB.prepare("SELECT id, challenge_id, user_id FROM proofs WHERE id = ?")
      .bind(kudosMatch[1]).first();
    if (!proof || !(await isMember(env, proof.challenge_id, user.id))) {
      return fail("Proof not found.", 404);
    }
    if (proof.user_id === user.id) return fail("You cannot give kudos to your own proof.");
    const existing = await env.DB.prepare(
      "SELECT 1 AS ok FROM reactions WHERE proof_id = ? AND user_id = ?"
    ).bind(proof.id, user.id).first();
    if (existing) {
      await env.DB.prepare("DELETE FROM reactions WHERE proof_id = ? AND user_id = ?")
        .bind(proof.id, user.id).run();
    } else {
      await env.DB.prepare(
        "INSERT INTO reactions (proof_id, user_id, created_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING"
      ).bind(proof.id, user.id, new Date().toISOString()).run();
    }
    const row = await env.DB.prepare(
      `SELECT (SELECT COUNT(*) FROM reactions WHERE proof_id = ?) AS kudos_count,
              EXISTS(SELECT 1 FROM reactions WHERE proof_id = ? AND user_id = ?) AS kudos_by_me`
    ).bind(proof.id, proof.id, user.id).first();
    return json({ kudosCount: row.kudos_count, kudosByMe: Boolean(row.kudos_by_me) });
  }

  const chatMatch = path.match(/^\/api\/chat\/([A-Za-z0-9-]+)$/);
  if (chatMatch && method === "GET") {
    const otherId = chatMatch[1];
    if (!(await areFriends(env, user.id, otherId))) return fail("You can only chat with friends.", 404);
    const other = await env.DB.prepare("SELECT id, name, username, picture, avatar_key FROM users WHERE id = ?")
      .bind(otherId).first();
    if (!other) return fail("That person is not on One More.", 404);
    const rows = (await env.DB.prepare(
      `SELECT id, from_user, to_user, body, created_at FROM messages
       WHERE (from_user = ? AND to_user = ?) OR (from_user = ? AND to_user = ?)
       ORDER BY created_at DESC, id DESC LIMIT 100`
    ).bind(user.id, otherId, otherId, user.id).all()).results.reverse();
    await env.DB.prepare(
      "UPDATE messages SET read_at = ? WHERE to_user = ? AND from_user = ? AND read_at IS NULL"
    ).bind(new Date().toISOString(), user.id, otherId).run();
    return json({
      friend: { userId: other.id, name: other.name, username: other.username || null, picture: pictureOf(other) },
      messages: rows.map((m) => ({
        id: m.id, mine: m.from_user === user.id, body: m.body, createdAt: m.created_at,
      })),
    });
  }
  if (chatMatch && method === "POST") {
    const otherId = chatMatch[1];
    if (!(await areFriends(env, user.id, otherId))) return fail("You can only chat with friends.", 404);
    const body = await readJson(request);
    const text = String(body.body || "").trim();
    if (!text) return fail("Type a message first.");
    if (text.length > 1000) return fail("That message is too long. Keep it under 1000 characters.");
    const key = `chat:${user.id}`;
    if ((await attemptCount(env, key, clientIp(request), false)) >= 60) {
      return fail("Slow down a bit. Too many messages at once.", 429);
    }
    await recordAuthAttempt(env, key, clientIp(request), true);
    const id = crypto.randomUUID();
    const now = new Date().toISOString();
    await env.DB.prepare(
      "INSERT INTO messages (id, from_user, to_user, body, created_at) VALUES (?, ?, ?, ?, ?)"
    ).bind(id, user.id, otherId, text, now).run();
    notifyLater(ctx, env, otherId, "chat",
      { fromName: user.name, fromUserId: user.id },
      { actorId: user.id, cooldownMs: CHAT_PUSH_COOLDOWN_MS });
    return json({ ok: true, message: { id, mine: true, body: text, createdAt: now } }, 201);
  }

  if (path === "/api/friends" && method === "GET") {
    const challengeRows = (await env.DB.prepare(
      `SELECT c.id, c.name, c.invite_code, c.timezone,
              (SELECT COUNT(*) FROM members m WHERE m.challenge_id = c.id) AS member_count
       FROM challenges c JOIN members m ON m.challenge_id = c.id
       WHERE m.user_id = ? ORDER BY c.created_at DESC`
    ).bind(user.id).all()).results;
    const challenges = challengeRows.map((c) => ({
      id: c.id,
      name: c.name,
      inviteCode: c.invite_code,
      inviteUrl: `${url.origin}/join/${c.invite_code}`,
      memberCount: c.member_count,
    }));
    const invite = user.username
      ? { username: user.username, inviteUrl: `${url.origin}/u/${user.username}` }
      : null;

    // Real friends first, then anyone sharing a challenge who is not a
    // friend yet, so nobody from v2 disappears from this screen.
    const friendRows = (await env.DB.prepare(
      `SELECT u.id, u.name, u.username, u.bio, u.picture, u.avatar_key
       FROM friendships f
       JOIN users u ON u.id = CASE WHEN f.user_low = ? THEN f.user_high ELSE f.user_low END
       WHERE f.user_low = ? OR f.user_high = ?`
    ).bind(user.id, user.id, user.id).all()).results;
    const friendIds = new Set(friendRows.map((f) => f.id));

    const byUser = new Map();
    for (const f of friendRows) {
      byUser.set(f.id, {
        userId: f.id, name: f.name, username: f.username || null, bio: f.bio || null,
        picture: pictureOf(f), isFriend: true,
        challenges: [], postedToday: false, dates: new Set(),
        totalReps: 0, streak: 0, datesByChallenge: new Map(),
      });
    }

    if (challengeRows.length) {
      const ids = challengeRows.map((c) => c.id);
      const marks = ids.map(() => "?").join(", ");
      const todayByChallenge = new Map(
        challengeRows.map((c) => [c.id, dateInTimezone(new Date(), c.timezone)])
      );
      const memberRows = (await env.DB.prepare(
        `SELECT m.challenge_id, u.id, u.name, u.username, u.bio, u.picture, u.avatar_key
         FROM members m JOIN users u ON u.id = m.user_id
         WHERE m.challenge_id IN (${marks}) AND u.id != ?`
      ).bind(...ids, user.id).all()).results;
      const proofRows = (await env.DB.prepare(
        `SELECT user_id, challenge_id, day_date, reps FROM proofs
         WHERE challenge_id IN (${marks}) AND user_id != ?`
      ).bind(...ids, user.id).all()).results;

      for (const m of memberRows) {
        if (!byUser.has(m.id)) {
          byUser.set(m.id, {
            userId: m.id, name: m.name, username: m.username || null, bio: m.bio || null,
            picture: pictureOf(m), isFriend: friendIds.has(m.id),
            challenges: [], postedToday: false, dates: new Set(),
            totalReps: 0, streak: 0, datesByChallenge: new Map(),
          });
        }
        const challenge = challenges.find((c) => c.id === m.challenge_id);
        byUser.get(m.id).challenges.push({ id: challenge.id, name: challenge.name });
      }
      for (const proof of proofRows) {
        const friend = byUser.get(proof.user_id);
        if (!friend) continue;
        friend.dates.add(proof.day_date);
        friend.totalReps += proof.reps;
        if (proof.day_date === todayByChallenge.get(proof.challenge_id)) friend.postedToday = true;
        if (!friend.datesByChallenge.has(proof.challenge_id)) friend.datesByChallenge.set(proof.challenge_id, []);
        friend.datesByChallenge.get(proof.challenge_id).push(proof.day_date);
      }
      for (const friend of byUser.values()) {
        for (const [challengeId, dates] of friend.datesByChallenge) {
          friend.streak = Math.max(friend.streak, personalStreak(dates, todayByChallenge.get(challengeId)));
        }
      }
    }

    const friends = [...byUser.values()].map((f) => ({
      userId: f.userId,
      name: f.name,
      username: f.username,
      bio: f.bio,
      picture: f.picture,
      isFriend: f.isFriend,
      challenges: f.challenges,
      postedToday: f.postedToday,
      daysPosted: f.dates.size,
      totalReps: f.totalReps,
      streak: f.streak,
    })).sort((a, b) =>
      Number(b.isFriend) - Number(a.isFriend)
      || Number(b.postedToday) - Number(a.postedToday)
      || a.name.localeCompare(b.name));

    // Challenge invites waiting for me, and ones I sent that are pending.
    const inviteRows = (await env.DB.prepare(
      `SELECT i.id, i.challenge_id, i.status, i.created_at,
              c.name AS challenge_name, c.activity, c.unit, c.exercise,
              c.start_date, c.start_reps, c.daily_increase, c.duration_days, c.stake,
              fu.name AS from_name, fu.username AS from_username,
              fu.picture AS from_picture, fu.avatar_key AS from_avatar_key, fu.id AS from_id,
              tu.name AS to_name, tu.username AS to_username
       FROM challenge_invites i
       JOIN challenges c ON c.id = i.challenge_id
       JOIN users fu ON fu.id = i.from_user
       JOIN users tu ON tu.id = i.to_user
       WHERE i.status = 'pending' AND (i.to_user = ? OR i.from_user = ?)
       ORDER BY i.created_at DESC`
    ).bind(user.id, user.id).all()).results;
    const mapInvite = (i) => ({
      id: i.id,
      challengeId: i.challenge_id,
      challengeName: i.challenge_name,
      activity: i.activity || i.exercise,
      unit: i.unit || i.activity || i.exercise,
      startDate: i.start_date,
      startReps: i.start_reps,
      dailyIncrease: i.daily_increase,
      durationDays: i.duration_days,
      stake: i.stake,
      fromName: i.from_name,
      fromUsername: i.from_username || null,
      fromPicture: pictureOf({ id: i.from_id, picture: i.from_picture, avatar_key: i.from_avatar_key }),
      toName: i.to_name,
      toUsername: i.to_username || null,
      createdAt: i.created_at,
    });
    const pendingInvites = inviteRows.filter((i) => i.to_name && i.from_id !== user.id).map(mapInvite);
    const sentInvites = inviteRows.filter((i) => i.from_id === user.id).map(mapInvite);

    const unreadRows = (await env.DB.prepare(
      "SELECT from_user, COUNT(*) AS n FROM messages WHERE to_user = ? AND read_at IS NULL GROUP BY from_user"
    ).bind(user.id).all()).results;
    const unreadBy = new Map(unreadRows.map((r) => [r.from_user, r.n]));
    for (const f of friends) f.unread = unreadBy.get(f.userId) || 0;
    return json({ friends, challenges, invite, pendingInvites, sentInvites,
      unreadTotal: unreadRows.reduce((sum, r) => sum + r.n, 0) });
  }

  if (path === "/api/friends/add" && method === "POST") {
    const body = await readJson(request);
    const other = body.username
      ? await userByUsername(env, cleanInviteUsername(body.username) || "")
      : body.userId
        ? await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(String(body.userId).slice(0, 64)).first()
        : null;
    if (!other) return fail("That person is not on One More. Check the username and try again.", 404);
    if (other.id === user.id) return fail("You cannot add yourself.");
    if (!body.username) {
      // Adding by raw user id is only for people already in a challenge
      // with you. Everyone else goes through their username or link.
      const shared = await env.DB.prepare(
        `SELECT 1 AS ok FROM members a JOIN members b ON b.challenge_id = a.challenge_id
         WHERE a.user_id = ? AND b.user_id = ? LIMIT 1`
      ).bind(user.id, other.id).first();
      if (!shared) return fail("Add them with their username or invite link.", 403);
    }
    const added = await addFriendship(env, user.id, other.id);
    return json({
      ok: true, alreadyFriends: !added,
      friend: { name: other.name, username: other.username || null, picture: pictureOf(other) },
    });
  }

  const challengeInviteMatch = path.match(/^\/api\/challenge-invites\/([A-Za-z0-9-]+)\/(accept|decline)$/);
  if (challengeInviteMatch && method === "POST") {
    const invite = await env.DB.prepare(
      "SELECT * FROM challenge_invites WHERE id = ? AND to_user = ?"
    ).bind(challengeInviteMatch[1], user.id).first();
    if (!invite) return fail("That invite is not there anymore.", 404);
    if (invite.status !== "pending") return fail("That invite was already answered.");
    const now = new Date().toISOString();
    if (challengeInviteMatch[2] === "decline") {
      await env.DB.prepare(
        "UPDATE challenge_invites SET status = 'declined', responded_at = ? WHERE id = ?"
      ).bind(now, invite.id).run();
      return json({ ok: true, declined: true });
    }
    await env.DB.batch([
      env.DB.prepare(
        "INSERT INTO members (challenge_id, user_id, joined_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING"
      ).bind(invite.challenge_id, user.id, now),
      env.DB.prepare(
        "UPDATE challenge_invites SET status = 'accepted', responded_at = ? WHERE id = ?"
      ).bind(now, invite.id),
    ]);
    await addFriendship(env, user.id, invite.from_user);
    return json({ ok: true, challengeId: invite.challenge_id });
  }

  if (path === "/api/profile" && method === "GET") {
    const challengeRows = (await env.DB.prepare(
      `SELECT c.* FROM challenges c JOIN members m ON m.challenge_id = c.id
       WHERE m.user_id = ? ORDER BY c.created_at DESC`
    ).bind(user.id).all()).results;
    const proofRows = (await env.DB.prepare(
      `SELECT p.day_date, p.reps FROM proofs p
       JOIN members m ON m.challenge_id = p.challenge_id AND m.user_id = ?
       WHERE p.user_id = ?`
    ).bind(user.id, user.id).all()).results;
    // Streaks are the team streak of each challenge, best one wins,
    // the same numbers the challenge screen shows.
    let currentStreak = 0;
    let best = 0;
    for (const row of challengeRows) {
      const state = await challengeState(env, row, user, url.origin);
      currentStreak = Math.max(currentStreak, state.streak);
      best = Math.max(best, state.bestStreak);
    }
    const units = [...new Set(challengeRows.map((c) => c.unit || c.activity || c.exercise))];
    return json({
      user,
      inviteUrl: user.username ? `${url.origin}/u/${user.username}` : null,
      totalLabel: units.length === 1 ? `Total ${units[0]}` : "Total logged",
      totalReps: proofRows.reduce((sum, p) => sum + p.reps, 0),
      daysPosted: new Set(proofRows.map((p) => p.day_date)).size,
      currentStreak,
      bestStreak: best,
      challengeCount: challengeRows.length,
    });
  }

  if (path === "/api/profile" && method === "POST") {
    const body = await readJson(request);
    const name = body.name === undefined ? user.name : String(body.name || "").trim();
    if (!name) return fail("Enter your name.");
    if (name.length > 80) return fail("Use a name with 80 characters or fewer.");
    let username = user.username;
    if (body.username !== undefined) {
      username = normalizeUsername(body.username);
      const usernameError = validateUsername(username);
      if (usernameError) return fail(usernameError);
      if (username !== user.username) {
        const taken = await userByUsername(env, username);
        if (taken && taken.id !== user.id) {
          return fail("That username is taken. Pick another.", 409);
        }
      }
    }
    let bio = user.bio || null;
    if (body.bio !== undefined) {
      bio = String(body.bio || "").trim().slice(0, 160) || null;
    }
    try {
      await env.DB.prepare("UPDATE users SET name = ?, username = ?, bio = ? WHERE id = ?")
        .bind(name, username, bio, user.id).run();
    } catch {
      return fail("That username is taken. Pick another.", 409);
    }
    return json({ user: { ...user, name, username, bio } });
  }

  if (path === "/api/username-available" && method === "GET") {
    const key = `username:${user.id}`;
    if ((await attemptCount(env, key, clientIp(request), false)) >= 60) {
      return fail("Too many checks. Wait a bit and try again.", 429);
    }
    await recordAuthAttempt(env, key, clientIp(request), true);
    const username = normalizeUsername(String(url.searchParams.get("u") || "").slice(0, 32));
    const usernameError = validateUsername(username);
    if (usernameError) return json({ available: false, username, error: usernameError });
    if (username === user.username) return json({ available: true, username, yours: true });
    const taken = await userByUsername(env, username);
    return json({
      available: !taken, username,
      error: taken ? "That username is taken. Pick another." : null,
    });
  }

  if (path === "/api/profile/avatar" && method === "POST") {
    if (Number(request.headers.get("content-length") || 0) > MAX_AVATAR_BYTES + 65536) {
      return fail("That photo is over 2MB. Pick a smaller one.", 413);
    }
    const form = await request.formData().catch(() => null);
    const file = form && form.get("photo");
    if (!file || typeof file === "string") return fail("Pick a photo first.");
    if (!AVATAR_TYPES.includes(file.type)) return fail("Use a JPG, PNG or WebP photo.");
    if (file.size === 0) return fail("That photo file is empty.");
    if (file.size > MAX_AVATAR_BYTES) return fail("That photo is over 2MB. Pick a smaller one.");
    const bytes = await file.arrayBuffer();
    // Check the file really is the image type it claims to be.
    const head = new Uint8Array(bytes.slice(0, 12));
    const isJpeg = head[0] === 0xff && head[1] === 0xd8;
    const isPng = head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47;
    const isWebp = String.fromCharCode(...head.slice(0, 4)) === "RIFF"
      && String.fromCharCode(...head.slice(8, 12)) === "WEBP";
    if ((file.type === "image/jpeg" && !isJpeg)
      || (file.type === "image/png" && !isPng)
      || (file.type === "image/webp" && !isWebp)) {
      return fail("That file is not a real photo. Pick another.");
    }
    const meRow = await env.DB.prepare("SELECT avatar_key FROM users WHERE id = ?").bind(user.id).first();
    const key = `avatar/${user.id}/${randomToken(6)}`;
    await env.VIDEOS.put(key, bytes, { metadata: { contentType: file.type } });
    await env.DB.prepare("UPDATE users SET avatar_key = ? WHERE id = ?").bind(key, user.id).run();
    if (meRow && meRow.avatar_key) await env.VIDEOS.delete(meRow.avatar_key).catch(() => {});
    const fresh = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(user.id).first();
    return json({ ok: true, user: publicUser(fresh) });
  }

  if (path === "/api/profile/avatar" && method === "DELETE") {
    const meRow = await env.DB.prepare("SELECT avatar_key FROM users WHERE id = ?").bind(user.id).first();
    await env.DB.prepare("UPDATE users SET avatar_key = NULL WHERE id = ?").bind(user.id).run();
    if (meRow && meRow.avatar_key) await env.VIDEOS.delete(meRow.avatar_key).catch(() => {});
    const fresh = await env.DB.prepare("SELECT * FROM users WHERE id = ?").bind(user.id).first();
    return json({ ok: true, user: publicUser(fresh) });
  }

  if (path === "/api/challenges" && method === "GET") {
    const rows = (await env.DB.prepare(
      `SELECT c.* FROM challenges c JOIN members m ON m.challenge_id = c.id
       WHERE m.user_id = ? ORDER BY c.created_at DESC`
    ).bind(user.id).all()).results;
    const summaries = [];
    for (const row of rows) {
      const state = await challengeState(env, row, user, url.origin);
      const meMember = state.members.find((m) => m.isMe);
      const winner = state.members.find((m) => m.userId === state.winner);
      summaries.push({
        id: state.id, name: state.name, exercise: state.exercise,
        activity: state.activity, unit: state.unit, phase: state.phase,
        startDate: state.startDate, startReps: state.startReps, dayNumber: state.dayNumber,
        durationDays: state.durationDays, repsToday: state.repsToday, streak: state.streak,
        postedToday: Boolean(meMember && meMember.postedToday),
        winnerName: winner ? winner.name : null,
      });
    }
    return json({ challenges: summaries });
  }

  if (path === "/api/challenges" && method === "POST") {
    const body = await readJson(request);
    const name = String(body.name || "").trim().slice(0, 80);
    const activity = String(body.activity || body.exercise || "push-ups").trim().slice(0, 40) || "push-ups";
    const unit = String(body.unit || activity).trim().slice(0, 30) || activity;
    const exercise = activity; // legacy column stays in sync
    const startDate = String(body.startDate || "2027-01-01");
    const rawStart = Number(body.startReps ?? 1);
    const rawIncrease = Number(body.dailyIncrease ?? 1);
    const rawDuration = Number(body.durationDays ?? DURATION_DAYS);
    if (![rawStart, rawIncrease, rawDuration].every(Number.isFinite)) {
      return fail("Those numbers do not look right. Check them and try again.");
    }
    const startReps = Math.min(100000, Math.max(1, Math.round(rawStart)));
    const dailyIncrease = Math.min(10000, Math.max(0, Math.round(rawIncrease)));
    const durationDays = Math.min(365, Math.max(1, Math.round(rawDuration)));
    const stake = String(body.stake || "Loser buys dinner, winner picks the place").trim().slice(0, 140);
    const timezone = String(body.timezone || "Africa/Lagos").slice(0, 64);
    if (!name) return fail("Give the challenge a name.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)
      || Number.isNaN(Date.parse(`${startDate}T00:00:00Z`))
      || new Date(`${startDate}T00:00:00Z`).toISOString().slice(0, 10) !== startDate) {
      return fail("Pick a start date.");
    }
    try { new Intl.DateTimeFormat("en", { timeZone: timezone }); }
    catch { return fail("That timezone is not valid."); }

    const id = crypto.randomUUID();
    let code = inviteCode();
    for (let attempt = 0; attempt < 5; attempt++) {
      const clash = await env.DB.prepare("SELECT 1 AS ok FROM challenges WHERE invite_code = ?").bind(code).first();
      if (!clash) break;
      code = inviteCode();
    }
    // A chosen friend gets an in-app invite to accept. They are not put
    // in the challenge behind their back.
    let opponent = null;
    if (body.opponentUserId) {
      opponent = await env.DB.prepare("SELECT * FROM users WHERE id = ?")
        .bind(String(body.opponentUserId).slice(0, 64)).first();
      if (!opponent) return fail("That friend is not on One More anymore.", 404);
      if (opponent.id === user.id) return fail("Pick someone else to challenge.");
      if (!(await areFriends(env, user.id, opponent.id))) {
        return fail("Add them as a friend first, then challenge them.", 403);
      }
    }
    const now = new Date().toISOString();
    const statements = [
      env.DB.prepare(
        `INSERT INTO challenges (id, owner_id, name, exercise, activity, unit, start_date, start_reps, daily_increase,
         duration_days, stake, timezone, invite_code, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(id, user.id, name, exercise, activity, unit, startDate, startReps, dailyIncrease, durationDays, stake, timezone, code, now),
      env.DB.prepare("INSERT INTO members (challenge_id, user_id, joined_at) VALUES (?, ?, ?)")
        .bind(id, user.id, now),
    ];
    if (opponent) {
      statements.push(env.DB.prepare(
        "INSERT INTO challenge_invites (id, challenge_id, from_user, to_user, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)"
      ).bind(crypto.randomUUID(), id, user.id, opponent.id, now));
    }
    await env.DB.batch(statements);
    if (opponent) {
      notifyLater(ctx, env, opponent.id, "invite",
        { challengeId: id, challengeName: name, fromName: user.name },
        { actorId: user.id, dedupeKey: `invite:${id}:${opponent.id}` });
    }
    return json({
      id, inviteCode: code,
      inviteSentTo: opponent ? { name: opponent.name, username: opponent.username || null } : null,
    }, 201);
  }

  if (path === "/api/challenges/join" && method === "POST") {
    const body = await readJson(request);
    const code = String(body.code || "").trim().toUpperCase();
    if (!/^[A-Z0-9]{4,12}$/.test(code)) {
      return fail("That invite code does not exist. Check it and try again.", 404);
    }
    const challenge = await env.DB.prepare("SELECT id FROM challenges WHERE invite_code = ?").bind(code).first();
    if (!challenge) return fail("That invite code does not exist. Check it and try again.", 404);
    const existingMembers = (await env.DB.prepare(
      "SELECT user_id FROM members WHERE challenge_id = ?"
    ).bind(challenge.id).all()).results;
    await env.DB.prepare(
      "INSERT INTO members (challenge_id, user_id, joined_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING"
    ).bind(challenge.id, user.id, new Date().toISOString()).run();
    for (const m of existingMembers) await addFriendship(env, user.id, m.user_id);
    return json({ id: challenge.id });
  }

  const challengeMatch = path.match(/^\/api\/challenges\/([A-Za-z0-9-]+)(\/.*)?$/);
  if (challengeMatch) {
    const challenge = await getChallenge(env, challengeMatch[1]);
    if (!challenge || !(await isMember(env, challenge.id, user.id))) {
      return fail("Challenge not found.", 404);
    }
    const sub = challengeMatch[2] || "";

    if (sub === "" && method === "GET") {
      return json(await challengeState(env, challenge, user, url.origin));
    }

    if (sub === "/history" && method === "GET") {
      const today = dateInTimezone(new Date(), challenge.timezone);
      const end = endDate(challenge.start_date, challenge.duration_days);
      const last = today > end ? end : today;
      const memberRows = (await env.DB.prepare(
        `SELECT u.id, u.name, u.username, u.picture, u.avatar_key, m.joined_at FROM members m JOIN users u ON u.id = m.user_id
         WHERE m.challenge_id = ? ORDER BY m.joined_at`
      ).bind(challenge.id).all()).results;
      const proofRows = (await env.DB.prepare(
        `SELECT p.id, p.user_id, p.day_date, p.note, p.reps, p.created_at, p.updated_at, p.approved_at, p.auto_approved,
                (SELECT COUNT(*) FROM reactions r WHERE r.proof_id = p.id) AS kudos_count,
                EXISTS(SELECT 1 FROM reactions r WHERE r.proof_id = p.id AND r.user_id = ?) AS kudos_by_me
         FROM proofs p WHERE p.challenge_id = ?`
      ).bind(user.id, challenge.id).all()).results;
      const proofMap = new Map(proofRows.map((p) => [`${p.user_id}|${p.day_date}`, p]));
      const days = [];
      for (let d = last; d >= challenge.start_date; d = addDays(d, -1)) {
        const day = dayNumber(challenge.start_date, d);
        days.push({
          date: d,
          dayNumber: day,
          reps: repsForDay(day, challenge.start_reps, challenge.daily_increase),
          members: memberRows
            .filter((m) => dateInTimezone(new Date(m.joined_at), challenge.timezone) <= d)
            .map((m) => {
              const proof = proofMap.get(`${m.id}|${d}`);
              return {
                userId: m.id,
                name: m.name,
                username: m.username || null,
                picture: pictureOf(m),
                isMe: m.id === user.id,
                proof: proof ? {
                  id: proof.id,
                  note: proof.note,
                  reps: proof.reps,
                  createdAt: proof.created_at,
                  kudosCount: proof.kudos_count,
                  kudosByMe: Boolean(proof.kudos_by_me),
                  status: approvalStatus(proof, Date.now()),
                  canApprove: approvalStatus(proof, Date.now()) === "pending" && m.id !== user.id,
                } : null,
              };
            }),
        });
      }
      const evaluated = evaluateMembers(
        memberRows.map((m) => ({
          userId: m.id,
          joinedDate: dateInTimezone(new Date(m.joined_at), challenge.timezone),
          proofDates: proofRows.filter((p) => p.user_id === m.id && approvalStatus(p, Date.now()) === "approved").map((p) => p.day_date),
          pendingDates: proofRows.filter((p) => p.user_id === m.id && approvalStatus(p, Date.now()) === "pending").map((p) => p.day_date),
        })),
        {
          startDate: challenge.start_date,
          durationDays: challenge.duration_days,
          startReps: challenge.start_reps,
          dailyIncrease: challenge.daily_increase,
        },
        today
      );
      return json({
        days,
        activity: challenge.activity || challenge.exercise,
        unit: challenge.unit || challenge.activity || challenge.exercise,
        streak: teamStreak(evaluated.completeDates, last, challenge.start_date),
        bestStreak: bestStreak(evaluated.completeDates),
        completeDatesCount: evaluated.completeDates.length,
        // Reps actually posted in this challenge, everyone together.
        // totalRepsOwed is the full year target, same as challenge state.
        totalReps: proofRows.reduce((sum, p) => sum + p.reps, 0),
        myTotalReps: proofRows.filter((p) => p.user_id === user.id).reduce((sum, p) => sum + p.reps, 0),
        totalRepsOwed: totalReps(challenge.duration_days, challenge.start_reps, challenge.daily_increase),
      });
    }

    if (sub === "/proof" && method === "POST") {
      const today = dateInTimezone(new Date(), challenge.timezone);
      const end = endDate(challenge.start_date, challenge.duration_days);
      if (today < challenge.start_date) return fail("The challenge has not started yet.");
      if (today > end) return fail("The challenge is finished.");
      const state = await challengeState(env, challenge, user, url.origin);
      const meMember = state.members.find((m) => m.isMe);
      if (meMember && meMember.out) return fail("You are out of this challenge. Start a rematch instead.", 403);

      if (Number(request.headers.get("content-length") || 0) > MAX_VIDEO_BYTES + 65536) {
        return fail("That video is over 20MB. Record a shorter one or lower the camera quality.", 413);
      }
      const form = await request.formData().catch(() => null);
      const file = form && form.get("video");
      if (!file || typeof file === "string") return fail("Pick a video first.");
      if (!VIDEO_TYPES.includes(file.type)) return fail("That file is not a video we can play. Use MP4, WebM or MOV.");
      if (file.size === 0) return fail("That video file is empty.");
      if (file.size > MAX_VIDEO_BYTES) return fail("That video is over 20MB. Record a shorter one or lower the camera quality.");

      const note = String(form.get("note") || "").trim().slice(0, 140) || null;
      const day = dayNumber(challenge.start_date, today);
      const reps = repsForDay(day, challenge.start_reps, challenge.daily_increase);
      const existing = await env.DB.prepare(
        "SELECT id, video_key FROM proofs WHERE challenge_id = ? AND user_id = ? AND day_date = ?"
      ).bind(challenge.id, user.id, today).first();

      const bytes = await file.arrayBuffer();
      if (!videoMagicOk(file.type, new Uint8Array(bytes.slice(0, 16)))) {
        return fail("That file is not a real video. Pick another.");
      }
      const key = `proof/${challenge.id}/${user.id}/${today}-${randomToken(6)}`;
      await storage.put(key, bytes, file.type);
      const now = new Date().toISOString();
      // No opponent yet: proof counts on posting. With an opponent, it
      // waits for their approval. Replacing a video resets approval.
      const solo = state.members.length < 2;
      if (existing) {
        await env.DB.prepare(
          `UPDATE proofs SET note = ?, video_key = ?, content_type = ?, size = ?, reps = ?, updated_at = ?,
           approved_by = NULL, approved_at = ?, auto_approved = ? WHERE id = ?`
        ).bind(note, key, file.type, file.size, reps, now, solo ? now : null, solo ? 1 : 0, existing.id).run();
        await storage.delete(existing.video_key).catch(() => {});
        return json({ id: existing.id, replaced: true, status: solo ? "approved" : "pending" });
      }
      const id = crypto.randomUUID();
      await env.DB.prepare(
        `INSERT INTO proofs (id, challenge_id, user_id, day_date, reps, note, video_key, content_type, size, created_at, updated_at, approved_at, auto_approved)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(id, challenge.id, user.id, today, reps, note, key, file.type, file.size, now, now, solo ? now : null, solo ? 1 : 0).run();
      if (!solo) {
        for (const member of state.members) {
          if (member.userId === user.id) continue;
          notifyLater(ctx, env, member.userId, "proof_posted",
            { challengeId: challenge.id, proofId: id, fromName: user.name },
            { actorId: user.id, dedupeKey: `proof-posted:${id}:${member.userId}` });
        }
      }
      return json({ id, replaced: false, status: solo ? "approved" : "pending" }, 201);
    }

    if (sub === "/nudge" && method === "POST") {
      const body = await readJson(request);
      const toUserId = String(body.toUserId || "").slice(0, 64);
      if (toUserId === user.id) return fail("You cannot nudge yourself.");
      if (!(await isMember(env, challenge.id, toUserId))) return fail("That person is not in this challenge.", 404);
      const recent = await env.DB.prepare(
        `SELECT 1 AS ok FROM nudges WHERE challenge_id = ? AND from_user = ? AND to_user = ?
         AND created_at >= ? LIMIT 1`
      ).bind(challenge.id, user.id, toUserId, new Date(Date.now() - 60 * 60 * 1000).toISOString()).first();
      if (recent) return json({ ok: true, alreadyNudged: true });
      await env.DB.prepare(
        "INSERT INTO nudges (id, challenge_id, from_user, to_user, created_at) VALUES (?, ?, ?, ?, ?)"
      ).bind(crypto.randomUUID(), challenge.id, user.id, toUserId, new Date().toISOString()).run();
      notifyLater(ctx, env, toUserId, "nudge",
        { challengeId: challenge.id, fromName: user.name },
        { actorId: user.id });
      return json({ ok: true });
    }

    if (sub === "/nudges/seen" && method === "POST") {
      await env.DB.prepare(
        "UPDATE nudges SET seen_at = ? WHERE challenge_id = ? AND to_user = ? AND seen_at IS NULL"
      ).bind(new Date().toISOString(), challenge.id, user.id).run();
      return json({ ok: true });
    }

    if (sub === "/restaurant" && method === "POST") {
      const state = await challengeState(env, challenge, user, url.origin);
      if (state.winner !== user.id) return fail("Only the winner picks the place.", 403);
      const body = await readJson(request);
      const restaurant = String(body.restaurant || "").trim().slice(0, 80);
      if (!restaurant) return fail("Name the restaurant.");
      await env.DB.prepare("UPDATE challenges SET restaurant = ? WHERE id = ?").bind(restaurant, challenge.id).run();
      return json({ ok: true });
    }

    if (sub === "/rematch" && method === "POST") {
      const today = dateInTimezone(new Date(), challenge.timezone);
      const id = crypto.randomUUID();
      const now = new Date().toISOString();
      await env.DB.batch([
        env.DB.prepare(
          `INSERT INTO challenges (id, owner_id, name, exercise, activity, unit, start_date, start_reps, daily_increase,
           duration_days, stake, timezone, invite_code, rematch_of, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          id, user.id, challenge.name, challenge.exercise,
          challenge.activity || challenge.exercise,
          challenge.unit || challenge.activity || challenge.exercise,
          addDays(today, 1),
          challenge.start_reps, challenge.daily_increase, challenge.duration_days,
          challenge.stake, challenge.timezone, inviteCode(), challenge.id, now
        ),
        env.DB.prepare("INSERT INTO members (challenge_id, user_id, joined_at) VALUES (?, ?, ?)")
          .bind(id, user.id, now),
      ]);
      return json({ id }, 201);
    }
  }

  const videoMatch = path.match(/^\/api\/proofs\/([A-Za-z0-9-]+)\/video$/);
  if (videoMatch && method === "GET") {
    const proof = await env.DB.prepare("SELECT * FROM proofs WHERE id = ?").bind(videoMatch[1]).first();
    if (!proof || !(await isMember(env, proof.challenge_id, user.id))) {
      return fail("Video not found.", 404);
    }
    const stored = await storage.get(proof.video_key);
    if (!stored) return fail("Video not found.", 404);
    const total = stored.body.byteLength;
    const headers = {
      "content-type": VIDEO_TYPES.includes(proof.content_type) ? proof.content_type : "application/octet-stream",
      "content-disposition": "inline; filename=\"proof-video\"",
      "cache-control": "private, max-age=3600",
      "accept-ranges": "bytes",
    };
    const range = request.headers.get("range");
    const rangeMatch = range && range.match(/^bytes=(\d*)-(\d*)$/);
    if (rangeMatch && (rangeMatch[1] || rangeMatch[2])) {
      let start = rangeMatch[1] ? Number(rangeMatch[1]) : 0;
      let endByte = rangeMatch[2] ? Number(rangeMatch[2]) : total - 1;
      if (!rangeMatch[1]) { start = Math.max(0, total - Number(rangeMatch[2])); endByte = total - 1; }
      endByte = Math.min(endByte, total - 1);
      if (start > endByte) {
        return new Response(null, { status: 416, headers: { "content-range": `bytes */${total}` } });
      }
      return new Response(stored.body.slice(start, endByte + 1), {
        status: 206,
        headers: { ...headers, "content-range": `bytes ${start}-${endByte}/${total}`, "content-length": String(endByte - start + 1) },
      });
    }
    return new Response(stored.body, { headers: { ...headers, "content-length": String(total) } });
  }

  return fail("Not found.", 404);
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);
    const path = url.pathname;
    try {
      if (request.method !== "GET" && request.method !== "HEAD" && !originOk(request)) {
        return withSecurity(fail("That request came from somewhere else. Reload the page.", 403), request);
      }
      if (path === "/auth/google" && request.method === "POST") {
        if (!csrfOk(request)) return withSecurity(fail("Reload the page and try again.", 403), request);
        return withSecurity(await googleLogin(env, request), request);
      }
      if (path === "/auth/register" && request.method === "POST") {
        if (!csrfOk(request)) return withSecurity(fail("Reload the page and try again.", 403), request);
        return withSecurity(await register(env, request), request);
      }
      if (path === "/auth/login" && request.method === "POST") {
        if (!csrfOk(request)) return withSecurity(fail("Reload the page and try again.", 403), request);
        return withSecurity(await passwordLogin(env, request), request);
      }
      if ((path === "/api/auth/forgot-password" || path === "/auth/forgot-password") && request.method === "POST") {
        if (!csrfOk(request)) return withSecurity(fail("Reload the page and try again.", 403), request);
        return withSecurity(await forgotPassword(env, request, url), request);
      }
      if ((path === "/api/auth/reset-password" || path === "/auth/reset-password") && request.method === "POST") {
        if (!csrfOk(request)) return withSecurity(fail("Reload the page and try again.", 403), request);
        return withSecurity(await resetPassword(env, request), request);
      }
      if (path === "/auth/demo" && request.method === "POST") {
        if (!csrfOk(request)) return withSecurity(fail("Reload the page and try again.", 403), request);
        return withSecurity(await demoLogin(env, request), request);
      }
      if (path === "/auth/logout" && request.method === "POST") {
        if (!csrfOk(request)) {
          return withSecurity(fail("Reload the page and try again.", 403), request);
        }
        const token = parseCookies(request).om_session;
        const logoutUser = await currentUser(env, request).catch(() => null);
        const logoutBody = await readJson(request).catch(() => ({}));
        if (logoutUser && logoutBody.endpoint) {
          await env.DB.prepare(
            "DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?"
          ).bind(logoutUser.id, String(logoutBody.endpoint).slice(0, 1024)).run().catch(() => {});
        }
        if (token) {
          await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?")
            .bind(await sha256(token + (env.SESSION_SECRET || ""))).run();
        }
        return withSecurity(json({ ok: true }, 200, {
          "set-cookie": [
            cookie("om_session", "", request, { maxAge: 0 }),
            cookie("om_csrf", "", request, { maxAge: 0, httpOnly: false }),
          ],
        }), request);
      }
      if (path.startsWith("/api/")) return withSecurity(await api(env, request, url, ctx), request);
      const avatarMatch = path.match(/^\/avatars\/([A-Za-z0-9-]+)$/);
      if (avatarMatch && request.method === "GET") {
        const row = await env.DB.prepare("SELECT avatar_key FROM users WHERE id = ?")
          .bind(avatarMatch[1]).first();
        if (!row || !row.avatar_key) return withSecurity(fail("Photo not found.", 404), request);
        const stored = await new KvVideoStorage(env.VIDEOS).get(row.avatar_key);
        if (!stored) return withSecurity(fail("Photo not found.", 404), request);
        return withSecurity(new Response(stored.body, {
          headers: {
            "content-type": AVATAR_TYPES.includes(stored.contentType) ? stored.contentType : "image/jpeg",
            "content-disposition": "inline; filename=\"photo\"",
            "cache-control": "public, max-age=31536000, immutable",
          },
        }), request);
      }
      const userPageMatch = path.match(/^\/u\/([A-Za-z0-9_]+)$/);
      if (userPageMatch && request.method === "GET") {
        const profile = await userByUsername(env, userPageMatch[1]);
        const escHtml = (v) => String(v == null ? "" : v)
          .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
          .replace(/"/g, "&quot;");
        if (!profile) {
          const notFound = HTML
            .replace("<title>One More</title>", "<title>Not found - One More</title>");
          return withSecurity(new Response(notFound, {
            status: 404,
            headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" },
          }), request);
        }
        const first = String(profile.name || "").trim().split(/\s+/)[0] || profile.name;
        const title = `${first} wants to challenge you on One More`;
        const description = profile.bio
          || `Join ${first} on One More. Pick a challenge, post a short clip every day, keep the streak alive. Ten seconds is enough.`;
        const picture = pictureOf(profile);
        const image = picture
          ? (picture.startsWith("http") ? picture : `${url.origin}${picture}`)
          : `${url.origin}/og.png?v=20261230-1`;
        const homeDesc = "Keep a streak with your friends. Any challenge, a short clip every day. Ten seconds is enough.";
        const homeImage = "https://one-more.fawazsibrahim.workers.dev/og.png?v=20261230-1";
        // HTML already carries the homepage OG/Twitter tags; swap in
        // this profile's values instead of adding a second set.
        const page = HTML
          .replace("<title>One More</title>", `<title>${escHtml(title)}</title>`)
          .replace(`<meta name="description" content="${homeDesc}">`,
            `<meta name="description" content="${escHtml(description)}">`)
          .replace('<link rel="canonical" href="https://one-more.fawazsibrahim.workers.dev/">',
            `<link rel="canonical" href="${escHtml(url.origin + "/u/" + profile.username)}">`)
          .replace('<meta property="og:type" content="website">',
            '<meta property="og:type" content="profile">')
          .replace('<meta property="og:title" content="One More">',
            `<meta property="og:title" content="${escHtml(title)}">`)
          .replace(`<meta property="og:description" content="${homeDesc}">`,
            `<meta property="og:description" content="${escHtml(description)}">`)
          .replace('<meta property="og:url" content="https://one-more.fawazsibrahim.workers.dev/">',
            `<meta property="og:url" content="${escHtml(url.origin + "/u/" + profile.username)}">`)
          .replace(`<meta property="og:image" content="${homeImage}">`,
            `<meta property="og:image" content="${escHtml(image)}">`)
          .replace('<meta name="twitter:title" content="One More">',
            `<meta name="twitter:title" content="${escHtml(title)}">`)
          .replace(`<meta name="twitter:description" content="${homeDesc}">`,
            `<meta name="twitter:description" content="${escHtml(description)}">`)
          .replace(`<meta name="twitter:image" content="${homeImage}">`,
            `<meta name="twitter:image" content="${escHtml(image)}">`);
        return withSecurity(new Response(page, {
          headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" },
        }), request);
      }
      if (path === "/privacy") {
        return withSecurity(new Response(PRIVACY_HTML, {
          headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=3600" },
        }), request);
      }
      if (path === "/manifest.webmanifest") {
        return withSecurity(new Response(MANIFEST, { headers: { "content-type": "application/manifest+json", "cache-control": "public, max-age=86400" } }), request);
      }
      if (path === "/icon.svg") {
        return withSecurity(new Response(ICON_SVG, { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=31536000, immutable" } }), request);
      }
      if (path === "/og.png") {
        const bytes = Uint8Array.from(atob(OG_PNG_B64), (ch) => ch.charCodeAt(0));
        return withSecurity(new Response(bytes, { headers: { "content-type": "image/png", "content-length": String(bytes.length), "cache-control": "public, max-age=86400" } }), request);
      }
      if (path === "/icon-192.png" || path === "/icon-512.png") {
        const b64 = path === "/icon-192.png" ? ICON_192_PNG_B64 : ICON_512_PNG_B64;
        const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
        return withSecurity(new Response(bytes, { headers: { "content-type": "image/png", "cache-control": "public, max-age=31536000, immutable" } }), request);
      }
      if (path === "/sw.js") {
        return withSecurity(new Response(SERVICE_WORKER, { headers: { "content-type": "text/javascript", "cache-control": "no-cache" } }), request);
      }
      if (path === "/reset" && request.method === "GET") {
        // The query string carries the code. Never cache this page.
        return withSecurity(new Response(HTML, {
          headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
        }), request);
      }
      const htmlEtag = etagFor(HTML);
      if (notModified(request, htmlEtag)) {
        return withSecurity(new Response(null, { status: 304, headers: { etag: htmlEtag, "cache-control": "no-cache" } }), request);
      }
      return withSecurity(new Response(HTML, {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache", etag: htmlEtag },
      }), request);
    } catch (err) {
      if (err instanceof HttpError) {
        return withSecurity(fail(err.message, err.status), request);
      }
      console.error(err);
      return withSecurity(fail("Something went wrong on the server. Try again.", 500), request);
    }
  },
  async scheduled(event, env, ctx) {
    ctx.waitUntil(runPushReminders(env).catch(() => {}));
  },
};

