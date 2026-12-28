// End to end check against a locally running worker (wrangler dev, demo login on).
// Usage: node test/e2e.mjs [baseUrl]
const base = process.argv[2] || "http://127.0.0.1:8787";
let passed = 0;
function check(name, cond, extra = "") {
  if (!cond) throw new Error(`FAIL: ${name} ${extra}`);
  passed++;
  console.log(`ok ${passed} - ${name}`);
}

function client() {
  const jar = new Map();
  async function req(path, options = {}) {
    const headers = { ...(options.headers || {}) };
    if (jar.size) headers.cookie = [...jar.entries()].map(([k, v]) => `${k}=${v}`).join("; ");
    if (options.method && options.method !== "GET" && jar.has("om_csrf")) {
      headers["x-csrf-token"] = decodeURIComponent(jar.get("om_csrf"));
    }
    if (options.json) {
      headers["content-type"] = "application/json";
      options.body = JSON.stringify(options.json);
      delete options.json;
    }
    const res = await fetch(base + path, { ...options, headers, redirect: "manual" });
    for (const c of res.headers.getSetCookie ? res.headers.getSetCookie() : []) {
      const [pair] = c.split(";");
      const i = pair.indexOf("=");
      jar.set(pair.slice(0, i).trim(), pair.slice(i + 1).trim());
    }
    return res;
  }
  async function json(path, options) {
    const res = await req(path, options);
    const data = await res.json().catch(() => ({}));
    return { res, data };
  }
  return { req, json };
}

const todayLagos = new Intl.DateTimeFormat("en-CA", {
  timeZone: "Africa/Lagos", year: "numeric", month: "2-digit", day: "2-digit",
}).format(new Date());

const fawaz = client();
const friend = client();
const stranger = client();

// A tiny fake mp4. The server checks type and size, not the codec.
function fakeVideo(label) {
  const bytes = new Uint8Array(2048);
  bytes.set([0, 0, 0, 24], 0);
  bytes.set(new TextEncoder().encode("ftypmp42"), 4);
  bytes.set(new TextEncoder().encode(label), 100);
  return new Blob([bytes], { type: "video/mp4" });
}
async function upload(c, challengeId, label, note) {
  const form = new FormData();
  form.append("video", fakeVideo(label), "proof.mp4");
  form.append("note", note || "");
  return c.json(`/api/challenges/${challengeId}/proof`, { method: "POST", body: form });
}

// Signed out state and CSRF cookie.
let r = await fawaz.json("/api/me");
check("signed out at first", r.data.user === null);
check("demo login reported on", r.data.demoAllowed === true);

// Demo login both users.
r = await fawaz.json("/auth/demo", { method: "POST", json: { who: "fawaz" } });
check("demo login as Fawaz", r.res.ok);
await friend.json("/api/me");
r = await friend.json("/auth/demo", { method: "POST", json: { who: "friend" } });
check("demo login as Friend", r.res.ok);
r = await fawaz.json("/api/me");
check("Fawaz session sticks", r.data.user && r.data.user.name === "Fawaz");

// Create a challenge starting today so posting works now.
r = await fawaz.json("/api/challenges", {
  method: "POST",
  json: {
    name: "One More 2027", exercise: "push-ups", startDate: todayLagos,
    startReps: 1, dailyIncrease: 1,
    stake: "Loser buys dinner, winner picks the place", timezone: "Africa/Lagos",
  },
});
check("create challenge", r.res.status === 201, JSON.stringify(r.data));
const challengeId = r.data.id;
const inviteCode = r.data.inviteCode;
check("invite code generated", /^[A-Z0-9]{6}$/.test(inviteCode));

// Friend previews and joins through the invite.
r = await friend.json(`/api/invite/${inviteCode}`);
check("invite preview", r.data.name === "One More 2027" && r.data.memberCount === 1);
r = await friend.json("/api/challenges/join", { method: "POST", json: { code: inviteCode } });
check("friend joins via invite", r.res.ok && r.data.id === challengeId);

// Today screen data.
r = await fawaz.json(`/api/challenges/${challengeId}`);
check("day 1 owes 1 push-up", r.data.dayNumber === 1 && r.data.repsToday === 1);
check("year total is 66,795", r.data.totalReps === 66795);
check("two members, nobody posted", r.data.members.length === 2 && r.data.members.every((m) => !m.postedToday));
check("streak is 0 before any post", r.data.streak === 0);

