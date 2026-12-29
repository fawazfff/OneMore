import { test } from "node:test";
import assert from "node:assert/strict";
import {
  validateSubscription, isKnownPushHost, encryptPushPayload, sendPush,
  vapidAuthorization, pushMessage, selectStreakReminders,
  selectApprovalReminders, hourInTimezone, isQuietHour,
  base64UrlEncode, base64UrlDecode,
} from "../src/push.js";
import { HTML, SERVICE_WORKER } from "../src/ui.js";

async function makeSubscription(endpoint = "https://fcm.googleapis.com/fcm/send/test-endpoint") {
  const keys = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]
  );
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return {
    subscription: {
      endpoint,
      keys: { p256dh: base64UrlEncode(publicRaw), auth: base64UrlEncode(auth) },
    },
    privateKey: keys.privateKey,
    publicRaw,
    auth,
  };
}

async function makeVapidEnv() {
  const keys = await crypto.subtle.generateKey(
    { name: "ECDSA", namedCurve: "P-256" }, true, ["sign", "verify"]
  );
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  const jwk = await crypto.subtle.exportKey("jwk", keys.privateKey);
  return {
    env: {
      VAPID_PUBLIC_KEY: base64UrlEncode(publicRaw),
      VAPID_PRIVATE_KEY: jwk.d,
      VAPID_SUBJECT: "mailto:test@example.com",
    },
    publicKey: keys.publicKey,
  };
}

function concat(...parts) {
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}
async function hmac(key, data) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}
async function expand(prk, info, length) {
  const out = [];
  let prev = new Uint8Array(0);
  let made = 0;
  for (let counter = 1; made < length; counter++) {
    prev = await hmac(prk, concat(prev, info, new Uint8Array([counter])));
    out.push(prev); made += prev.length;
  }
  return concat(...out).slice(0, length);
}

// Decrypt exactly as a browser would, to prove the wire format.
async function decryptPush(body, uaPrivateKey, uaPublicRaw, auth) {
  const salt = body.slice(0, 16);
  const recordSize = new DataView(body.buffer, body.byteOffset).getUint32(16);
  assert.equal(recordSize, 4096);
  const idLength = body[20];
  const asPublic = body.slice(21, 21 + idLength);
  const ciphertext = body.slice(21 + idLength);
  const asKey = await crypto.subtle.importKey(
    "raw", asPublic, { name: "ECDH", namedCurve: "P-256" }, false, []
  );
  const secret = new Uint8Array(await crypto.subtle.deriveBits(
    { name: "ECDH", public: asKey }, uaPrivateKey, 256
  ));
  const enc = new TextEncoder();
  const prkKey = await hmac(auth, secret);
  const ikm = await expand(prkKey,
    concat(enc.encode("WebPush: info"), new Uint8Array([0]), uaPublicRaw, asPublic), 32);
  const prk = await hmac(salt, ikm);
  const cek = await expand(prk,
    concat(enc.encode("Content-Encoding: aes128gcm"), new Uint8Array([0])), 16);
  const nonce = await expand(prk,
    concat(enc.encode("Content-Encoding: nonce"), new Uint8Array([0])), 12);
  const aes = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["decrypt"]);
  const plain = new Uint8Array(await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: nonce, tagLength: 128 }, aes, ciphertext
  ));
  assert.equal(plain.at(-1), 2, "final record delimiter");
  return new TextDecoder().decode(plain.slice(0, -1));
}

test("subscription validation accepts known push services only", async () => {
  const { subscription } = await makeSubscription();
  assert.equal(validateSubscription(subscription).error, undefined);
  for (const endpoint of [
    "https://updates.push.services.mozilla.com/wpush/v2/abc",
    "https://web.push.apple.com/abc",
    "https://wns2-ln2p.notify.windows.com/w/?token=abc",
  ]) {
    assert.equal(validateSubscription({ ...subscription, endpoint }).error, undefined, endpoint);
  }
  for (const endpoint of [
    "https://evil.example.com/push",
    "http://fcm.googleapis.com/fcm/send/x",
    "https://127.0.0.1/push",
    "https://fcm.googleapis.com@evil.example.com/push",
    "not a url",
  ]) {
    assert.ok(validateSubscription({ ...subscription, endpoint }).error, endpoint);
  }
  assert.equal(isKnownPushHost("fcm.googleapis.com"), true);
  assert.equal(isKnownPushHost("fcm.googleapis.com.evil.com"), false);
  const badKeys = { ...subscription, keys: { p256dh: base64UrlEncode(new Uint8Array(10)), auth: subscription.keys.auth } };
  assert.ok(validateSubscription(badKeys).error);
  const shortAuth = { ...subscription, keys: { p256dh: subscription.keys.p256dh, auth: base64UrlEncode(new Uint8Array(8)) } };
  assert.ok(validateSubscription(shortAuth).error);
});

