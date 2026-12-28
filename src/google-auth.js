// Google sign-in with ID tokens (Google Identity Services).
// The browser gets an ID token from Google and posts it to /auth/google.
// Here we check the token properly before trusting anything in it:
// signature against Google's public keys, issuer, audience, expiry, email.
// No client secret is needed for this flow. The client ID is public.

const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";
const GOOGLE_ISSUERS = ["accounts.google.com", "https://accounts.google.com"];
const JWKS_TTL_MS = 60 * 60 * 1000; // Google rotates keys rarely. One hour is safe.

let jwksCache = null; // { keys, fetchedAt }

function base64UrlToBytes(text) {
  const base64 = text.replace(/-/g, "+").replace(/_/g, "/");
  const padded = base64 + "=".repeat((4 - (base64.length % 4)) % 4);
  const binary = atob(padded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function parseJwtPart(text) {
  return JSON.parse(new TextDecoder().decode(base64UrlToBytes(text)));
}

async function fetchGoogleJwks() {
  const res = await fetch(GOOGLE_JWKS_URL);
  if (!res.ok) throw new Error("Could not fetch Google signing keys.");
  const data = await res.json();
  if (!data || !Array.isArray(data.keys)) throw new Error("Google signing keys came back in a bad shape.");
  return data.keys;
}

async function getGoogleKeys(getJwks, forceRefresh) {
  if (getJwks) return getJwks();
  const now = Date.now();
  if (!forceRefresh && jwksCache && now - jwksCache.fetchedAt < JWKS_TTL_MS) {
    return jwksCache.keys;
  }
  const keys = await fetchGoogleJwks();
  jwksCache = { keys, fetchedAt: now };
  return keys;
}

// Returns the verified claims, or throws an Error with a plain message.
// Options exist for tests: getJwks supplies keys without network,
// nowSeconds pins the clock.
export async function verifyGoogleIdToken(token, clientId, options = {}) {
  if (!clientId) throw new Error("Google sign-in is not set up on this server yet.");
  if (typeof token !== "string" || !token) throw new Error("Google sign-in failed. Try again.");

  const parts = token.split(".");
  if (parts.length !== 3) throw new Error("Google sign-in failed. Try again.");

  let header;
  let claims;
  try {
    header = parseJwtPart(parts[0]);
    claims = parseJwtPart(parts[1]);
  } catch {
    throw new Error("Google sign-in failed. Try again.");
  }

  if (header.alg !== "RS256" || !header.kid) {
    throw new Error("Google sign-in failed. Try again.");
  }
  if (!GOOGLE_ISSUERS.includes(claims.iss)) {
    throw new Error("That sign-in did not come from Google.");
  }
  const audiences = Array.isArray(claims.aud) ? claims.aud : [claims.aud];
  if (!audiences.includes(clientId)) {
    throw new Error("That sign-in was made for a different app.");
  }
  const nowSeconds = options.nowSeconds ?? Math.floor(Date.now() / 1000);
  if (typeof claims.exp !== "number" || claims.exp <= nowSeconds) {
    throw new Error("That sign-in has expired. Try again.");
  }
  if (!claims.sub) throw new Error("Google sign-in failed. Try again.");
  if (!claims.email) throw new Error("Your Google account did not share an email address.");

  let keys = await getGoogleKeys(options.getJwks, false);
  let jwk = keys.find((k) => k.kid === header.kid);
  if (!jwk && !options.getJwks) {
    // Key rotation: our cached copy may be stale. Fetch once more.
    keys = await getGoogleKeys(null, true);
    jwk = keys.find((k) => k.kid === header.kid);
  }
  if (!jwk) throw new Error("Google sign-in failed. Try again.");

  const key = await crypto.subtle.importKey(
    "jwk",
    { kty: jwk.kty, n: jwk.n, e: jwk.e, alg: "RS256", ext: true },
    { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
    false,
    ["verify"]
  );
  let signature;
  try {
    signature = base64UrlToBytes(parts[2]);
  } catch {
    throw new Error("Google sign-in failed. Try again.");
  }
  const signed = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
  const ok = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature, signed);
  if (!ok) throw new Error("Google sign-in failed. Try again.");

  return claims;
}
