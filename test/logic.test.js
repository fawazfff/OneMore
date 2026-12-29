import { test } from "node:test";
import assert from "node:assert/strict";
import {
  dayNumber, repsForDay, totalReps, endDate, dateInTimezone,
  msUntilMidnight, teamStreak, evaluateMembers,
  bestStreak, personalStreak, weekOf, approvalStatus,
} from "../src/logic.js";

test("reps owed: day 1 is 1, day 60 is 60, day 365 is 365", () => {
  assert.equal(repsForDay(1), 1);
  assert.equal(repsForDay(60), 60);
  assert.equal(repsForDay(365), 365);
});

test("total for the year is 66,795", () => {
  assert.equal(totalReps(365, 1, 1), 66795);
});

test("custom start and increase", () => {
  assert.equal(repsForDay(1, 5, 2), 5);
  assert.equal(repsForDay(10, 5, 2), 23);
  assert.equal(totalReps(10, 5, 2), 140);
});

test("day numbers and end date for a Jan 1 start", () => {
  assert.equal(dayNumber("2027-01-01", "2027-01-01"), 1);
  assert.equal(dayNumber("2027-01-01", "2027-03-01"), 60);
  assert.equal(dayNumber("2027-01-01", "2027-12-31"), 365);
  assert.equal(endDate("2027-01-01"), "2027-12-31");
});

test("date in timezone respects the Lagos day boundary", () => {
  // 23:30 UTC is already 00:30 next day in Lagos (UTC+1).
  assert.equal(dateInTimezone(new Date("2027-01-01T23:30:00Z"), "Africa/Lagos"), "2027-01-02");
  assert.equal(dateInTimezone(new Date("2027-01-01T22:30:00Z"), "Africa/Lagos"), "2027-01-01");
  assert.equal(dateInTimezone(new Date("2027-01-01T04:30:00Z"), "America/New_York"), "2026-12-31");
});

test("ms until midnight in Lagos", () => {
  // 22:00 UTC = 23:00 Lagos, one hour to midnight.
  const ms = msUntilMidnight(new Date("2027-01-01T22:00:00Z"), "Africa/Lagos");
  assert.equal(ms, 3600000);
  // Exactly midnight Lagos = a full day left.
  const full = msUntilMidnight(new Date("2027-01-01T23:00:00Z"), "Africa/Lagos");
  assert.equal(full, 86400000);
});

test("ms until midnight across a DST change in New York", () => {
  // 2027-03-14 is spring forward in the US. At 00:30 EST that day,
  // midnight at the end of the day is 22.5 hours away, not 23.5.
  const ms = msUntilMidnight(new Date("2027-03-14T05:30:00Z"), "America/New_York");
  assert.equal(ms, 22.5 * 3600000);
});

test("streak counts back from today when today is complete", () => {
  const complete = ["2027-01-01", "2027-01-02", "2027-01-03"];
  assert.equal(teamStreak(complete, "2027-01-03", "2027-01-01"), 3);
});

test("streak holds while today is still in play", () => {
  const complete = ["2027-01-01", "2027-01-02"];
  assert.equal(teamStreak(complete, "2027-01-03", "2027-01-01"), 2);
});

test("streak breaks on a gap", () => {
  const complete = ["2027-01-01", "2027-01-03", "2027-01-04"];
  assert.equal(teamStreak(complete, "2027-01-04", "2027-01-01"), 2);
  assert.equal(teamStreak([], "2027-01-04", "2027-01-01"), 0);
});

const challenge = { startDate: "2027-01-01", durationDays: 365, startReps: 1, dailyIncrease: 1 };

test("missing a full day puts a member out and the other wins", () => {
  const { members, winnerId } = evaluateMembers([
    { userId: "a", joinedDate: "2026-12-30", proofDates: ["2027-01-01", "2027-01-02", "2027-01-03"] },
    { userId: "b", joinedDate: "2026-12-30", proofDates: ["2027-01-01", "2027-01-03"] },
  ], challenge, "2027-01-03");
  assert.equal(members[0].out, false);
  assert.equal(members[1].out, true);
  assert.equal(members[1].outDate, "2027-01-02");
  assert.equal(winnerId, "a");
  assert.equal(members[0].repsDone, 1 + 2 + 3);
  assert.equal(members[0].postedToday, true);
});