test("payload encryption round trips as RFC 8291 aes128gcm", async () => {
  const made = await makeSubscription();
  const payload = JSON.stringify({ title: "Ada posted proof", body: "Approve it." });
  const body = await encryptPushPayload(made.subscription, payload);
  assert.equal(await decryptPush(body, made.privateKey, made.publicRaw, made.auth), payload);
});

test("VAPID authorization is a verifiable ES256 JWT for the push origin", async () => {
  const { env, publicKey } = await makeVapidEnv();
  const header = await vapidAuthorization(env, "https://fcm.googleapis.com/fcm/send/x", 1700000000000);
  const match = header.match(/^vapid t=([^,]+), k=(.+)$/);
  assert.ok(match);
  assert.equal(match[2], env.VAPID_PUBLIC_KEY);
  const [head, claims, signature] = match[1].split(".");
  assert.deepEqual(JSON.parse(new TextDecoder().decode(base64UrlDecode(head))),
    { typ: "JWT", alg: "ES256" });
  const parsed = JSON.parse(new TextDecoder().decode(base64UrlDecode(claims)));
  assert.equal(parsed.aud, "https://fcm.googleapis.com");
  assert.equal(parsed.sub, "mailto:test@example.com");
  assert.ok(parsed.exp > 1700000000);
  const ok = await crypto.subtle.verify(
    { name: "ECDSA", hash: "SHA-256" }, publicKey,
    base64UrlDecode(signature), new TextEncoder().encode(`${head}.${claims}`)
  );
  assert.equal(ok, true);
});

test("sendPush posts encrypted body with VAPID headers to the stub", async () => {
  const made = await makeSubscription();
  const { env } = await makeVapidEnv();
  env.PUSH_STUB_URL = "http://127.0.0.1:8798";
  let seen = null;
  const result = await sendPush(env, made.subscription,
    pushMessage("proof_posted", { fromName: "Ada Lovelace", challengeId: "c1", proofId: "p1" }),
    async (url, options) => { seen = { url, options }; return { ok: true, status: 201 }; });
  assert.equal(result.ok, true);
  assert.equal(seen.url, "http://127.0.0.1:8798/push");
  assert.equal(seen.options.headers["content-encoding"], "aes128gcm");
  assert.match(seen.options.headers.authorization, /^vapid t=/);
  const plain = JSON.parse(await decryptPush(
    new Uint8Array(seen.options.body), made.privateKey, made.publicRaw, made.auth));
  assert.equal(plain.title, "Ada posted proof");
  assert.equal(plain.url, "/#/challenge/c1");
});

test("sendPush reports gone endpoints and skips without keys", async () => {
  const made = await makeSubscription();
  const { env } = await makeVapidEnv();
  const gone = await sendPush(env, made.subscription, pushMessage("test"),
    async () => ({ ok: false, status: 410 }));
  assert.equal(gone.gone, true);
  const skipped = await sendPush({}, made.subscription, pushMessage("test"),
    async () => { throw new Error("must not be called"); });
  assert.equal(skipped.skipped, true);
});

test("notification wording is plain, minimal and has no em dash", () => {
  const cases = [
    ["proof_posted", { fromName: "Ada", challengeId: "c", proofId: "p" }, "/#/challenge/c"],
    ["approval_waiting", { fromName: "Ada", challengeId: "c", proofId: "p" }, "/#/challenge/c"],
    ["approved", { fromName: "Ada", challengeId: "c", proofId: "p" }, "/#/challenge/c"],
    ["nudge", { fromName: "Ada", challengeId: "c" }, "/#/record"],
    ["invite", { fromName: "Ada", challengeId: "c", challengeName: "Push-ups" }, "/#/friends"],
    ["chat", { fromName: "Ada", fromUserId: "u1" }, "/#/chat/u1"],
    ["streak_risk", { challengeId: "c" }, "/#/record"],
  ];
  for (const [type, data, url] of cases) {
    const message = pushMessage(type, data);
    assert.equal(message.url, url, type);
    assert.ok(message.title.length > 3 && message.body.length > 3, type);
    assert.doesNotMatch(`${message.title} ${message.body}`, /—|seamless/i, type);
  }
  // Chat payload never carries the message text.
  assert.doesNotMatch(pushMessage("chat", { fromName: "Ada" }).body, /secret/i);
  assert.match(pushMessage("streak_risk", {}).body, /Ten seconds is enough/);
});

