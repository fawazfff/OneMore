import { test } from "node:test";
import assert from "node:assert/strict";
import {
  validateUsername, normalizeUsername, usernameBase, friendshipPair,
  owedLabel, unitLabel, repsForDay, totalReps,
} from "../src/logic.js";

test("username validation accepts plain usernames", () => {
  assert.equal(validateUsername("fawaz"), null);
  assert.equal(validateUsername("fawaz_ibrahim2"), null);
  assert.equal(validateUsername("a1b"), null);
  assert.equal(normalizeUsername("  Fawaz_Ibrahim "), "fawaz_ibrahim");
});

test("username validation refuses bad ones with plain errors", () => {
  assert.match(validateUsername(""), /Pick a username/);
  assert.match(validateUsername("ab"), /at least 3/);
  assert.match(validateUsername("a".repeat(25)), /24 characters at most/);
  assert.match(validateUsername("fawaz-ibrahim"), /lowercase letters, numbers and underscores/);
  assert.match(validateUsername("_fawaz"), /lowercase letters, numbers and underscores/);
  assert.match(validateUsername("fawaz ibrahim"), /lowercase letters, numbers and underscores/);
  assert.match(validateUsername("admin"), /taken/);
  assert.match(validateUsername("friends"), /taken/);
});

test("username base comes from the name, then the email", () => {
  assert.equal(usernameBase("Fawaz Ibrahim", "x@y.com"), "fawaz_ibrahim");
  assert.equal(usernameBase("Al", "fawaz.tech@gmail.com"), "fawaz_tech");
  assert.equal(usernameBase("", "tunde99@example.com"), "tunde99");
  assert.equal(usernameBase("A", ""), "a_user");
  assert.ok(usernameBase("A".repeat(60), "").length <= 24);
  assert.notEqual(usernameBase("Admin", ""), "admin");
});

test("friendship pair is stored once, smaller id first", () => {
  assert.deepEqual(friendshipPair("b-id", "a-id"), ["a-id", "b-id"]);
  assert.deepEqual(friendshipPair("a-id", "b-id"), ["a-id", "b-id"]);
});

test("custom challenge labels say the typed activity and unit", () => {
  assert.equal(owedLabel(30, "coding", "minutes"), "30 minutes of coding");
  assert.equal(owedLabel(10, "reading", "pages"), "10 pages of reading");
  assert.equal(owedLabel(2, "running", "km"), "2 km of running");
  assert.equal(owedLabel(13, "push-ups", "push-ups"), "13 push-ups");
  assert.equal(owedLabel(5, "squats", null), "5 squats");
  assert.equal(unitLabel("coding", "minutes"), "minutes");
  assert.equal(unitLabel("push-ups", "push-ups"), "push-ups");
});

test("custom challenge totals: coding 30 minutes, plus 5 a day, 30 days", () => {
  assert.equal(repsForDay(1, 30, 5), 30);
  assert.equal(repsForDay(30, 30, 5), 175);
  assert.equal(totalReps(30, 30, 5), 3075);
});

test("same amount every day when the increase is 0", () => {
  assert.equal(repsForDay(1, 30, 0), 30);
  assert.equal(repsForDay(30, 30, 0), 30);
  assert.equal(totalReps(30, 30, 0), 900);
});
