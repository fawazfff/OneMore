// Password hashing with PBKDF2-SHA256 through WebCrypto.
// Works the same in Cloudflare Workers and in node for tests.
// 100,000 iterations is the most Workers allows for PBKDF2 deriveBits
// without the paid plan raising the cap, and it is still a real cost
// for anyone guessing passwords offline.

export const PASSWORD_ITERATIONS = 100000;
const SALT_BYTES = 16;
const KEY_BITS = 256;

export function normalizeEmail(email) {
  return String(email || "").trim().toLowerCase();
}

export function isValidEmail(email) {
  const value = normalizeEmail(email);
  return value.length >= 3 && value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

// Returns a plain error message, or null when the password is fine.
export function validatePassword(password) {
  const value = String(password || "");
  if (value.length < 8) return "Use a password with at least 8 characters.";
  if (value.length > 128) return "Use a password with 128 characters or fewer.";
  return null;
}

function bytesToBase64(bytes) {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary);
}

function base64ToBytes(text) {
  const binary = atob(String(text || ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

async function derive(password, saltBytes, iterations) {
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(String(password)),
    "PBKDF2",
    false,
    ["deriveBits"]
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: saltBytes, iterations },
    key,
    KEY_BITS
  );
  return new Uint8Array(bits);
}

// Returns { hash, salt, iterations }, hash and salt base64 encoded.
// Store all three on the user row.
export async function hashPassword(password) {
  const salt = new Uint8Array(SALT_BYTES);
  crypto.getRandomValues(salt);
  const hash = await derive(password, salt, PASSWORD_ITERATIONS);
  return {
    hash: bytesToBase64(hash),
    salt: bytesToBase64(salt),
    iterations: PASSWORD_ITERATIONS,
  };
}

// stored: { hash, salt, iterations } as saved by hashPassword.
// Compares in constant time so the answer does not leak how much matched.
export async function verifyPassword(password, stored) {
  if (!stored || !stored.hash || !stored.salt) return false;
  const iterations = Number(stored.iterations) || PASSWORD_ITERATIONS;
  let expected;
  let salt;
  try {
    expected = base64ToBytes(stored.hash);
    salt = base64ToBytes(stored.salt);
  } catch {
    return false;
  }
  const actual = await derive(password, salt, iterations);
  if (actual.length !== expected.length) return false;
  let diff = 0;
  for (let i = 0; i < actual.length; i++) diff |= actual[i] ^ expected[i];
  return diff === 0;
}
