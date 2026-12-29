// Pure challenge maths. No I/O, so it can be unit tested with plain node.

export const DURATION_DAYS = 365;

const DAY_MS = 86400000;

export function parseDate(str) {
  const [y, m, d] = str.split("-").map(Number);
  return Date.UTC(y, m - 1, d);
}

export function formatDateUTC(ms) {
  return new Date(ms).toISOString().slice(0, 10);
}

export function addDays(dateStr, n) {
  return formatDateUTC(parseDate(dateStr) + n * DAY_MS);
}

// Day 1 is the start date itself.
export function dayNumber(startDate, dateStr) {
  return Math.round((parseDate(dateStr) - parseDate(startDate)) / DAY_MS) + 1;
}

export function endDate(startDate, durationDays = DURATION_DAYS) {
  return addDays(startDate, durationDays - 1);
}

// Reps owed on a given day: startReps on day 1, plus dailyIncrease each day after.
export function repsForDay(day, startReps = 1, dailyIncrease = 1) {
  if (day < 1) return 0;
  return startReps + (day - 1) * dailyIncrease;
}

// Total reps owed across the whole challenge (arithmetic series).
export function totalReps(durationDays = DURATION_DAYS, startReps = 1, dailyIncrease = 1) {
  const first = repsForDay(1, startReps, dailyIncrease);
  const last = repsForDay(durationDays, startReps, dailyIncrease);
  return (durationDays * (first + last)) / 2;
}

// The calendar date (YYYY-MM-DD) right now in a given IANA timezone.
export function dateInTimezone(now, timeZone) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);
  const get = (t) => parts.find((p) => p.type === t).value;
  return `${get("year")}-${get("month")}-${get("day")}`;
}

// Milliseconds until midnight at the end of today in the given timezone.
export function msUntilMidnight(now, timeZone) {
  const today = dateInTimezone(now, timeZone);
  const tomorrow = addDays(today, 1);
  return zonedMidnightUtc(tomorrow, timeZone) - now.getTime();
}

// UTC timestamp of midnight (00:00) on dateStr in timeZone.
export function zonedMidnightUtc(dateStr, timeZone) {
  const [y, m, d] = dateStr.split("-").map(Number);
  let guess = Date.UTC(y, m - 1, d);
  // Two passes settle the offset, including around DST changes.
  for (let i = 0; i < 2; i++) {
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone,
      hourCycle: "h23",
      year: "numeric", month: "2-digit", day: "2-digit",
      hour: "2-digit", minute: "2-digit", second: "2-digit",
    }).formatToParts(new Date(guess));
    const get = (t) => Number(parts.find((p) => p.type === t).value);
    const asUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour"), get("minute"), get("second"));
    guess += Date.UTC(y, m - 1, d) - asUtc;
  }
  return guess;
}

// Team streak: consecutive days where every active member posted.
// Counts back from today if today is already complete, else from yesterday,
// so the streak does not read as broken while today is still in play.
export function teamStreak(completeDates, todayStr, startDate) {
  const set = completeDates instanceof Set ? completeDates : new Set(completeDates);
  let cursor = set.has(todayStr) ? todayStr : addDays(todayStr, -1);
  let streak = 0;
  while (cursor >= startDate && set.has(cursor)) {
    streak++;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

// Longest run of consecutive dates in a list of YYYY-MM-DD strings.
// Duplicates and order do not matter.
export function bestStreak(dates) {
  const sorted = [...new Set(dates)].sort();
  let best = 0;
  let run = 0;
  let previous = null;
  for (const date of sorted) {
    run = previous !== null && addDays(previous, 1) === date ? run + 1 : 1;
    if (run > best) best = run;
    previous = date;
  }
  return best;
}

// One person's current streak: consecutive proof days counting back from
// today, or from yesterday while today is still in play.
export function personalStreak(proofDates, todayStr) {
  const set = proofDates instanceof Set ? proofDates : new Set(proofDates);
  let cursor = set.has(todayStr) ? todayStr : addDays(todayStr, -1);
  let streak = 0;
  while (set.has(cursor)) {
    streak++;
    cursor = addDays(cursor, -1);
  }
  return streak;
}

// The Monday to Sunday week containing dateStr, as seven YYYY-MM-DD strings.
export function weekOf(dateStr) {
  const weekday = new Date(parseDate(dateStr)).getUTCDay(); // 0 is Sunday
  const monday = addDays(dateStr, -((weekday + 6) % 7));
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i));
}