// Nudge before posting.
const friendId = r.data.members.find((m) => !m.isMe).userId;
r = await fawaz.json(`/api/challenges/${challengeId}/nudge`, { method: "POST", json: { toUserId: friendId } });
check("nudge sent", r.res.ok);
r = await friend.json(`/api/challenges/${challengeId}`);
check("friend sees the nudge", r.data.nudgesForMe.length === 1 && r.data.nudgesForMe[0].fromName === "Fawaz");

// Upload proof, status flips.
r = await upload(fawaz, challengeId, "fawaz-take-1", "day one done");
check("Fawaz uploads video", r.res.status === 201, JSON.stringify(r.data));
const proofId = r.data.id;
r = await fawaz.json(`/api/challenges/${challengeId}`);
const meRow = r.data.members.find((m) => m.isMe);
check("status flips to done", meRow.postedToday === true && meRow.todayProof.id === proofId);
check("streak still 0 until friend posts", r.data.streak === 0);

// Member can fetch the video, with range support.
let vres = await friend.req(`/api/proofs/${proofId}/video`);
check("friend can watch the video", vres.ok && vres.headers.get("content-type") === "video/mp4");
vres = await friend.req(`/api/proofs/${proofId}/video`, { headers: { range: "bytes=0-99" } });
check("range request returns 206", vres.status === 206 && (await vres.arrayBuffer()).byteLength === 100);

// Non-member and signed-out cannot fetch it.
await stranger.json("/api/me");
vres = await stranger.req(`/api/proofs/${proofId}/video`);
check("signed-out cannot fetch video", vres.status === 401);
// A challenge Fawaz is not in: its videos and pages are closed to him.
r = await friend.json("/api/challenges", {
  method: "POST",
  json: { name: "Private one", exercise: "squats", startDate: todayLagos, startReps: 5, dailyIncrease: 1, timezone: "Africa/Lagos" },
});
const privateId = r.data.id;
r = await upload(friend, privateId, "private-take", "");
const privateProofId = r.data.id;
vres = await fawaz.req(`/api/proofs/${privateProofId}/video`);
check("non-member cannot fetch video", vres.status === 404);
r = await fawaz.json(`/api/challenges/${privateId}`);
check("non-member cannot open challenge", r.res.status === 404);
r = await friend.json(`/api/challenges/00000000-0000-0000-0000-000000000000`);
check("unknown challenge is 404", r.res.status === 404);

// Replace today's video.
r = await upload(fawaz, challengeId, "fawaz-take-2", "better angle");
check("replace today's video", r.res.ok && r.data.replaced === true && r.data.id === proofId);

// Friend posts, streak becomes 1.
r = await upload(friend, challengeId, "friend-take-1", "");
check("friend uploads video", r.res.status === 201);
r = await fawaz.json(`/api/challenges/${challengeId}`);
check("streak is 1 when everyone posted", r.data.streak === 1);
check("both done today", r.data.members.every((m) => m.postedToday));
check("reps done counted", r.data.members.every((m) => m.repsDone === 1));

// History shows today with both proofs.
r = await fawaz.json(`/api/challenges/${challengeId}/history`);
check("history has today", r.data.days.length === 1 && r.data.days[0].date === todayLagos);
check("history shows both proofs", r.data.days[0].members.every((m) => m.proof));

// Bad uploads are refused.
const badForm = new FormData();
badForm.append("video", new Blob(["hello"], { type: "text/plain" }), "x.txt");
r = await fawaz.json(`/api/challenges/${challengeId}/proof`, { method: "POST", body: badForm });
check("non-video upload refused", r.res.status === 400);

// CSRF: a write without the token is refused.
const noCsrf = await fetch(base + `/api/challenges/${challengeId}/nudge`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ toUserId: friendId }),
});
check("write without session or CSRF refused", noCsrf.status === 401 || noCsrf.status === 403);

