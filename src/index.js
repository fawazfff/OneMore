// One More: a single Cloudflare Worker serving the app, the API and auth.
// Data in D1 (binding DB), videos in KV (binding VIDEOS, see storage.js).

import {
  DURATION_DAYS, addDays, dayNumber, endDate, repsForDay, totalReps,
  dateInTimezone, msUntilMidnight, teamStreak, evaluateMembers,
  bestStreak, personalStreak, weekOf,
} from "./logic.js";
import { KvVideoStorage, MAX_VIDEO_BYTES } from "./storage.js";
import { verifyGoogleIdToken } from "./google-auth.js";
import {
  normalizeEmail, isValidEmail, validatePassword, hashPassword, verifyPassword,
} from "./password.js";
import { HTML, PRIVACY_HTML, MANIFEST, ICON_SVG, SERVICE_WORKER } from "./ui.js";
import { ICON_192_PNG_B64, ICON_512_PNG_B64 } from "./icons.js";

const SESSION_DAYS = 30;
const VIDEO_TYPES = ["video/mp4", "video/webm", "video/quicktime", "video/x-m4v", "video/3gpp", "video/mpeg"];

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
  await env.DB.prepare("INSERT INTO sessions (token_hash, user_id, expires_at, created_at) VALUES (?, ?, ?, ?)")
    .bind(await sha256(token + (env.SESSION_SECRET || "")), userId, expires.toISOString(), now.toISOString())
    .run();
  return [
    cookie("om_session", token, request),
    cookie("om_csrf", csrf, request, { httpOnly: false }),
  ];
}

async function currentUser(env, request) {
  const token = parseCookies(request).om_session;
  if (!token) return null;
  const row = await env.DB.prepare(
    `SELECT u.id, u.email, u.name, u.picture, s.expires_at
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ?`
  ).bind(await sha256(token + (env.SESSION_SECRET || ""))).first();
  if (!row) return null;
  if (new Date(row.expires_at) < new Date()) return null;
  return { id: row.id, email: row.email, name: row.name, picture: row.picture };
}