// Work out each member's standing.
// members: [{ userId, joinedDate, proofDates, pendingDates }]
// proofDates are approved proof days, the only ones that count.
// pendingDates are posted but still inside the 24 hour approval window:
// they do not count yet, but they do not put you out either.
// A member is out if they missed a full day with no approved proof and
// nothing still pending approval.
export function evaluateMembers(members, challenge, todayStr) {
  const { startDate, durationDays = DURATION_DAYS, startReps = 1, dailyIncrease = 1 } = challenge;
  const end = endDate(startDate, durationDays);
  const lastFullDay = todayStr > end ? end : addDays(todayStr, -1);

  const evaluated = members.map((member) => {
    const proofs = new Set(member.proofDates);
    const pending = new Set(member.pendingDates || []);
    const from = member.joinedDate > startDate ? member.joinedDate : startDate;
    let outDate = null;
    for (let d = from; d <= lastFullDay; d = addDays(d, 1)) {
      if (!proofs.has(d) && !pending.has(d)) { outDate = d; break; }
    }
    let repsDone = 0;
    for (const d of proofs) {
      const day = dayNumber(startDate, d);
      if (day >= 1 && day <= durationDays) repsDone += repsForDay(day, startReps, dailyIncrease);
    }
    return {
      userId: member.userId,
      out: outDate !== null,
      outDate,
      repsDone,
      daysPosted: proofs.size,
      postedToday: proofs.has(todayStr) || pending.has(todayStr),
      approvedToday: proofs.has(todayStr),
      pendingToday: pending.has(todayStr),
    };
  });

  // Winner: the last one standing. If everyone is out, whoever lasted longest
  // wins, unless two or more went out on the same final day (then nobody wins).
  let winnerId = null;
  if (evaluated.length >= 2) {
    const standing = evaluated.filter((m) => !m.out);
    if (standing.length === 1 && evaluated.some((m) => m.out)) {
      winnerId = standing[0].userId;
    } else if (standing.length === 0) {
      const latest = evaluated.map((m) => m.outDate).sort().at(-1);
      const lasted = evaluated.filter((m) => m.outDate === latest);
      if (lasted.length === 1) winnerId = lasted[0].userId;
    }
  }

  // Dates where every member who was in by then posted. Used for the streak.
  const completeDates = [];
  const streakEnd = todayStr > end ? end : todayStr;
  for (let d = startDate; d <= streakEnd; d = addDays(d, 1)) {
    const active = members.filter((m) => m.joinedDate <= d);
    if (active.length >= 1 && active.every((m) => m.proofDates.includes(d))) {
      completeDates.push(d);
    }
  }

  return { members: evaluated, winnerId, completeDates };
}

// ---------- v3: usernames, friendships, custom challenge labels ----------

export const RESERVED_USERNAMES = new Set([
  "admin", "api", "auth", "home", "friends", "record", "history", "profile",
  "join", "u", "c", "new", "privacy", "onemore", "one_more", "support", "help",
]);

// Usernames: 3 to 24 chars, lowercase letters, numbers and underscores,
// starting with a letter or number. Returns a plain error or null.
export function validateUsername(value) {
  const username = String(value || "").trim().toLowerCase();
  if (!username) return "Pick a username.";
  if (username.length < 3) return "Usernames need at least 3 characters.";
  if (username.length > 24) return "Usernames can be 24 characters at most.";
  if (!/^[a-z0-9][a-z0-9_]*$/.test(username)) {
    return "Use lowercase letters, numbers and underscores only.";
  }
  if (RESERVED_USERNAMES.has(username)) return "That username is taken. Pick another.";
  return null;
}

export function normalizeUsername(value) {
  return String(value || "").trim().toLowerCase();
}

// A sensible first username from a name or email: "Fawaz Ibrahim" becomes
// "fawaz_ibrahim", "fawaz.tech@gmail.com" becomes "fawaz_tech".
export function usernameBase(name, email) {
  const fromName = String(name || "").trim().toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  const fromEmail = String(email || "").split("@")[0].toLowerCase()
    .replace(/[^a-z0-9]+/g, "_").replace(/^_+|_+$/g, "");
  let base = fromName.length >= 3 ? fromName : (fromEmail.length > fromName.length ? fromEmail : fromName);
  if (base.length < 3) base = (base + "_user").slice(0, 24);
  base = base.slice(0, 24).replace(/_+$/g, "");
  if (RESERVED_USERNAMES.has(base)) base = (base + "_1").slice(0, 24);
  return base;
}

// The one stored row for a friendship, smaller id first.
export function friendshipPair(a, b) {
  return a < b ? [a, b] : [b, a];
}

// "30 minutes of coding", "1 push-ups", "10 pages of reading".
// When the unit is the activity itself, say it once.
export function owedLabel(amount, activity, unit) {
  const act = String(activity || "push-ups").trim() || "push-ups";
  const un = String(unit || act).trim() || act;
  if (un.toLowerCase() === act.toLowerCase()) return `${amount} ${un}`;
  return `${amount} ${un} of ${act}`;
}

export function unitLabel(activity, unit) {
  const act = String(activity || "push-ups").trim() || "push-ups";
  const un = String(unit || act).trim() || act;
  return un;
}

// Proof approval: counts when the other person approves, within 24 hours
// of posting. Solo proofs are auto-approved at upload.
export const APPROVAL_WINDOW_MS = 24 * 60 * 60 * 1000;
export function approvalStatus(proof, nowMs) {
  if (!proof) return null;
  if (proof.approved_at || proof.approvedAt) return "approved";
  const posted = Date.parse(proof.updated_at || proof.updatedAt || proof.created_at || proof.createdAt);
  if (Number.isNaN(posted)) return "pending";
  return nowMs - posted <= APPROVAL_WINDOW_MS ? "pending" : "expired";
}