// ---- v2: email and password accounts, kudos, feed, friends, profile ----
// Unique emails each run so the script can run again against the same
// local database without tripping the duplicate check or rate limit.
const suffix = `${Date.now().toString(36)}${Math.floor(Math.random() * 1e6).toString(36)}`;
const alice = client();
const bob = client();
const carol = client();
const aliceEmail = `alice-${suffix}@example.com`;
const bobEmail = `bob-${suffix}@example.com`;

// Validation first, with throwaway emails.
await alice.json("/api/me");
r = await alice.json("/auth/register", {
  method: "POST", json: { name: "Alice", email: `short-${suffix}@example.com`, password: "short" },
});
check("short password refused", r.res.status === 400 && /at least 8/.test(r.data.error));
r = await alice.json("/auth/register", {
  method: "POST", json: { name: "Alice", email: "not-an-email", password: "long enough password" },
});
check("bad email refused", r.res.status === 400);
r = await alice.json("/auth/register", {
  method: "POST", json: { name: "  ", email: `noname-${suffix}@example.com`, password: "long enough password" },
});
check("empty name refused", r.res.status === 400);

// Register, with a mixed-case email that must be stored lowercased.
r = await alice.json("/auth/register", {
  method: "POST", json: { name: "Alice", email: aliceEmail.toUpperCase(), password: "alice password 1" },
});
check("register creates account and signs in", r.res.status === 201 && r.data.user.email === aliceEmail, JSON.stringify(r.data));
r = await alice.json("/api/me");
check("registered session sticks", r.data.user && r.data.user.name === "Alice");

// Duplicate email is a plain 409.
await carol.json("/api/me");
r = await carol.json("/auth/register", {
  method: "POST", json: { name: "Alice Two", email: aliceEmail, password: "another password 1" },
});
check("duplicate email is 409", r.res.status === 409
  && r.data.error === "An account with that email already exists. Sign in instead.", JSON.stringify(r.data));

// Sign out, wrong password, unknown email, then sign back in.
r = await alice.json("/auth/logout", { method: "POST" });
check("sign out", r.res.ok);
r = await alice.json("/api/me");
check("signed out after logout", r.data.user === null);
r = await alice.json("/auth/login", { method: "POST", json: { email: aliceEmail, password: "wrong password" } });
check("wrong password is generic 401", r.res.status === 401 && r.data.error === "Email or password is wrong.");
r = await alice.json("/auth/login", { method: "POST", json: { email: `ghost-${suffix}@example.com`, password: "whatever password" } });
check("unknown email is the same generic 401", r.res.status === 401 && r.data.error === "Email or password is wrong.");
r = await alice.json("/auth/login", { method: "POST", json: { email: aliceEmail.toUpperCase(), password: "alice password 1" } });
check("sign in with email and password", r.res.ok && r.data.user.email === aliceEmail);

// Alice creates a challenge, Bob registers and joins by invite.
r = await alice.json("/api/challenges", {
  method: "POST",
  json: {
    name: "Alice and Bob", exercise: "push-ups", startDate: todayLagos,
    startReps: 1, dailyIncrease: 1, timezone: "Africa/Lagos",
  },
});
check("alice creates challenge", r.res.status === 201, JSON.stringify(r.data));
const abId = r.data.id;
const abInvite = r.data.inviteCode;
await bob.json("/api/me");
r = await bob.json("/auth/register", {
  method: "POST", json: { name: "Bob", email: bobEmail, password: "bob password 1" },
});
check("bob registers", r.res.status === 201);
r = await bob.json("/api/challenges/join", { method: "POST", json: { code: abInvite } });
check("bob joins by invite", r.res.ok && r.data.id === abId);

// Both post today.
r = await upload(alice, abId, "alice-take-1", "alice day one");
check("alice uploads", r.res.status === 201, JSON.stringify(r.data));
const aliceProofId = r.data.id;
r = await upload(bob, abId, "bob-take-1", "");
check("bob uploads", r.res.status === 201);
const bobProofId = r.data.id;