const candidate = (over = {}) => ({
  userId: "u1", challengeId: "c1", timezone: "Africa/Lagos",
  startDate: "2026-12-01", durationDays: 365,
  postedToday: false, out: false, pushEnabled: true, hasSubscription: true,
  ...over,
});

test("streak reminder fires once in the evening, never in quiet hours", () => {
  // Lagos is UTC+1: 18:30 UTC is 19:30 in Lagos.
  const evening = new Date("2026-12-29T18:30:00Z");
  assert.equal(hourInTimezone(evening, "Africa/Lagos"), 19);
  const picked = selectStreakReminders([candidate()], evening);
  assert.equal(picked.length, 1);
  assert.equal(picked[0].dedupeKey, "streak-risk:c1:u1:2026-12-29");
  // Dedupe: already sent today means never again today.
  assert.equal(selectStreakReminders([candidate()], evening,
    new Set(["streak-risk:c1:u1:2026-12-29"])).length, 0);
  // Afternoon is too early, late night is quiet.
  assert.equal(selectStreakReminders([candidate()],
    new Date("2026-12-29T14:00:00Z")).length, 0);
  assert.equal(selectStreakReminders([candidate()],
    new Date("2026-12-29T21:30:00Z")).length, 0);
  assert.equal(isQuietHour(22), true);
  assert.equal(isQuietHour(7), true);
  assert.equal(isQuietHour(19), false);
});

test("streak reminder skips posted, out, opted out and unsubscribed", () => {
  const evening = new Date("2026-12-29T18:30:00Z");
  for (const over of [
    { postedToday: true }, { out: true },
    { pushEnabled: false }, { hasSubscription: false },
    { startDate: "2027-01-01" },
    { startDate: "2025-01-01", durationDays: 30 },
  ]) {
    assert.equal(selectStreakReminders([candidate(over)], evening).length, 0,
      JSON.stringify(over));
  }
});

test("approval reminder waits 4 hours, stops at 24, dedupes per approver", () => {
  const now = new Date("2026-12-29T18:30:00Z"); // 19:30 Lagos
  const proof = (over = {}) => ({
    proofId: "p1", challengeId: "c1", timezone: "Africa/Lagos",
    createdAt: "2026-12-29T13:00:00Z", approvedAt: null,
    posterId: "u1", posterName: "Ada", approverIds: ["u2"],
    ...over,
  });
  assert.equal(selectApprovalReminders([proof()], now).length, 1);
  assert.equal(selectApprovalReminders([proof()],
    now, new Set(["approval-waiting:p1:u2"])).length, 0);
  // Too fresh, already approved, window passed, poster cannot approve self.
  assert.equal(selectApprovalReminders(
    [proof({ createdAt: "2026-12-29T17:00:00Z" })], now).length, 0);
  assert.equal(selectApprovalReminders(
    [proof({ approvedAt: "2026-12-29T14:00:00Z" })], now).length, 0);
  assert.equal(selectApprovalReminders(
    [proof({ createdAt: "2026-12-28T17:00:00Z" })], now).length, 0);
  assert.equal(selectApprovalReminders(
    [proof({ approverIds: ["u1"] })], now).length, 0);
  // Quiet hours in the challenge timezone: 23:30 Lagos.
  assert.equal(selectApprovalReminders([proof()],
    new Date("2026-12-29T22:30:00Z")).length, 0);
});

test("prompt, profile toggle and copy are in the page", () => {
  assert.match(HTML, /Turn on notifications/);
  assert.match(HTML, /So your friend can reach you/);
  assert.match(HTML, /maybePushPrompt\(true\)/);
  assert.match(HTML, /role="switch"/);
  assert.match(HTML, /Blocked in your browser or phone settings/);
  assert.match(HTML, /notifications only work after you add One More to your home screen/i);
  assert.match(HTML, /Send a test notification/);
  assert.match(HTML, /Short clip\. Ten seconds is enough\./);
  assert.match(HTML, /Send this to one friend/);
  assert.doesNotMatch(HTML, /download (the|our|my) app/i);
  assert.doesNotMatch(HTML, /—/);
});

test("service worker shows pushes and opens the right screen on tap", () => {
  assert.match(SERVICE_WORKER, /addEventListener\("push"/);
  assert.match(SERVICE_WORKER, /showNotification/);
  assert.match(SERVICE_WORKER, /addEventListener\("notificationclick"/);
  assert.match(SERVICE_WORKER, /openWindow\(target\)/);
});