test("not posting yet today does not put you out", () => {
  const { members, winnerId } = evaluateMembers([
    { userId: "a", joinedDate: "2027-01-01", proofDates: ["2027-01-01"] },
    { userId: "b", joinedDate: "2027-01-01", proofDates: ["2027-01-01", "2027-01-02"] },
  ], challenge, "2027-01-02");
  assert.equal(members[0].out, false);
  assert.equal(winnerId, null);
});

test("days before joining do not count against a late joiner", () => {
  const { members } = evaluateMembers([
    { userId: "a", joinedDate: "2027-01-01", proofDates: ["2027-01-01", "2027-01-02", "2027-01-03"] },
    { userId: "b", joinedDate: "2027-01-03", proofDates: ["2027-01-03"] },
  ], challenge, "2027-01-03");
  assert.equal(members[1].out, false);
});

test("complete dates need every active member", () => {
  const { completeDates } = evaluateMembers([
    { userId: "a", joinedDate: "2027-01-01", proofDates: ["2027-01-01", "2027-01-02"] },
    { userId: "b", joinedDate: "2027-01-01", proofDates: ["2027-01-01"] },
  ], challenge, "2027-01-02");
  assert.deepEqual(completeDates, ["2027-01-01"]);
});

test("best streak finds the longest run, gaps and duplicates aside", () => {
  assert.equal(bestStreak([]), 0);
  assert.equal(bestStreak(["2027-01-05"]), 1);
  assert.equal(bestStreak([
    "2027-01-03", "2027-01-01", "2027-01-02", "2027-01-02",
    "2027-01-10", "2027-01-11", "2027-01-12", "2027-01-13",
    "2027-02-01",
  ]), 4);
  // Runs can cross a month boundary.
  assert.equal(bestStreak(["2027-01-30", "2027-01-31", "2027-02-01"]), 3);
});

test("personal streak counts back from today or yesterday", () => {
  const dates = ["2027-01-01", "2027-01-02", "2027-01-03"];
  assert.equal(personalStreak(dates, "2027-01-03"), 3);
  assert.equal(personalStreak(dates, "2027-01-04"), 3);
  assert.equal(personalStreak(dates, "2027-01-05"), 0);
  assert.equal(personalStreak([], "2027-01-03"), 0);
  assert.equal(personalStreak(["2027-01-01", "2027-01-03"], "2027-01-03"), 1);
});

test("week of a date runs Monday to Sunday", () => {
  // 2027-01-01 is a Friday.
  assert.deepEqual(weekOf("2027-01-01"), [
    "2026-12-28", "2026-12-29", "2026-12-30", "2026-12-31",
    "2027-01-01", "2027-01-02", "2027-01-03",
  ]);
  // A Monday starts its own week, a Sunday ends the week before it.
  assert.equal(weekOf("2026-12-28")[0], "2026-12-28");
  assert.equal(weekOf("2027-01-03")[6], "2027-01-03");
  assert.equal(weekOf("2027-01-03")[0], "2026-12-28");
});

test("approval window: 24 hours, next-day approval counts, expired does not", () => {
  const posted = Date.parse("2026-12-29T23:00:00Z");
  const proof = { created_at: new Date(posted).toISOString(), updated_at: new Date(posted).toISOString(), approved_at: null };
  assert.equal(approvalStatus(proof, posted + 3600e3), "pending");
  assert.equal(approvalStatus(proof, posted + 23 * 3600e3), "pending");
  assert.equal(approvalStatus(proof, posted + 25 * 3600e3), "expired");
  assert.equal(approvalStatus({ ...proof, approved_at: new Date(posted + 20 * 3600e3).toISOString() }, posted + 99 * 3600e3), "approved");
});