function csrfOk(request) {
  const cookies = parseCookies(request);
  const header = request.headers.get("x-csrf-token");
  return Boolean(cookies.om_csrf && header && cookies.om_csrf === header);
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
    `SELECT u.id, u.name, u.picture, m.joined_at FROM members m
     JOIN users u ON u.id = m.user_id WHERE m.challenge_id = ? ORDER BY m.joined_at`
  ).bind(challenge.id).all()).results;

  const proofRows = (await env.DB.prepare(
    "SELECT id, user_id, day_date, note, created_at FROM proofs WHERE challenge_id = ?"
  ).bind(challenge.id).all()).results;

  const proofsByUser = new Map(memberRows.map((m) => [m.id, []]));
  const todayProofByUser = new Map();
  for (const p of proofRows) {
    if (!proofsByUser.has(p.user_id)) proofsByUser.set(p.user_id, []);
    proofsByUser.get(p.user_id).push(p.day_date);
    if (p.day_date === today) todayProofByUser.set(p.user_id, p);
  }

  const evaluated = evaluateMembers(
    memberRows.map((m) => ({
      userId: m.id,
      joinedDate: dateInTimezone(new Date(m.joined_at), challenge.timezone),
      proofDates: proofsByUser.get(m.id) || [],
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
    exercise: challenge.exercise,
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
    members: memberRows.map((m) => {
      const e = evalByUser.get(m.id);
      const proof = todayProofByUser.get(m.id);
      return {
        userId: m.id,
        name: m.name,
        picture: m.picture,
        isMe: m.id === user.id,
        out: e.out,
        outDate: e.outDate,
        postedToday: e.postedToday,
        repsDone: e.repsDone,
        daysPosted: e.daysPosted,
        streak: personalStreak(proofsByUser.get(m.id) || [], today > end ? end : today),
        todayProof: proof ? { id: proof.id, note: proof.note, createdAt: proof.created_at } : null,
      };
    }),
  };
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

async function authRateLimited(env, email, ip) {
  const since = new Date(Date.now() - AUTH_WINDOW_MS).toISOString();
  const row = await env.DB.prepare(
    "SELECT COUNT(*) AS n FROM auth_attempts WHERE email = ? AND ip = ? AND success = 0 AND created_at >= ?"
  ).bind(email, ip, since).first();
  return row && row.n >= AUTH_MAX_FAILURES;
}

async function recordAuthAttempt(env, email, ip, success) {
  const now = new Date();
  await env.DB.batch([
    env.DB.prepare(
      "INSERT INTO auth_attempts (id, email, ip, created_at, success) VALUES (?, ?, ?, ?, ?)"
    ).bind(crypto.randomUUID(), email, ip, now.toISOString(), success ? 1 : 0),
    // Old attempts are no use to anyone. Keep the table small.
    env.DB.prepare("DELETE FROM auth_attempts WHERE created_at < ?")
      .bind(new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString()),
  ]);
}

function publicUser(row) {
  return row ? { id: row.id, email: row.email, name: row.name, picture: row.picture } : null;
}

async function userByEmail(env, email) {
  return env.DB.prepare("SELECT * FROM users WHERE lower(email) = ?").bind(email).first();
}

async function startSession(env, request, userRow, status = 200) {
  const sessionCookies = await createSession(env, request, userRow.id);
  return json({ ok: true, user: publicUser(userRow) }, status, { "set-cookie": sessionCookies });
}

async function register(env, request) {
  const body = await request.json().catch(() => ({}));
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
    await recordAuthAttempt(env, email, ip, false);
    if (existing.google_sub && !existing.password_hash) {
      return fail("That email already uses Google sign-in. Sign in with Google.", 409);
    }
    return fail("An account with that email already exists. Sign in instead.", 409);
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
    return fail("An account with that email already exists. Sign in instead.", 409);
  }
  await recordAuthAttempt(env, email, ip, true);
  return startSession(env, request, { id, email, name, picture: null }, 201);
}

async function passwordLogin(env, request) {
  const body = await request.json().catch(() => ({}));
  const email = normalizeEmail(body.email);
  const password = String(body.password || "");
  const ip = clientIp(request);
  if (email && await authRateLimited(env, email, ip)) {
    return fail("Too many tries. Wait 15 minutes and try again.", 429);
  }

  // One plain message for every failure, so nobody can probe which
  // emails have accounts or which ones only use Google.
  const user = email ? await userByEmail(env, email) : null;
  const ok = Boolean(user && user.password_hash) && await verifyPassword(password, {
    hash: user.password_hash, salt: user.password_salt, iterations: user.password_iterations,
  });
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
  return startSession(env, request, user);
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
  const body = await request.json().catch(() => ({}));
  let claims;
  try {
    claims = await verifyGoogleIdToken(body.credential, env.GOOGLE_CLIENT_ID);
  } catch (err) {
    return fail(err.message || "Google sign-in failed. Try again.", 401);
  }
  const email = claims.email ? normalizeEmail(claims.email) : null;
  const fillName = claims.name && claims.name.trim() ? claims.name.trim() : null;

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
    ).bind(id, claims.sub, email, fillName || "No name", claims.picture || null, new Date().toISOString()).run();
    user = { id, email, name: fillName || "No name", picture: claims.picture || null };
  } else {
    // Attach the Google identity if this was a password account, fill
    // only what is missing, and lowercase the stored email.
    const name = (!user.name || user.name === "No name") && fillName ? fillName : user.name;
    const picture = user.picture || claims.picture || null;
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
  return startSession(env, request, user);
}

async function demoLogin(env, request) {
  if (env.ALLOW_DEMO_LOGIN !== "1") return fail("Demo login is off.", 404);
  const body = await request.json().catch(() => ({}));
  const who = body.who === "friend" ? "friend" : "fawaz";
  const id = `demo-${who}`;
  const name = who === "friend" ? "Friend" : "Fawaz";
  await env.DB.prepare(
    "INSERT INTO users (id, google_sub, email, name, picture, created_at) VALUES (?, NULL, ?, ?, NULL, ?) ON CONFLICT(id) DO NOTHING"
  ).bind(id, `${who}@demo.local`, name, new Date().toISOString()).run();
  const sessionCookies = await createSession(env, request, id);
  return json({ ok: true }, 200, { "set-cookie": sessionCookies });
}

// ---------- API routes ----------
async function api(env, request, url) {
  const path = url.pathname;
  const method = request.method;
  const storage = new KvVideoStorage(env.VIDEOS);

  if (path === "/api/me" && method === "GET") {
    const user = await currentUser(env, request);
    const extra = {};
    if (!parseCookies(request).om_csrf) {
      extra["set-cookie"] = [cookie("om_csrf", randomToken(16), request, { httpOnly: false })];
    }
    return json({
      user,
      demoAllowed: env.ALLOW_DEMO_LOGIN === "1",
      googleConfigured: Boolean(env.GOOGLE_CLIENT_ID),
      googleClientId: env.GOOGLE_CLIENT_ID || null,
    }, 200, extra);
  }

  const inviteMatch = path.match(/^\/api\/invite\/([A-Za-z0-9]+)$/);
  if (inviteMatch && method === "GET") {
    const challenge = await env.DB.prepare(
      `SELECT c.*, u.name AS owner_name,
       (SELECT COUNT(*) FROM members m WHERE m.challenge_id = c.id) AS member_count
       FROM challenges c JOIN users u ON u.id = c.owner_id WHERE c.invite_code = ?`
    ).bind(inviteMatch[1].toUpperCase()).first();
    if (!challenge) return fail("That invite code does not exist. Check it and try again.", 404);
    const user = await currentUser(env, request);
    return json({
      challengeId: challenge.id,
      name: challenge.name,
      ownerName: challenge.owner_name,
      memberCount: challenge.member_count,
      exercise: challenge.exercise,
      startDate: challenge.start_date,
      startReps: challenge.start_reps,
      dailyIncrease: challenge.daily_increase,
      stake: challenge.stake,
      alreadyMember: user ? await isMember(env, challenge.id, user.id) : false,
    });
  }

  const user = await currentUser(env, request);
  if (!user) return fail("Sign in first.", 401);
  if (method !== "GET" && !csrfOk(request)) return fail("Your session needs a refresh. Reload the page.", 403);

  if (path === "/api/feed" && method === "GET") {
    const rows = (await env.DB.prepare(
      `SELECT p.id, p.challenge_id, c.name AS challenge_name, p.user_id,
              u.name, u.picture, p.day_date, p.reps, p.note, p.created_at,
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
        userId: p.user_id,
        name: p.name,
        picture: p.picture,
        isMe: p.user_id === user.id,
        dayDate: p.day_date,
        reps: p.reps,
        note: p.note,
        createdAt: p.created_at,
        kudosCount: p.kudos_count,
        kudosByMe: Boolean(p.kudos_by_me),
      })),
    });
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
    if (!challengeRows.length) return json({ friends: [], challenges });

    const ids = challengeRows.map((c) => c.id);
    const marks = ids.map(() => "?").join(", ");
    const todayByChallenge = new Map(
      challengeRows.map((c) => [c.id, dateInTimezone(new Date(), c.timezone)])
    );
    const memberRows = (await env.DB.prepare(
      `SELECT m.challenge_id, u.id, u.name, u.picture FROM members m
       JOIN users u ON u.id = m.user_id
       WHERE m.challenge_id IN (${marks}) AND u.id != ?`
    ).bind(...ids, user.id).all()).results;
    const proofRows = (await env.DB.prepare(
      `SELECT user_id, challenge_id, day_date, reps FROM proofs
       WHERE challenge_id IN (${marks}) AND user_id != ?`
    ).bind(...ids, user.id).all()).results;

    const byUser = new Map();
    for (const m of memberRows) {
      if (!byUser.has(m.id)) {
        byUser.set(m.id, {
          userId: m.id, name: m.name, picture: m.picture,
          challenges: [], postedToday: false, dates: new Set(),
          totalReps: 0, streak: 0, datesByChallenge: new Map(),
        });
      }
      const challenge = challenges.find((c) => c.id === m.challenge_id);
      byUser.get(m.id).challenges.push({ id: challenge.id, name: challenge.name });
    }
    for (const p of proofRows) {
      const friend = byUser.get(p.user_id);
      if (!friend) continue;
      friend.dates.add(p.day_date);
      friend.totalReps += p.reps;
      if (p.day_date === todayByChallenge.get(p.challenge_id)) friend.postedToday = true;
      if (!friend.datesByChallenge.has(p.challenge_id)) friend.datesByChallenge.set(p.challenge_id, []);
      friend.datesByChallenge.get(p.challenge_id).push(p.day_date);
    }
    const friends = [...byUser.values()].map((f) => {
      for (const [challengeId, dates] of f.datesByChallenge) {
        f.streak = Math.max(f.streak, personalStreak(dates, todayByChallenge.get(challengeId)));
      }
      return {
        userId: f.userId,
        name: f.name,
        picture: f.picture,
        challenges: f.challenges,
        postedToday: f.postedToday,
        daysPosted: f.dates.size,
        totalReps: f.totalReps,
        streak: f.streak,
      };
    }).sort((a, b) => Number(b.postedToday) - Number(a.postedToday) || a.name.localeCompare(b.name));
    return json({ friends, challenges });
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
    return json({
      user,
      totalReps: proofRows.reduce((sum, p) => sum + p.reps, 0),
      daysPosted: new Set(proofRows.map((p) => p.day_date)).size,
      currentStreak,
      bestStreak: best,
      challengeCount: challengeRows.length,
    });
  }

  if (path === "/api/profile" && method === "POST") {
    const body = await request.json().catch(() => ({}));
    const name = String(body.name || "").trim();
    if (!name) return fail("Enter your name.");
    if (name.length > 80) return fail("Use a name with 80 characters or fewer.");
    await env.DB.prepare("UPDATE users SET name = ? WHERE id = ?").bind(name, user.id).run();
    return json({ user: { ...user, name } });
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
        id: state.id, name: state.name, exercise: state.exercise, phase: state.phase,
        startDate: state.startDate, startReps: state.startReps, dayNumber: state.dayNumber,
        durationDays: state.durationDays, repsToday: state.repsToday, streak: state.streak,
        postedToday: Boolean(meMember && meMember.postedToday),
        winnerName: winner ? winner.name : null,
      });
    }
    return json({ challenges: summaries });
  }

  if (path === "/api/challenges" && method === "POST") {
    const body = await request.json().catch(() => ({}));
    const name = String(body.name || "").trim().slice(0, 80);
    const exercise = String(body.exercise || "push-ups").trim().slice(0, 40) || "push-ups";
    const startDate = String(body.startDate || "2027-01-01");
    const startReps = Math.min(1000, Math.max(1, Number(body.startReps) || 1));
    const dailyIncrease = Math.min(100, Math.max(0, Number(body.dailyIncrease ?? 1)));
    const stake = String(body.stake || "Loser buys dinner, winner picks the place").trim().slice(0, 140);
    const timezone = String(body.timezone || "Africa/Lagos");
    if (!name) return fail("Give the challenge a name.");
    if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate)) return fail("Pick a start date.");
    try { new Intl.DateTimeFormat("en", { timeZone: timezone }); }
    catch { return fail("That timezone is not valid."); }

    const id = crypto.randomUUID();
    let code = inviteCode();
    for (let attempt = 0; attempt < 5; attempt++) {
      const clash = await env.DB.prepare("SELECT 1 AS ok FROM challenges WHERE invite_code = ?").bind(code).first();
      if (!clash) break;
      code = inviteCode();
    }
    const now = new Date().toISOString();
    await env.DB.batch([
      env.DB.prepare(
        `INSERT INTO challenges (id, owner_id, name, exercise, start_date, start_reps, daily_increase,
         duration_days, stake, timezone, invite_code, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(id, user.id, name, exercise, startDate, startReps, dailyIncrease, DURATION_DAYS, stake, timezone, code, now),
      env.DB.prepare("INSERT INTO members (challenge_id, user_id, joined_at) VALUES (?, ?, ?)")
        .bind(id, user.id, now),
    ]);
    return json({ id, inviteCode: code }, 201);
  }

  if (path === "/api/challenges/join" && method === "POST") {
    const body = await request.json().catch(() => ({}));
    const code = String(body.code || "").trim().toUpperCase();
    const challenge = await env.DB.prepare("SELECT id FROM challenges WHERE invite_code = ?").bind(code).first();
    if (!challenge) return fail("That invite code does not exist. Check it and try again.", 404);
    await env.DB.prepare(
      "INSERT INTO members (challenge_id, user_id, joined_at) VALUES (?, ?, ?) ON CONFLICT DO NOTHING"
    ).bind(challenge.id, user.id, new Date().toISOString()).run();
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
        `SELECT u.id, u.name, u.picture, m.joined_at FROM members m JOIN users u ON u.id = m.user_id
         WHERE m.challenge_id = ? ORDER BY m.joined_at`
      ).bind(challenge.id).all()).results;
      const proofRows = (await env.DB.prepare(
        `SELECT p.id, p.user_id, p.day_date, p.note, p.reps, p.created_at,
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
                picture: m.picture,
                isMe: m.id === user.id,
                proof: proof ? {
                  id: proof.id,
                  note: proof.note,
                  reps: proof.reps,
                  createdAt: proof.created_at,
                  kudosCount: proof.kudos_count,
                  kudosByMe: Boolean(proof.kudos_by_me),
                } : null,
              };
            }),
        });
      }
      const evaluated = evaluateMembers(
        memberRows.map((m) => ({
          userId: m.id,
          joinedDate: dateInTimezone(new Date(m.joined_at), challenge.timezone),
          proofDates: proofRows.filter((p) => p.user_id === m.id).map((p) => p.day_date),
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

      const key = `proof/${challenge.id}/${user.id}/${today}-${randomToken(6)}`;
      await storage.put(key, await file.arrayBuffer(), file.type);
      const now = new Date().toISOString();
      if (existing) {
        await env.DB.prepare(
          "UPDATE proofs SET note = ?, video_key = ?, content_type = ?, size = ?, reps = ?, updated_at = ? WHERE id = ?"
        ).bind(note, key, file.type, file.size, reps, now, existing.id).run();
        await storage.delete(existing.video_key).catch(() => {});
        return json({ id: existing.id, replaced: true });
      }
      const id = crypto.randomUUID();
      await env.DB.prepare(
        `INSERT INTO proofs (id, challenge_id, user_id, day_date, reps, note, video_key, content_type, size, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
      ).bind(id, challenge.id, user.id, today, reps, note, key, file.type, file.size, now, now).run();
      return json({ id, replaced: false }, 201);
    }

    if (sub === "/nudge" && method === "POST") {
      const body = await request.json().catch(() => ({}));
      const toUserId = String(body.toUserId || "");
      if (toUserId === user.id) return fail("You cannot nudge yourself.");
      if (!(await isMember(env, challenge.id, toUserId))) return fail("That person is not in this challenge.", 404);
      await env.DB.prepare(
        "INSERT INTO nudges (id, challenge_id, from_user, to_user, created_at) VALUES (?, ?, ?, ?, ?)"
      ).bind(crypto.randomUUID(), challenge.id, user.id, toUserId, new Date().toISOString()).run();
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
      const body = await request.json().catch(() => ({}));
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
          `INSERT INTO challenges (id, owner_id, name, exercise, start_date, start_reps, daily_increase,
           duration_days, stake, timezone, invite_code, rematch_of, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
        ).bind(
          id, user.id, challenge.name, challenge.exercise, addDays(today, 1),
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
      "content-type": proof.content_type,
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
  async fetch(request, env) {
    const url = new URL(request.url);
    const path = url.pathname;
    try {
      if (path === "/auth/google" && request.method === "POST") {
        if (!csrfOk(request)) return fail("Reload the page and try again.", 403);
        return googleLogin(env, request);
      }
      if (path === "/auth/register" && request.method === "POST") {
        if (!csrfOk(request)) return fail("Reload the page and try again.", 403);
        return register(env, request);
      }
      if (path === "/auth/login" && request.method === "POST") {
        if (!csrfOk(request)) return fail("Reload the page and try again.", 403);
        return passwordLogin(env, request);
      }
      if (path === "/auth/demo" && request.method === "POST") {
        if (!csrfOk(request)) return fail("Reload the page and try again.", 403);
        return demoLogin(env, request);
      }
      if (path === "/auth/logout" && request.method === "POST") {
        const token = parseCookies(request).om_session;
        if (token) {
          await env.DB.prepare("DELETE FROM sessions WHERE token_hash = ?")
            .bind(await sha256(token + (env.SESSION_SECRET || ""))).run();
        }
        return json({ ok: true }, 200, {
          "set-cookie": cookie("om_session", "", request, { maxAge: 0 }),
        });
      }
      if (path.startsWith("/api/")) return api(env, request, url);
      if (path === "/privacy") {
        return new Response(PRIVACY_HTML, {
          headers: { "content-type": "text/html; charset=utf-8", "cache-control": "public, max-age=3600" },
        });
      }
      if (path === "/manifest.webmanifest") {
        return new Response(MANIFEST, { headers: { "content-type": "application/manifest+json" } });
      }
      if (path === "/icon.svg") {
        return new Response(ICON_SVG, { headers: { "content-type": "image/svg+xml", "cache-control": "public, max-age=86400" } });
      }
      if (path === "/icon-192.png" || path === "/icon-512.png") {
        const b64 = path === "/icon-192.png" ? ICON_192_PNG_B64 : ICON_512_PNG_B64;
        const bytes = Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
        return new Response(bytes, { headers: { "content-type": "image/png", "cache-control": "public, max-age=86400" } });
      }
      if (path === "/sw.js") {
        return new Response(SERVICE_WORKER, { headers: { "content-type": "text/javascript", "cache-control": "no-cache" } });
      }
      return new Response(HTML, {
        headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-cache" },
      });
    } catch (err) {
      console.error(err);
      return fail("Something went wrong on the server. Try again.", 500);
    }
  },
};
