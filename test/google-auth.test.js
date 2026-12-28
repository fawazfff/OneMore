import { test, before } from "node:test";
import assert from "node:assert/strict";
import { verifyGoogleIdToken } from "../src/google-auth.js";

const CLIENT_ID = "1234567890-test.apps.googleusercontent.com";
const KID = "test-key-1";
const NOW = 1800000000; // fixed clock for the tests

let privateKey;
let jwks;

function base64Url(bytes) {
  let binary = "";
  for (const b of new Uint8Array(bytes)) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

async function makeToken(claims, { kid = KID, key = privateKey } = {}) {
  const header = { alg: "RS256", kid, typ: "JWT" };
  const encode = (obj) => base64Url(new TextEncoder().encode(JSON.stringify(obj)));
  const signingInput = `${encode(header)}.${encode(claims)}`;
  const signature = await crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    key,
    new TextEncoder().encode(signingInput)
  );
  return `${signingInput}.${base64Url(signature)}`;
}

function goodClaims(overrides = {}) {
  return {
    iss: "https://accounts.google.com",
    aud: CLIENT_ID,
    sub: "110169484474386276334",
    email: "fawaz@example.com",
    email_verified: true,
    name: "Fawaz Ibrahim",
    picture: "https://example.com/photo.jpg",
    iat: NOW - 60,
    exp: NOW + 3600,
    ...overrides,
  };
}

const options = () => ({ getJwks: async () => jwks, nowSeconds: NOW });

before(async () => {
  const pair = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"]
  );
  privateKey = pair.privateKey;
  const publicJwk = await crypto.subtle.exportKey("jwk", pair.publicKey);
  jwks = [{ kid: KID, kty: publicJwk.kty, n: publicJwk.n, e: publicJwk.e, alg: "RS256", use: "sig" }];
});

test("a valid Google ID token passes and returns the claims", async () => {
  const token = await makeToken(goodClaims());
  const claims = await verifyGoogleIdToken(token, CLIENT_ID, options());
  assert.equal(claims.sub, "110169484474386276334");
  assert.equal(claims.email, "fawaz@example.com");
});

test("the bare accounts.google.com issuer also passes", async () => {
  const token = await makeToken(goodClaims({ iss: "accounts.google.com" }));
  const claims = await verifyGoogleIdToken(token, CLIENT_ID, options());
  assert.equal(claims.email, "fawaz@example.com");
});

test("a token made for a different app fails", async () => {
  const token = await makeToken(goodClaims({ aud: "someone-else.apps.googleusercontent.com" }));
  await assert.rejects(verifyGoogleIdToken(token, CLIENT_ID, options()), /different app/);
});

test("an expired token fails", async () => {
  const token = await makeToken(goodClaims({ exp: NOW - 10 }));
  await assert.rejects(verifyGoogleIdToken(token, CLIENT_ID, options()), /expired/);
});

test("a token signed with the wrong key fails", async () => {
  const other = await crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"]
  );
  const token = await makeToken(goodClaims(), { key: other.privateKey });
  await assert.rejects(verifyGoogleIdToken(token, CLIENT_ID, options()), /failed/);
});

test("a tampered payload fails the signature check", async () => {
  const token = await makeToken(goodClaims());
  const parts = token.split(".");
  const forged = JSON.parse(atob(parts[1].replace(/-/g, "+").replace(/_/g, "/")));
  forged.email = "attacker@example.com";
  parts[1] = base64Url(new TextEncoder().encode(JSON.stringify(forged)));
  await assert.rejects(verifyGoogleIdToken(parts.join("."), CLIENT_ID, options()), /failed/);
});

test("a token from another issuer fails", async () => {
  const token = await makeToken(goodClaims({ iss: "https://evil.example.com" }));
  await assert.rejects(verifyGoogleIdToken(token, CLIENT_ID, options()), /did not come from Google/);
});

test("a token with no email fails", async () => {
  const claims = goodClaims();
  delete claims.email;
  const token = await makeToken(claims);
  await assert.rejects(verifyGoogleIdToken(token, CLIENT_ID, options()), /email/);
});

test("rubbish input fails", async () => {
  await assert.rejects(verifyGoogleIdToken("not-a-token", CLIENT_ID, options()), /failed/);
  await assert.rejects(verifyGoogleIdToken("", CLIENT_ID, options()), /failed/);
  await assert.rejects(verifyGoogleIdToken(null, CLIENT_ID, options()), /failed/);
});
