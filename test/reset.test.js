// Forgot password: full flow against an in-memory SQLite stand-in for
// D1 with every migration applied. Brevo is stubbed by replacing fetch,
// so no real email is ever sent in tests.
import { test, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { readFileSync, readdirSync } from "node:fs";
import worker from "../src/index.js";
import {
  generateResetCode, isResetCodeFormat, resetEmailContent,
  RESET_GENERIC_MESSAGE, RESET_MAX_ATTEMPTS,
} from "../src/reset.js";
import { hashPassword, verifyPassword } from "../src/password.js";
import { HTML, SERVICE_WORKER } from "../src/ui.js";

function makeEnv() {
  const db = new DatabaseSync(":memory:");
  const dir = new URL("../migrations/", import.meta.url);
  for (const file of readdirSync(dir).sort()) {
    db.exec(readFileSync(new URL(file, dir), "utf8"));
  }
  const prepare = (sql) => {
    let params = [];
    const stmt = {
      bind(...args) { params = args; return stmt; },
      async first() { return db.prepare(sql).get(...params) || null; },
      async all() { return { results: db.prepare(sql).all(...params) }; },
      async run() {
        const info = db.prepare(sql).run(...params);
        return { meta: { changes: Number(info.changes) } };
      },
    };
    return stmt;
  };
  return {
    rawDb: db,
    DB: {
      prepare,
      async batch(statements) {
        const out = [];
        for (const s of statements) out.push(await s.run());
        return out;
      },
    },
    VIDEOS: { get: async () => null, put: async () => {}, delete: async () => {} },
    SESSION_SECRET: "test-secret",
    GOOGLE_CLIENT_ID: "test-client-id",
    ALLOW_DEMO_LOGIN: "0",
    BREVO_API_KEY: "test-brevo-key",
  };
}

let sentEmails;
let realFetch;
beforeEach(() => {
  sentEmails = [];
  realFetch = globalThis.fetch;
  globalThis.fetch = async (url, options = {}) => {
    assert.match(String(url), /api\.brevo\.com\/v3\/smtp\/email/);
    sentEmails.push(JSON.parse(options.body));
    return new Response(JSON.stringify({ messageId: "test" }), { status: 201 });
  };
});
afterEach(() => { globalThis.fetch = realFetch; });

function client(env) {
  const jar = new Map();
  async function req(path, { method = "GET", json, headers = {} } = {}) {
    const h = { ...headers };
    if (jar.size) h.cookie = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    if (method !== "GET" && jar.has("om_csrf")) h["x-csrf-token"] = decodeURIComponent(jar.get("om_csrf"));
    let body;
    if (json !== undefined) { h["content-type"] = "application/json"; body = JSON.stringify(json); }
    const res = await worker.fetch(
      new Request(`https://one-more.example${path}`, { method, headers: h, body }), env);
    for (const c of res.headers.getSetCookie()) {
      const [pair] = c.split(";");
      const i = pair.indexOf("=");
      jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
    const data = await res.clone().json().catch(() => ({}));
    return { res, data };
  }
  return { req, jar };
}

async function seedUser(env, { email = "ada@example.com", password = "old password 1", googleOnly = false } = {}) {
  const hashed = googleOnly ? { hash: null, salt: null, iterations: null } : await hashPassword(password);
  env.rawDb.prepare(
    `INSERT INTO users (id, google_sub, email, name, picture, password_hash, password_salt,
     password_iterations, username, created_at) VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?)`
  ).run(crypto.randomUUID(), googleOnly ? "google-sub-1" : null, email, "Ada",
    hashed.hash, hashed.salt, hashed.iterations, `ada_${Math.floor(Math.random() * 1e9)}`,
    new Date().toISOString());
  return env.rawDb.prepare("SELECT * FROM users WHERE email = ?").get(email);
}

function codeFromLastEmail() {
  const mail = sentEmails.at(-1);
  assert.ok(mail, "an email was sent");
  const match = mail.textContent.match(/\n(\d{6})\n/);
  assert.ok(match, "email carries a 6-digit code");
  return match[1];
}

test("code generation and format", () => {
  for (let i = 0; i < 200; i++) assert.match(generateResetCode(), /^[0-9]{6}$/);
  assert.equal(isResetCodeFormat("012345"), true);
  assert.equal(isResetCodeFormat("12345"), false);
  assert.equal(isResetCodeFormat("abcdef"), false);
  const content = resetEmailContent({
    email: "ada@example.com", code: "012345",
    origin: "https://one-more.example", googleOnly: true,
  });
  assert.match(content.textContent, /012345/);
  assert.match(content.textContent, /\/reset\?email=ada%40example\.com&code=012345/);
  assert.match(content.textContent, /15 minutes/);
  assert.match(content.textContent, /ignore this email/);
  assert.match(content.textContent, /sign in with Google/);
  assert.doesNotMatch(content.textContent + content.htmlContent, /—/);
});

test("forgot is generic for unknown and known emails, code stored hashed", async () => {
  const env = makeEnv();
  const user = await seedUser(env);
  const c = client(env);
  await c.req("/api/me");

  const unknown = await c.req("/api/auth/forgot-password", {
    method: "POST", json: { email: "ghost@example.com" },
  });
  assert.equal(unknown.res.status, 200);
  assert.equal(unknown.data.message, RESET_GENERIC_MESSAGE);
  assert.equal(sentEmails.length, 0, "no email for unknown account");

  const bad = await c.req("/api/auth/forgot-password", {
    method: "POST", json: { email: "not-an-email" },
  });
  assert.equal(bad.data.message, RESET_GENERIC_MESSAGE);
  assert.equal(sentEmails.length, 0);

  const known = await c.req("/api/auth/forgot-password", {
    method: "POST", json: { email: "ADA@example.com" },
  });
  assert.equal(known.res.status, 200);
  assert.deepEqual(known.data, unknown.data, "same answer either way");
  assert.equal(sentEmails.length, 1);
  assert.equal(sentEmails[0].to[0].email, "ada@example.com");
  assert.equal(sentEmails[0].sender.email, "fawazsibrahim@gmail.com");

  const code = codeFromLastEmail();
  const row = env.rawDb.prepare("SELECT * FROM password_resets WHERE user_id = ?").get(user.id);
  assert.ok(row);
  assert.notEqual(row.code_hash, code);
  assert.ok(!row.code_hash.includes(code), "plain code is not in the stored hash");
  assert.equal(row.attempts, 0);
  const ttl = new Date(row.expires_at) - new Date(row.created_at);
  assert.ok(Math.abs(ttl - 15 * 60 * 1000) < 5000, "15 minute expiry");
});

test("full reset: wrong code, then right code, sessions revoked, old password dead", async () => {
  const env = makeEnv();
  await seedUser(env);
  const signedIn = client(env);
  await signedIn.req("/api/me");
  let r = await signedIn.req("/auth/login", {
    method: "POST", json: { email: "ada@example.com", password: "old password 1" },
  });
  assert.equal(r.res.status, 200);

  const c = client(env);
  await c.req("/api/me");
  await c.req("/api/auth/forgot-password", { method: "POST", json: { email: "ada@example.com" } });
  const code = codeFromLastEmail();
  const wrongCode = code === "000000" ? "000001" : "000000";

  r = await c.req("/api/auth/reset-password", {
    method: "POST", json: { email: "ada@example.com", code: wrongCode, password: "new password 2" },
  });
  assert.equal(r.res.status, 400);
  assert.match(r.data.error, /wrong or has expired/);

  r = await c.req("/api/auth/reset-password", {
    method: "POST", json: { email: "ada@example.com", code, password: "short" },
  });
  assert.equal(r.res.status, 400);
  assert.match(r.data.error, /at least 8/);

  r = await c.req("/api/auth/reset-password", {
    method: "POST", json: { email: "ada@example.com", code, password: "new password 2" },
  });
  assert.equal(r.res.status, 200, JSON.stringify(r.data));
  assert.equal(r.data.user.email, "ada@example.com");

  // The other signed-in session is revoked, this one is fresh.
  r = await signedIn.req("/api/me");
  assert.equal(r.data.user, null, "old session revoked");
  r = await c.req("/api/me");
  assert.equal(r.data.user.email, "ada@example.com", "signed in fresh after reset");

  // Code is single use.
  const c2 = client(env);
  await c2.req("/api/me");
  r = await c2.req("/api/auth/reset-password", {
    method: "POST", json: { email: "ada@example.com", code, password: "third password 3" },
  });
  assert.equal(r.res.status, 400, "used code refused");

  // Old password fails, new one works.
  r = await c2.req("/auth/login", {
    method: "POST", json: { email: "ada@example.com", password: "old password 1" },
  });
  assert.equal(r.res.status, 401);
  r = await c2.req("/auth/login", {
    method: "POST", json: { email: "ada@example.com", password: "new password 2" },
  });
  assert.equal(r.res.status, 200);
});

test("expired code and attempt limit kill the code", async () => {
  const env = makeEnv();
  await seedUser(env);
  const c = client(env);
  await c.req("/api/me");
  await c.req("/api/auth/forgot-password", { method: "POST", json: { email: "ada@example.com" } });
  const code = codeFromLastEmail();
  env.rawDb.prepare("UPDATE password_resets SET expires_at = ?")
    .run(new Date(Date.now() - 1000).toISOString());
  let r = await c.req("/api/auth/reset-password", {
    method: "POST", json: { email: "ada@example.com", code, password: "new password 2" },
  });
  assert.equal(r.res.status, 400, "expired code refused");

  // Fresh code, burn the attempts with wrong guesses.
  await c.req("/api/auth/forgot-password", { method: "POST", json: { email: "ada@example.com" } });
  const code2 = codeFromLastEmail();
  const wrongCode = code2 === "000000" ? "000001" : "000000";
  for (let i = 0; i < RESET_MAX_ATTEMPTS; i++) {
    r = await c.req("/api/auth/reset-password", {
      method: "POST", json: { email: "ada@example.com", code: wrongCode, password: "new password 2" },
    });
    assert.equal(r.res.status, 400);
  }
  r = await c.req("/api/auth/reset-password", {
    method: "POST", json: { email: "ada@example.com", code: code2, password: "new password 2" },
  });
  assert.equal(r.res.status, 400, "right code refused after attempts run out");
});

test("a new request invalidates the previous code", async () => {
  const env = makeEnv();
  await seedUser(env);
  const c = client(env);
  await c.req("/api/me");
  await c.req("/api/auth/forgot-password", { method: "POST", json: { email: "ada@example.com" } });
  const first = codeFromLastEmail();
  await c.req("/api/auth/forgot-password", { method: "POST", json: { email: "ada@example.com" } });
  const second = codeFromLastEmail();
  if (first !== second) {
    const r = await c.req("/api/auth/reset-password", {
      method: "POST", json: { email: "ada@example.com", code: first, password: "new password 2" },
    });
    assert.equal(r.res.status, 400, "old code dead");
  }
  const r = await c.req("/api/auth/reset-password", {
    method: "POST", json: { email: "ada@example.com", code: second, password: "new password 2" },
  });
  assert.equal(r.res.status, 200, "newest code works");
});

test("request rate limit stays generic and stops sending", async () => {
  const env = makeEnv();
  await seedUser(env);
  const c = client(env);
  await c.req("/api/me");
  for (let i = 0; i < 8; i++) {
    const r = await c.req("/api/auth/forgot-password", {
      method: "POST", json: { email: "ada@example.com" },
    });
    assert.equal(r.res.status, 200);
    assert.equal(r.data.message, RESET_GENERIC_MESSAGE);
  }
  assert.equal(sentEmails.length, 5, "only 5 codes emailed per 15 minutes");
});

test("Google-only account can set a password by reset", async () => {
  const env = makeEnv();
  await seedUser(env, { email: "goog@example.com", googleOnly: true });
  const c = client(env);
  await c.req("/api/me");
  const r0 = await c.req("/api/auth/forgot-password", {
    method: "POST", json: { email: "goog@example.com" },
  });
  assert.equal(r0.data.message, RESET_GENERIC_MESSAGE);
  assert.match(sentEmails[0].textContent, /sign in with Google/);
  const code = codeFromLastEmail();
  const r = await c.req("/api/auth/reset-password", {
    method: "POST", json: { email: "goog@example.com", code, password: "now a password 1" },
  });
  assert.equal(r.res.status, 200);
  const row = env.rawDb.prepare("SELECT * FROM users WHERE email = ?").get("goog@example.com");
  assert.ok(row.password_hash, "password set on Google account");
  assert.equal(await verifyPassword("now a password 1", {
    hash: row.password_hash, salt: row.password_salt, iterations: row.password_iterations,
  }), true);
});

test("Brevo failure keeps the generic answer and the code still stored", async () => {
  const env = makeEnv();
  await seedUser(env);
  globalThis.fetch = async () => new Response("nope", { status: 500 });
  const c = client(env);
  await c.req("/api/me");
  const r = await c.req("/api/auth/forgot-password", {
    method: "POST", json: { email: "ada@example.com" },
  });
  assert.equal(r.res.status, 200);
  assert.equal(r.data.message, RESET_GENERIC_MESSAGE);
  const n = env.rawDb.prepare("SELECT COUNT(*) AS n FROM password_resets").get().n;
  assert.equal(n, 1);
});

test("reset endpoints need CSRF and same origin", async () => {
  const env = makeEnv();
  await seedUser(env);
  let res = await worker.fetch(new Request("https://one-more.example/api/auth/forgot-password", {
    method: "POST", headers: { "content-type": "application/json" },
    body: JSON.stringify({ email: "ada@example.com" }),
  }), env);
  assert.equal(res.status, 403, "no CSRF refused");
  res = await worker.fetch(new Request("https://one-more.example/api/auth/reset-password", {
    method: "POST",
    headers: {
      "content-type": "application/json", origin: "https://evil.example",
      cookie: "om_csrf=abc", "x-csrf-token": "abc",
    },
    body: JSON.stringify({ email: "ada@example.com", code: "123456", password: "new password 2" }),
  }), env);
  assert.equal(res.status, 403, "cross origin refused");
  assert.equal(sentEmails.length, 0);
});

test("reset page is no-store with no referrer, UI copy present", async () => {
  const env = makeEnv();
  const res = await worker.fetch(
    new Request("https://one-more.example/reset?email=ada%40example.com&code=123456"), env);
  assert.equal(res.status, 200);
  assert.match(res.headers.get("cache-control") || "", /no-store/);
  assert.equal(res.headers.get("referrer-policy"), "no-referrer");
  assert.match(HTML, /Forgot your password\?/);
  assert.match(HTML, /We will email you a code\./);
  assert.match(HTML, /Enter the 6-digit code/);
  assert.match(HTML, /Set a new password/);
  assert.match(HTML, /Resend code/);
  assert.match(HTML, /one-time-code/);
  assert.doesNotMatch(HTML, /Forgot your password\? Sign in with Google/);
  assert.match(SERVICE_WORKER, /one-more-v10/);
  assert.match(SERVICE_WORKER, /pathname === "\/reset"/);
});
