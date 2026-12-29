// Security unit checks that do not need a database: headers on every
// response type, origin and CSRF gates, demo login off, upload sniffing,
// and no inline handlers or secrets in the shipped page.
import test from "node:test";
import assert from "node:assert/strict";
import worker, { videoMagicOk } from "../src/index.js";
import { HTML } from "../src/ui.js";

// Minimal D1/KV stand-ins. Every query returns nothing, which is enough
// for signed-out and not-found paths.
function fakeEnv(extra = {}) {
  const stmt = {
    bind() { return stmt; },
    async first() { return null; },
    async all() { return { results: [] }; },
    async run() { return {}; },
  };
  return {
    DB: { prepare: () => stmt, batch: async () => [] },
    VIDEOS: { get: async () => null, put: async () => {}, delete: async () => {} },
    SESSION_SECRET: "test-secret",
    GOOGLE_CLIENT_ID: "test-client-id",
    ...extra,
  };
}
const req = (path, init = {}) => new Request(`https://one-more.example${path}`, init);

test("security headers on html, api, privacy, icons and errors", async () => {
  for (const path of ["/", "/api/me", "/privacy", "/icon.svg", "/manifest.webmanifest", "/sw.js", "/u/nobody_here", "/avatars/nope"]) {
    const res = await worker.fetch(req(path), fakeEnv());
    const csp = res.headers.get("content-security-policy") || "";
    assert.match(csp, /default-src 'self'/, path);
    assert.match(csp, /frame-ancestors 'none'/, path);
    assert.match(csp, /accounts\.google\.com/, path);
    assert.match(csp, /object-src 'none'/, path);
    assert.equal(res.headers.get("x-content-type-options"), "nosniff", path);
    assert.equal(res.headers.get("x-frame-options"), "DENY", path);
    assert.match(res.headers.get("referrer-policy") || "", /strict-origin/, path);
    assert.match(res.headers.get("permissions-policy") || "", /camera=\(self\)/, path);
    assert.match(res.headers.get("strict-transport-security") || "", /max-age=31536000/, path);
  }
});

test("demo login refuses when off", async () => {
  const res = await worker.fetch(req("/auth/demo", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: "om_csrf=abc", "x-csrf-token": "abc" },
    body: JSON.stringify({ who: "fawaz" }),
  }), fakeEnv());
  assert.equal(res.status, 404);
});

test("logout needs CSRF", async () => {
  const res = await worker.fetch(req("/auth/logout", { method: "POST" }), fakeEnv());
  assert.equal(res.status, 403);
});

test("cross-origin writes are refused before anything else", async () => {
  const res = await worker.fetch(req("/auth/login", {
    method: "POST",
    headers: {
      "content-type": "application/json", origin: "https://evil.example",
      cookie: "om_csrf=abc", "x-csrf-token": "abc",
    },
    body: JSON.stringify({ email: "a@example.com", password: "whatever123" }),
  }), fakeEnv());
  assert.equal(res.status, 403);
});

test("oversized JSON body is refused with 413, no internals leaked", async () => {
  const res = await worker.fetch(req("/auth/login", {
    method: "POST",
    headers: { "content-type": "application/json", cookie: "om_csrf=abc", "x-csrf-token": "abc" },
    body: JSON.stringify({ email: "a@example.com", password: "x".repeat(70000) }),
  }), fakeEnv());
  assert.equal(res.status, 413);
  const body = await res.text();
  assert.doesNotMatch(body, /stack|Error:|at .*\.js/);
});

test("video magic bytes must match the declared type", () => {
  const mp4 = new Uint8Array([0, 0, 0, 24, ...new TextEncoder().encode("ftypmp42")]);
  const webm = new Uint8Array([0x1a, 0x45, 0xdf, 0xa3, 0, 0, 0, 0]);
  const script = new TextEncoder().encode("<script>alert(1)</script>");
  assert.equal(videoMagicOk("video/mp4", mp4), true);
  assert.equal(videoMagicOk("video/quicktime", mp4), true);
  assert.equal(videoMagicOk("video/webm", webm), true);
  assert.equal(videoMagicOk("video/mp4", script), false);
  assert.equal(videoMagicOk("video/webm", mp4), false);
  assert.equal(videoMagicOk("video/mp4", webm), false);
});

test("page ships no inline handlers, no em dashes, no loading text", () => {
  assert.doesNotMatch(HTML, /onerror=|onclick=/);
  assert.doesNotMatch(HTML, /—/);
  assert.doesNotMatch(HTML, /seamless/i);
  assert.doesNotMatch(HTML, /Loading challenges/);
});

test("landing copy is the short version and logo goes home signed in", () => {
  assert.match(HTML, /Keep a streak with your friends\./);
  assert.match(HTML, /Pick a challenge\. Post a short clip every day\. Keep the streak\./);
  assert.match(HTML, /class="logo" href="#\/home"/);
  assert.match(HTML, /One More v6/);
});

test("inline page script parses and bug report UI is present", () => {
  const script = HTML.match(/<script>([\s\S]*)<\/script>/)[1];
  assert.doesNotThrow(() => new Function(script));
  assert.match(HTML, /Report a bug/);
  assert.match(HTML, /mailto:fawazsibrahim@gmail\.com/);
  assert.match(HTML, /om_cache_/);
  assert.match(HTML, /cacheClearAll/);
});