// Kudos: toggle on, off, on again. Own proof and outsiders refused.
r = await bob.json(`/api/proofs/${aliceProofId}/kudos`, { method: "POST" });
check("kudos on", r.res.ok && r.data.kudosCount === 1 && r.data.kudosByMe === true, JSON.stringify(r.data));
r = await bob.json(`/api/proofs/${aliceProofId}/kudos`, { method: "POST" });
check("kudos toggles off", r.res.ok && r.data.kudosCount === 0 && r.data.kudosByMe === false);
r = await bob.json(`/api/proofs/${aliceProofId}/kudos`, { method: "POST" });
check("kudos back on", r.res.ok && r.data.kudosCount === 1 && r.data.kudosByMe === true);
r = await alice.json(`/api/proofs/${aliceProofId}/kudos`, { method: "POST" });
check("own kudos refused", r.res.status === 400, JSON.stringify(r.data));
r = await carol.json("/auth/register", {
  method: "POST", json: { name: "Carol", email: `carol-${suffix}@example.com`, password: "carol password 1" },
});
check("carol registers", r.res.status === 201);
r = await carol.json(`/api/proofs/${aliceProofId}/kudos`, { method: "POST" });
check("non-member kudos is 404", r.res.status === 404);

// Feed carries both proofs with kudos state.
r = await bob.json("/api/feed");
const feedAlice = r.data.proofs.find((p) => p.id === aliceProofId);
check("feed contains alice proof", Boolean(feedAlice)
  && feedAlice.challengeName === "Alice and Bob" && feedAlice.isMe === false
  && feedAlice.kudosCount === 1 && feedAlice.kudosByMe === true
  && feedAlice.dayDate === todayLagos && feedAlice.reps === 1, JSON.stringify(feedAlice));
const feedBob = r.data.proofs.find((p) => p.id === bobProofId);
check("feed marks my own proof", Boolean(feedBob) && feedBob.isMe === true && feedBob.kudosByMe === false);

// Challenge state extensions.
r = await alice.json(`/api/challenges/${abId}`);
check("week has seven days with one today", r.data.week.length === 7
  && r.data.week.filter((d) => d.isToday).length === 1
  && r.data.week.find((d) => d.isToday).complete === true, JSON.stringify(r.data.week));
check("best streak and complete count", r.data.bestStreak === 1 && r.data.completeDatesCount === 1);
const aliceRow = r.data.members.find((m) => m.isMe);
check("member streak and proof time", aliceRow.streak === 1 && Boolean(aliceRow.todayProof.createdAt));

// History extensions.
r = await alice.json(`/api/challenges/${abId}/history`);
const histAlice = r.data.days[0].members.find((m) => m.isMe);
check("history has picture and kudos", "picture" in histAlice
  && histAlice.proof.kudosCount === 1 && histAlice.proof.kudosByMe === false
  && Boolean(histAlice.proof.createdAt), JSON.stringify(histAlice));
check("history totals", r.data.bestStreak === 1 && r.data.totalReps === 2 && r.data.myTotalReps === 1);

// Friends aggregate.
r = await alice.json("/api/friends");
const friendBob = r.data.friends.find((f) => f.name === "Bob");
check("friends lists bob with stats", Boolean(friendBob)
  && friendBob.postedToday === true && friendBob.daysPosted === 1
  && friendBob.totalReps === 1 && friendBob.streak === 1
  && friendBob.challenges.length === 1 && friendBob.challenges[0].id === abId,
  JSON.stringify(r.data.friends));
check("friends carries invite info", r.data.challenges.length === 1
  && r.data.challenges[0].inviteCode === abInvite
  && r.data.challenges[0].inviteUrl.endsWith(`/join/${abInvite}`)
  && r.data.challenges[0].memberCount === 2, JSON.stringify(r.data.challenges));

// Profile stats and editing the display name.
r = await alice.json("/api/profile");
check("profile stats", r.data.user.name === "Alice" && r.data.totalReps === 1
  && r.data.daysPosted === 1 && r.data.currentStreak === 1
  && r.data.bestStreak === 1 && r.data.challengeCount === 1, JSON.stringify(r.data));
r = await alice.json("/api/profile", { method: "POST", json: { name: "Alice A" } });
check("edit display name", r.res.ok && r.data.user.name === "Alice A");
r = await alice.json("/api/profile");
check("edited name sticks", r.data.user.name === "Alice A");
r = await alice.json("/api/profile", { method: "POST", json: { name: "   " } });
check("empty display name refused", r.res.status === 400);

console.log(`\nAll ${passed} e2e checks passed. Challenge: ${base}/c/${challengeId} invite ${inviteCode}`);
