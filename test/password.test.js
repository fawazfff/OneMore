import { test } from "node:test";
import assert from "node:assert/strict";
import {
  hashPassword, verifyPassword, normalizeEmail, isValidEmail, validatePassword,
  PASSWORD_ITERATIONS,
} from "../src/password.js";

test("hash then verify accepts the right password", async () => {
  const stored = await hashPassword("correct horse battery");
  assert.equal(stored.iterations, PASSWORD_ITERATIONS);
  assert.ok(stored.hash.length > 0);
  assert.ok(stored.salt.length > 0);
  assert.equal(await verifyPassword("correct horse battery", stored), true);
});

test("verify rejects a wrong password", async () => {
  const stored = await hashPassword("correct horse battery");
  assert.equal(await verifyPassword("correct horse batterx", stored), false);
  assert.equal(await verifyPassword("", stored), false);
});

test("the same password hashes differently each time", async () => {
  const a = await hashPassword("same password here");
  const b = await hashPassword("same password here");
  assert.notEqual(a.salt, b.salt);
  assert.notEqual(a.hash, b.hash);
  assert.equal(await verifyPassword("same password here", a), true);
  assert.equal(await verifyPassword("same password here", b), true);
});

test("verify copes with a missing or broken stored hash", async () => {
  assert.equal(await verifyPassword("whatever123", null), false);
  assert.equal(await verifyPassword("whatever123", {}), false);
  assert.equal(await verifyPassword("whatever123", { hash: "!!!", salt: "!!!", iterations: 100000 }), false);
});

test("email normalising and validation", () => {
  assert.equal(normalizeEmail("  Fawaz@Example.COM "), "fawaz@example.com");
  assert.equal(isValidEmail("fawaz@example.com"), true);
  assert.equal(isValidEmail("not-an-email"), false);
  assert.equal(isValidEmail("a@b"), false);
  assert.equal(isValidEmail(""), false);
});

test("password validation messages", () => {
  assert.equal(validatePassword("1234567"), "Use a password with at least 8 characters.");
  assert.equal(validatePassword("12345678"), null);
  assert.equal(validatePassword("x".repeat(129)), "Use a password with 128 characters or fewer.");
});
