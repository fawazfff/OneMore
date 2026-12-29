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

// Brevo stub: local .dev.vars points BREVO_API_BASE_URL here with a
// test key, so reset codes are captured and no real email is sent.
import { createServer } from "node:http";
const sentEmails = [];
const brevoStub = createServer((req, res) => {
  let body = "";
  req.on("data", (chunk) => { body += chunk; });
  req.on("end", () => {
    try { sentEmails.push(JSON.parse(body)); } catch {}
    res.writeHead(201, { "content-type": "application/json" });
    res.end(JSON.stringify({ messageId: "stub" }));
  });
});
await new Promise((resolve) => brevoStub.listen(8799, "127.0.0.1", resolve));

// Push stub: local .dev.vars points PUSH_STUB_URL here with test VAPID
// keys, so pushes are captured encrypted and no real push service is hit.
const sentPushes = [];
const pushStub = createServer((req, res) => {
  const chunks = [];
  req.on("data", (chunk) => chunks.push(chunk));
  req.on("end", () => {
    sentPushes.push({ headers: req.headers, body: Buffer.concat(chunks) });
    res.writeHead(201, { "content-type": "application/json" });
    res.end("{}");
  });
});
await new Promise((resolve) => pushStub.listen(8798, "127.0.0.1", resolve));
function resetEmailsTo(email) {
  return sentEmails.filter((m) => m.subject === "Your One More code"
    && m.to && m.to[0] && m.to[0].email === email);
}
function codeFromEmail(email) {
  const mail = resetEmailsTo(email).at(-1);
  if (!mail) throw new Error(`No reset email captured for ${email}. Is BREVO_API_BASE_URL=http://127.0.0.1:8799 and a test BREVO_API_KEY in .dev.vars?`);
  return mail.textContent.match(/\n(\d{6})\n/)[1];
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

// Friend posts. Posted is not enough: approval makes the day count.
r = await upload(friend, challengeId, "friend-take-1", "");
check("friend uploads video", r.res.status === 201 && r.data.status === "pending");
const friendProofId = r.data.id;
r = await fawaz.json(`/api/challenges/${challengeId}`);
check("streak still 0 while approval pending", r.data.streak === 0);
check("both posted, both pending", r.data.members.every((m) => m.postedToday && m.pendingToday));
check("pending approval listed for opponent", r.data.pendingApprovals.length === 1);
r = await fawaz.json(`/api/proofs/${proofId}/approve`, { method: "POST", json: {} });
check("cannot approve own proof", r.res.status === 400);
r = await stranger.json(`/api/proofs/${proofId}/approve`, { method: "POST", json: {} });
check("signed-out cannot approve", r.res.status === 401);
r = await friend.json(`/api/proofs/${proofId}/approve`, { method: "POST", json: {} });
check("friend approves Fawaz proof", r.res.ok && r.data.status === "approved");
r = await fawaz.json(`/api/proofs/${friendProofId}/approve`, { method: "POST", json: {} });
check("Fawaz approves friend proof", r.res.ok && r.data.status === "approved");
r = await fawaz.json(`/api/challenges/${challengeId}`);
check("streak is 1 when everyone approved", r.data.streak === 1);
check("both approved today", r.data.members.every((m) => m.approvedToday));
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
  && r.data.error === "An account with that email may already exist. Sign in instead.", JSON.stringify(r.data));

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

// Approvals make the day count.
check("feed proof pending with approve for opponent", feedAlice.status === "pending" && feedAlice.canApprove === true);
await bob.json(`/api/proofs/${aliceProofId}/approve`, { method: "POST", json: {} });
await alice.json(`/api/proofs/${bobProofId}/approve`, { method: "POST", json: {} });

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

// ---- v3: profile photo, username, personal invite, custom challenges ----
// Dana registers, gets a generated username, edits profile, uploads photo.
const dana = client();
const eli = client();
await dana.json("/api/me");
r = await dana.json("/auth/register", {
  method: "POST",
  json: { name: "Dana Rivers", email: `dana-${suffix}@example.com`, password: "dana password 1" },
});
check("dana registers", r.res.status === 201, JSON.stringify(r.data));
check("username generated from name", r.data.user.username === "dana_rivers", JSON.stringify(r.data.user));
r = await dana.json("/api/profile");
check("profile has invite link", r.data.inviteUrl.endsWith("/u/dana_rivers"), JSON.stringify(r.data));
check("profile total label generic before challenges", r.data.totalLabel === "Total logged");

// Username availability and taken error.
r = await dana.json("/api/username-available?u=dana_rivers");
check("own username reported as yours", r.data.available === true && r.data.yours === true);
r = await dana.json("/api/username-available?u=alice");
check("free username available", r.data.available === true || r.data.available === false);
r = await dana.json("/api/profile", { method: "POST", json: { username: "Bad Name!" } });
check("bad username refused", r.res.status === 400, JSON.stringify(r.data));
const danaName = `dana_${suffix.replace(/[^a-z0-9]/g, "").slice(0, 10)}`;
r = await dana.json("/api/profile", {
  method: "POST",
  json: { name: "Dana R", username: danaName, bio: "Coding every night. No excuses." },
});
check("edit profile with username and bio", r.res.ok && r.data.user.username === danaName
  && r.data.user.bio === "Coding every night. No excuses.", JSON.stringify(r.data));

// Eli registers and tries to take Dana's username.
await eli.json("/api/me");
r = await eli.json("/auth/register", {
  method: "POST",
  json: { name: "Eli", email: `eli-${suffix}@example.com`, password: "eli password 1" },
});
check("eli registers", r.res.status === 201);
r = await eli.json("/api/profile", { method: "POST", json: { username: danaName } });
check("taken username is 409", r.res.status === 409 && /taken/.test(r.data.error), JSON.stringify(r.data));
r = await eli.json(`/api/username-available?u=${danaName}`);
check("taken username reported unavailable", r.data.available === false && /taken/.test(r.data.error));

// Avatar upload: a tiny real JPEG header plus padding, then serve it back.
function fakeJpeg() {
  const bytes = new Uint8Array(4096);
  bytes.set([0xff, 0xd8, 0xff, 0xe0], 0);
  bytes.set([0xff, 0xd9], 4094);
  return new Blob([bytes], { type: "image/jpeg" });
}
const avatarForm = new FormData();
avatarForm.append("photo", fakeJpeg(), "photo.jpg");
r = await dana.json("/api/profile/avatar", { method: "POST", body: avatarForm });
check("avatar upload", r.res.ok && r.data.user.picture.startsWith("/avatars/")
  && r.data.user.hasUploadedPhoto === true, JSON.stringify(r.data));
const avatarUrl = r.data.user.picture;
let ares = await stranger.req(avatarUrl);
check("avatar served publicly with cache headers", ares.ok
  && ares.headers.get("content-type") === "image/jpeg"
  && /immutable/.test(ares.headers.get("cache-control") || ""));
const badAvatar = new FormData();
badAvatar.append("photo", new Blob(["not a photo"], { type: "image/jpeg" }), "x.jpg");
r = await dana.json("/api/profile/avatar", { method: "POST", body: badAvatar });
check("fake photo refused", r.res.status === 400, JSON.stringify(r.data));
const bigAvatar = new FormData();
bigAvatar.append("photo", new Blob([new Uint8Array(2 * 1024 * 1024 + 1)], { type: "image/jpeg" }), "big.jpg");
r = await dana.json("/api/profile/avatar", { method: "POST", body: bigAvatar });
check("oversize photo refused", r.res.status === 400 && /2MB/.test(r.data.error), JSON.stringify(r.data));

// Public invite page data, signed out.
const visitor = client();
await visitor.json("/api/me");
r = await visitor.json(`/api/users/${danaName}`);
check("public profile signed out", r.res.ok && r.data.user.username === danaName
  && r.data.user.bio === "Coding every night. No excuses."
  && r.data.user.picture.startsWith("/avatars/")
  && r.data.signedIn === false && r.data.isFriend === false, JSON.stringify(r.data));
r = await visitor.json("/api/users/nobody_here_xyz");
check("unknown username is 404", r.res.status === 404);
let pageRes = await visitor.req(`/u/${danaName}`);
let pageText = await pageRes.text();
check("invite page has Open Graph tags", pageRes.ok
  && pageText.includes('property="og:title"')
  && pageText.includes("Dana wants to challenge you")
  && pageText.includes('property="og:image"'));
pageRes = await visitor.req("/u/nobody_here_xyz");
check("unknown invite page is clean 404", pageRes.status === 404);

// Fay signs up from Dana's personal link and becomes her friend.
const fay = client();
await fay.json("/api/me");
r = await fay.json("/auth/register", {
  method: "POST",
  json: {
    name: "Fay", email: `fay-${suffix}@example.com`, password: "fay password 1",
    inviteUsername: danaName,
  },
});
check("signup from invite link", r.res.status === 201
  && r.data.friendAdded && r.data.friendAdded.username === danaName, JSON.stringify(r.data));
r = await fay.json("/api/friends");
const friendDana = r.data.friends.find((f) => f.username === danaName);
check("inviter is now a friend", Boolean(friendDana) && friendDana.isFriend === true
  && friendDana.picture.startsWith("/avatars/"), JSON.stringify(r.data.friends));
check("friends carries my invite link", r.data.invite && r.data.invite.inviteUrl.includes("/u/"));
r = await dana.json("/api/friends");
check("friendship works both ways", r.data.friends.some((f) => f.name === "Fay" && f.isFriend === true));

// Dana challenges Fay to a custom coding challenge. Fay accepts.
const fayId = friendDana ? null : null;
r = await dana.json("/api/friends");
const fayRow = r.data.friends.find((f) => f.name === "Fay");
r = await dana.json("/api/challenges", {
  method: "POST",
  json: {
    name: "Coding every day", activity: "coding", unit: "minutes",
    startDate: todayLagos, startReps: 30, dailyIncrease: 5, durationDays: 30,
    stake: "Loser buys dinner, winner picks the place", timezone: "Africa/Lagos",
    opponentUserId: fayRow.userId,
  },
});
check("custom coding challenge created", r.res.status === 201
  && r.data.inviteSentTo && r.data.inviteSentTo.name === "Fay", JSON.stringify(r.data));
const codingId = r.data.id;
r = await dana.json(`/api/challenges/${codingId}`);
check("coding challenge labels", r.data.activity === "coding" && r.data.unit === "minutes"
  && r.data.repsToday === 30 && r.data.durationDays === 30
  && r.data.totalReps === 3075 && r.data.members.length === 1, JSON.stringify(r.data));
r = await fay.json("/api/friends");
check("fay sees pending challenge invite", r.data.pendingInvites.length === 1
  && r.data.pendingInvites[0].activity === "coding"
  && r.data.pendingInvites[0].unit === "minutes"
  && r.data.pendingInvites[0].fromUsername === danaName, JSON.stringify(r.data.pendingInvites));
const inviteId = r.data.pendingInvites[0].id;
r = await fay.json(`/api/challenge-invites/${inviteId}/accept`, { method: "POST", json: {} });
check("fay accepts challenge invite", r.res.ok && r.data.challengeId === codingId);
r = await dana.json(`/api/challenges/${codingId}`);
check("both members after accept", r.data.members.length === 2);

// Both post proof. Feed and history must say minutes of coding.
r = await upload(dana, codingId, "dana-coding-1", "day one coding");
check("dana uploads coding proof", r.res.status === 201, JSON.stringify(r.data));
const danaCodingProof = r.data.id;
r = await upload(fay, codingId, "fay-coding-1", "");
check("fay uploads coding proof", r.res.status === 201);
r = await fay.json("/api/feed");
const codingFeed = r.data.proofs.find((p) => p.id === danaCodingProof);
check("feed shows coding wording", Boolean(codingFeed)
  && codingFeed.activity === "coding" && codingFeed.unit === "minutes"
  && codingFeed.reps === 30 && codingFeed.username === danaName, JSON.stringify(codingFeed));
r = await dana.json(`/api/challenges/${codingId}/history`);
check("history shows coding wording", r.data.activity === "coding" && r.data.unit === "minutes"
  && r.data.myTotalReps === 30);
r = await dana.json("/api/profile");
check("profile total label uses unit", r.data.totalLabel === "Total minutes", JSON.stringify(r.data));

// Challenging a non-friend is refused, decline flow works.
r = await eli.json("/api/challenges", {
  method: "POST",
  json: {
    name: "Sneaky", activity: "reading", unit: "pages", startDate: todayLagos,
    startReps: 10, dailyIncrease: 1, durationDays: 30, timezone: "Africa/Lagos",
    opponentUserId: fayRow.userId,
  },
});
check("challenging a non-friend refused", r.res.status === 403, JSON.stringify(r.data));

// Original push-up flow still intact for Dana and Fay via invite code.
r = await dana.json("/api/challenges", {
  method: "POST",
  json: {
    name: "One More 2027", activity: "push-ups", unit: "push-ups", startDate: todayLagos,
    startReps: 1, dailyIncrease: 1, durationDays: 365, timezone: "Africa/Lagos",
  },
});
check("push-up challenge still creates", r.res.status === 201);
const pushId = r.data.id;
r = await fay.json("/api/challenges/join", { method: "POST", json: { code: r.data.inviteCode } });
check("fay joins push-up challenge by code", r.res.ok && r.data.id === pushId);
r = await dana.json(`/api/challenges/${pushId}`);
check("push-up labels unchanged", r.data.activity === "push-ups" && r.data.unit === "push-ups"
  && r.data.repsToday === 1 && r.data.totalReps === 66795);

// Remove avatar falls back cleanly.
r = await dana.json("/api/profile/avatar", { method: "DELETE" });
check("avatar remove", r.res.ok && r.data.user.hasUploadedPhoto === false
  && !String(r.data.user.picture || "").startsWith("/avatars/"), JSON.stringify(r.data));

// ---- v5: security hardening ----
let hres = await fetch(base + "/");
check("homepage has CSP", (hres.headers.get("content-security-policy") || "").includes("frame-ancestors 'none'")
  && (hres.headers.get("content-security-policy") || "").includes("accounts.google.com"));
check("homepage has nosniff and referrer policy", hres.headers.get("x-content-type-options") === "nosniff"
  && Boolean(hres.headers.get("referrer-policy")));
check("homepage has frame and permissions policy", hres.headers.get("x-frame-options") === "DENY"
  && (hres.headers.get("permissions-policy") || "").includes("camera=(self)"));
const homeHtml = await hres.text();
check("landing copy is short", homeHtml.includes("Pick a challenge. Post a short clip every day. Keep the streak."));
check("no inline event handlers in page", !/onerror=|onclick=/.test(homeHtml));
hres = await fetch(base + "/privacy");
check("privacy has security headers", hres.headers.get("x-content-type-options") === "nosniff"
  && Boolean(hres.headers.get("content-security-policy")));
hres = await fetch(base + "/icon.svg");
check("icon has security headers", hres.headers.get("x-content-type-options") === "nosniff");
r = await dana.json("/api/me");
check("api has security headers", r.res.headers.get("x-content-type-options") === "nosniff"
  && Boolean(r.res.headers.get("content-security-policy")));

// Cross-origin write is refused even with a valid session and CSRF token.
r = await dana.json(`/api/challenges/${codingId}/nudge`, {
  method: "POST", json: { toUserId: fayRow.userId },
  headers: { origin: "https://evil.example" },
});
check("bad Origin write refused", r.res.status === 403, JSON.stringify(r.data));

// Public profile leaks no email and no invite code to outsiders.
const outsider = client();
await outsider.json("/api/me");
r = await outsider.json(`/api/users/${danaName}`);
check("public profile has no email", r.res.ok && !("email" in r.data.user), JSON.stringify(r.data.user));
check("signed-out profile hides invite codes",
  r.data.openChallenges.every((c) => c.inviteCode === null && c.inviteUrl === null), JSON.stringify(r.data.openChallenges));
r = await eli.json(`/api/users/${danaName}`);
check("stranger profile hides invite codes",
  r.data.openChallenges.every((c) => c.inviteCode === null), JSON.stringify(r.data.openChallenges));
r = await fay.json(`/api/users/${danaName}`);
check("friend profile shows invite codes",
  r.data.openChallenges.some((c) => typeof c.inviteCode === "string"), JSON.stringify(r.data.openChallenges));

// Adding a stranger by raw user id is refused.
const danaRow = (await fay.json("/api/friends")).data.friends.find((f) => f.username === danaName);
r = await eli.json("/api/friends/add", { method: "POST", json: { userId: danaRow.userId } });
check("friend add by id for stranger refused", r.res.status === 403, JSON.stringify(r.data));

// IDOR: Eli is not in the coding challenge.
for (const [label, path, opts] of [
  ["history", `/api/challenges/${codingId}/history`, {}],
  ["kudos", `/api/proofs/${danaCodingProof}/kudos`, { method: "POST", json: {} }],
  ["nudge", `/api/challenges/${codingId}/nudge`, { method: "POST", json: { toUserId: fayRow.userId } }],
  ["restaurant", `/api/challenges/${codingId}/restaurant`, { method: "POST", json: { restaurant: "X" } }],
  ["rematch", `/api/challenges/${codingId}/rematch`, { method: "POST", json: {} }],
  ["video", `/api/proofs/${danaCodingProof}/video`, {}],
]) {
  r = await eli.json(path, opts);
  check(`non-member ${label} is 404`, r.res.status === 404, `${label} ${r.res.status}`);
}

// Invite accept/decline only by the invited person.
r = await dana.json("/api/challenges", {
  method: "POST",
  json: { name: "Decline me", activity: "reading", unit: "pages", startDate: todayLagos,
    startReps: 5, dailyIncrease: 1, durationDays: 7, timezone: "Africa/Lagos", opponentUserId: fayRow.userId },
});
check("decline-flow challenge created", r.res.status === 201, JSON.stringify(r.data));
r = await fay.json("/api/friends");
const declineInvite = r.data.pendingInvites.find((i) => i.challengeName === "Decline me");
r = await eli.json(`/api/challenge-invites/${declineInvite.id}/accept`, { method: "POST", json: {} });
check("wrong user cannot accept invite", r.res.status === 404);
r = await fay.json(`/api/challenge-invites/${declineInvite.id}/decline`, { method: "POST", json: {} });
check("invited user can decline", r.res.ok && r.data.declined === true);

// Upload magic bytes: text dressed as mp4, and a fake avatar.
const fakeForm = new FormData();
fakeForm.append("video", new Blob(["<script>alert(1)</script>"], { type: "video/mp4" }), "proof.mp4");
r = await dana.json(`/api/challenges/${codingId}/proof`, { method: "POST", body: fakeForm });
check("fake video magic bytes refused", r.res.status === 400, JSON.stringify(r.data));
const fakeAvatar = new FormData();
fakeAvatar.append("photo", new Blob(["<svg onload=alert(1)>"], { type: "image/png" }), "x.png");
r = await eli.json("/api/profile/avatar", { method: "POST", body: fakeAvatar });
check("fake avatar magic bytes refused", r.res.status === 400, JSON.stringify(r.data));

// Nudge cooldown.
r = await dana.json(`/api/challenges/${codingId}/nudge`, { method: "POST", json: { toUserId: fayRow.userId } });
check("first nudge ok", r.res.ok);
r = await dana.json(`/api/challenges/${codingId}/nudge`, { method: "POST", json: { toUserId: fayRow.userId } });
check("second nudge cooled down", r.res.ok && r.data.alreadyNudged === true, JSON.stringify(r.data));

// Input validation.
r = await dana.json("/api/challenges", { method: "POST", json: {
  name: "Bad date", activity: "coding", unit: "minutes", startDate: "2027-02-99",
  startReps: 1, dailyIncrease: 1, durationDays: 7, timezone: "Africa/Lagos" } });
check("impossible start date refused", r.res.status === 400);
r = await dana.json("/api/challenges", { method: "POST", json: {
  name: "Bad numbers", activity: "coding", unit: "minutes", startDate: todayLagos,
  startReps: "lots", dailyIncrease: 1, durationDays: 7, timezone: "Africa/Lagos" } });
check("non-numeric reps refused", r.res.status === 400);
r = await dana.json("/api/challenges/join", { method: "POST", json: { code: "../../etc" } });
check("junk invite code refused", r.res.status === 404);
r = await dana.json("/api/profile", { method: "POST", json: { name: "x".repeat(5000), bio: "y".repeat(70000) } });
check("oversized JSON refused", r.res.status === 413, String(r.res.status));

// Range requests: suffix works, impossible range is 416 with headers.
vres = await fay.req(`/api/proofs/${danaCodingProof}/video`, { headers: { range: "bytes=-50" } });
check("suffix range returns last bytes", vres.status === 206 && (await vres.arrayBuffer()).byteLength === 50);
check("video served inline with nosniff", (vres.headers.get("content-disposition") || "").startsWith("inline")
  && vres.headers.get("x-content-type-options") === "nosniff");
vres = await fay.req(`/api/proofs/${danaCodingProof}/video`, { headers: { range: "bytes=999999-" } });
check("impossible range is 416", vres.status === 416 && vres.headers.get("x-content-type-options") === "nosniff");

// Username availability is rate limited.
let limited = false;
for (let i = 0; i < 70; i++) {
  r = await eli.json(`/api/username-available?u=probe${i}`);
  if (r.res.status === 429) { limited = true; break; }
}
check("username checks rate limited", limited);

// ---- v5.1: bug report ----
const reporter = client();
await reporter.json("/api/me");
r = await reporter.json("/api/bug-report", { method: "POST", json: { message: "short", screen: "Home" } });
check("bug report too short refused", r.res.status === 400);
r = await reporter.json("/api/bug-report", { method: "POST", json: {
  message: "Record button did nothing on my phone", screen: "Record",
  contactEmail: "not-an-email" } });
check("bug report bad contact email refused", r.res.status === 400);
r = await reporter.json("/api/bug-report", { method: "POST", json: {
  message: "Record button did nothing on my phone <script>alert(1)</script>", screen: "Record",
  contactEmail: "reporter@example.com", appVersion: "One More v5", page: "/#/record" } });
check("bug report saved, email result reported honestly",
  r.res.status === 201 && r.data.saved === true && typeof r.data.emailed === "boolean", JSON.stringify(r.data));
let bugLimited = false;
for (let i = 0; i < 6; i++) {
  r = await reporter.json("/api/bug-report", { method: "POST", json: {
    message: "Another report about the same thing", screen: "Home" } });
  if (r.res.status === 429) { bugLimited = true; break; }
}
check("bug reports rate limited", bugLimited);
r = await dana.json("/api/bug-report", { method: "POST", json: {
  message: "History calendar arrow jumped two months", screen: "History" } });
check("signed-in bug report saved", r.res.status === 201 && r.data.saved === true);

// Cache headers: api no-store, html etag revalidate.
hres = await fetch(base + "/api/me");
check("api responses no-store", (hres.headers.get("cache-control") || "").includes("no-store"));
hres = await fetch(base + "/");
const etag = hres.headers.get("etag");
check("html has etag and no-cache", Boolean(etag) && (hres.headers.get("cache-control") || "").includes("no-cache"));
hres = await fetch(base + "/", { headers: { "if-none-match": etag } });
check("html conditional request 304", hres.status === 304);
hres = await fetch(base + "/icon.svg");
check("icon long immutable cache", (hres.headers.get("cache-control") || "").includes("immutable"));
hres = await fetch(base + "/sw.js");
const swText = await hres.text();
check("service worker precaches shell, skips api and reset", swText.includes("addAll(SHELL)")
  && swText.includes('startsWith("/api/")') && swText.includes("one-more-v10")
  && swText.includes('pathname === "/reset"'));

// ---- v6: chat ----
r = await dana.json(`/api/chat/${fayRow.userId}`, { method: "POST", json: { body: "Day one done. Your turn <b>friend</b>" } });
check("chat send to friend", r.res.status === 201, JSON.stringify(r.data));
r = await fay.json("/api/friends");
check("unread badge counts", r.data.unreadTotal >= 1, JSON.stringify(r.data.unreadTotal));
r = await fay.json(`/api/chat/${danaRow.userId}`);
check("chat history loads", r.res.ok && r.data.messages.length >= 1
  && r.data.messages.at(-1).body.includes("Day one done"));
r = await fay.json("/api/friends");
check("unread cleared after reading", r.data.unreadTotal === 0);
r = await eli.json(`/api/chat/${danaRow.userId}`, { method: "POST", json: { body: "hello stranger" } });
check("non-friend cannot chat", r.res.status === 404);
r = await dana.json(`/api/chat/${fayRow.userId}`, { method: "POST", json: { body: "x".repeat(1001) } });
check("overlong chat refused", r.res.status === 400);

// Solo challenge proof counts on posting.
r = await eli.json("/api/challenges", { method: "POST", json: {
  name: "Solo reading", activity: "reading", unit: "pages", startDate: todayLagos,
  startReps: 5, dailyIncrease: 1, durationDays: 7, timezone: "Africa/Lagos" } });
const soloId = r.data.id;
r = await upload(eli, soloId, "solo-take", "");
check("solo proof auto-approved", r.res.status === 201 && r.data.status === "approved", JSON.stringify(r.data));
r = await eli.json(`/api/challenges/${soloId}`);
check("solo streak counts and solo flagged", r.data.streak === 1 && r.data.solo === true);

// Break-it regressions: double approve and double join are safe.
r = await fawaz.json(`/api/proofs/${friendProofId}/approve`, { method: "POST", json: {} });
check("double approve idempotent", r.res.ok && r.data.status === "approved");
r = await friend.json("/api/challenges/join", { method: "POST", json: { code: inviteCode } });
check("double join no crash", r.res.status < 500);
console.log(`\nAll ${passed} e2e checks passed including approvals, chat and break-it regressions.`);

// ---- v6.1: forgot password ----
const resetEmail = `reset-${suffix}@example.com`;
const resetUser = client();
const resetOtherSession = client();
await resetUser.json("/api/me");
r = await resetUser.json("/auth/register", {
  method: "POST", json: { name: "Reset Rita", email: resetEmail, password: "rita old password" },
});
check("reset user registers", r.res.status === 201, JSON.stringify(r.data));
await resetOtherSession.json("/api/me");
r = await resetOtherSession.json("/auth/login", {
  method: "POST", json: { email: resetEmail, password: "rita old password" },
});
check("second session signed in", r.res.ok);

const anon = client();
await anon.json("/api/me");
const emailsBefore = sentEmails.length;
r = await anon.json("/api/auth/forgot-password", {
  method: "POST", json: { email: `ghost-${suffix}@example.com` },
});
check("forgot unknown email is generic", r.res.status === 200
  && r.data.message === "If that email has an account, we sent a code. Check your inbox.", JSON.stringify(r.data));
check("forgot unknown email sends nothing", sentEmails.length === emailsBefore);
r = await anon.json("/api/auth/forgot-password", { method: "POST", json: { email: resetEmail } });
check("forgot known email same generic answer", r.res.status === 200
  && r.data.message === "If that email has an account, we sent a code. Check your inbox.");
const resetCode = codeFromEmail(resetEmail);
check("reset email captured by stub with 6-digit code", /^[0-9]{6}$/.test(resetCode));
check("reset email has link and expiry", resetEmailsTo(resetEmail).at(-1).textContent.includes("/reset?email=")
  && resetEmailsTo(resetEmail).at(-1).textContent.includes("15 minutes"));

const wrongResetCode = resetCode === "000000" ? "000001" : "000000";
r = await anon.json("/api/auth/reset-password", {
  method: "POST", json: { email: resetEmail, code: wrongResetCode, password: "rita new password" },
});
check("wrong reset code refused plainly", r.res.status === 400 && /wrong or has expired/.test(r.data.error));
r = await anon.json("/api/auth/reset-password", {
  method: "POST", json: { email: resetEmail, code: resetCode, password: "rita new password" },
});
check("reset with right code signs in fresh", r.res.ok && r.data.user.email === resetEmail, JSON.stringify(r.data));
r = await resetOtherSession.json("/api/me");
check("old session revoked after reset", r.data.user === null);
r = await resetUser.json("/api/me");
check("first session revoked after reset", r.data.user === null);
r = await anon.json("/api/me");
check("fresh session sticks after reset", r.data.user && r.data.user.email === resetEmail);

const relogin = client();
await relogin.json("/api/me");
r = await relogin.json("/api/auth/reset-password", {
  method: "POST", json: { email: resetEmail, code: resetCode, password: "rita third password" },
});
check("used code refused", r.res.status === 400);
r = await relogin.json("/auth/login", {
  method: "POST", json: { email: resetEmail, password: "rita old password" },
});
check("old password fails after reset", r.res.status === 401);
r = await relogin.json("/auth/login", {
  method: "POST", json: { email: resetEmail, password: "rita new password" },
});
check("new password works after reset", r.res.ok);

// Rate limit: 8 requests, only 5 emails, answer always generic.
const rateEmail = `rate-${suffix}@example.com`;
const rateUser = client();
await rateUser.json("/api/me");
await rateUser.json("/auth/register", {
  method: "POST", json: { name: "Rate Ray", email: rateEmail, password: "ray password 1" },
});
for (let i = 0; i < 8; i++) {
  r = await anon.json("/api/auth/forgot-password", { method: "POST", json: { email: rateEmail } });
  if (!(r.res.status === 200 && /we sent a code/.test(r.data.message))) break;
}
check("forgot rate limit stays generic", r.res.status === 200);
check("forgot rate limit stops sending after 5", resetEmailsTo(rateEmail).length === 5,
  String(resetEmailsTo(rateEmail).length));

// Attempt limit: 5 wrong guesses kill even the right code.
const attemptEmail = `attempt-${suffix}@example.com`;
const attemptUser = client();
await attemptUser.json("/api/me");
await attemptUser.json("/auth/register", {
  method: "POST", json: { name: "Attempt Amy", email: attemptEmail, password: "amy password 1" },
});
await anon.json("/api/auth/forgot-password", { method: "POST", json: { email: attemptEmail } });
const attemptCode = codeFromEmail(attemptEmail);
const wrongAttempt = attemptCode === "000000" ? "000001" : "000000";
for (let i = 0; i < 5; i++) {
  r = await anon.json("/api/auth/reset-password", {
    method: "POST", json: { email: attemptEmail, code: wrongAttempt, password: "amy new password" },
  });
}
check("wrong guesses refused", r.res.status === 400);
r = await anon.json("/api/auth/reset-password", {
  method: "POST", json: { email: attemptEmail, code: attemptCode, password: "amy new password" },
});
check("right code dead after attempt limit", r.res.status === 400);

// No-password account (demo friend locally, Google-only in real life)
// can set a password by reset, then sign in with it.
await anon.json("/api/auth/forgot-password", { method: "POST", json: { email: "friend@demo.local" } });
const demoCode = codeFromEmail("friend@demo.local");
check("no-password account gets a code", /^[0-9]{6}$/.test(demoCode));
r = await anon.json("/api/auth/reset-password", {
  method: "POST", json: { email: "friend@demo.local", code: demoCode, password: "friend password 1" },
});
check("no-password account sets password by reset", r.res.ok, JSON.stringify(r.data));
const demoLogin = client();
await demoLogin.json("/api/me");
r = await demoLogin.json("/auth/login", {
  method: "POST", json: { email: "friend@demo.local", password: "friend password 1" },
});
check("set password signs in", r.res.ok);

// Reset page headers.
hres = await fetch(base + "/reset?email=a%40example.com&code=123456");
check("reset page no-store and no referrer",
  (hres.headers.get("cache-control") || "").includes("no-store")
  && hres.headers.get("referrer-policy") === "no-referrer");
const resetHtml = await hres.text();
check("forgot UI copy in page", resetHtml.includes("Forgot your password?")
  && resetHtml.includes("We will email you a code.")
  && resetHtml.includes("Enter the 6-digit code"));

// ---- v6.2: push notifications ----
import { base64UrlEncode } from "../src/push.js";
async function makePushSubscription(label) {
  const keys = await crypto.subtle.generateKey(
    { name: "ECDH", namedCurve: "P-256" }, true, ["deriveBits"]);
  const publicRaw = new Uint8Array(await crypto.subtle.exportKey("raw", keys.publicKey));
  const auth = crypto.getRandomValues(new Uint8Array(16));
  return {
    subscription: {
      endpoint: `https://fcm.googleapis.com/fcm/send/${label}-${suffix}`,
      keys: { p256dh: base64UrlEncode(publicRaw), auth: base64UrlEncode(auth) },
    },
    privateKey: keys.privateKey, publicRaw, auth,
  };
}
function concatBytes(...parts) {
  const out = new Uint8Array(parts.reduce((n, part) => n + part.length, 0));
  let offset = 0;
  for (const part of parts) { out.set(part, offset); offset += part.length; }
  return out;
}
async function hmacBytes(key, data) {
  const k = await crypto.subtle.importKey("raw", key, { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return new Uint8Array(await crypto.subtle.sign("HMAC", k, data));
}
async function expandBytes(prk, info, length) {
  const out = []; let prev = new Uint8Array(0); let made = 0;
  for (let counter = 1; made < length; counter++) {
    prev = await hmacBytes(prk, concatBytes(prev, info, new Uint8Array([counter])));
    out.push(prev); made += prev.length;
  }
  return concatBytes(...out).slice(0, length);
}
async function decryptCaptured(push, made) {
  const body = new Uint8Array(push.body);
  const salt = body.slice(0, 16);
  const asPublic = body.slice(21, 21 + body[20]);
  const ciphertext = body.slice(21 + body[20]);
  const asKey = await crypto.subtle.importKey(
    "raw", asPublic, { name: "ECDH", namedCurve: "P-256" }, false, []);
  const secret = new Uint8Array(await crypto.subtle.deriveBits(
    { name: "ECDH", public: asKey }, made.privateKey, 256));
  const enc = new TextEncoder();
  const ikm = await expandBytes(await hmacBytes(made.auth, secret),
    concatBytes(enc.encode("WebPush: info"), new Uint8Array([0]), made.publicRaw, asPublic), 32);
  const prk = await hmacBytes(salt, ikm);
  const cek = await expandBytes(prk,
    concatBytes(enc.encode("Content-Encoding: aes128gcm"), new Uint8Array([0])), 16);
  const nonce = await expandBytes(prk,
    concatBytes(enc.encode("Content-Encoding: nonce"), new Uint8Array([0])), 12);
  const aes = await crypto.subtle.importKey("raw", cek, { name: "AES-GCM" }, false, ["decrypt"]);
  const plain = new Uint8Array(await crypto.subtle.decrypt(
    { name: "AES-GCM", iv: nonce, tagLength: 128 }, aes, ciphertext));
  return JSON.parse(new TextDecoder().decode(plain.slice(0, -1)));
}
async function waitForPushes(count, label) {
  const deadline = Date.now() + 4000;
  while (sentPushes.length < count && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  check(label, sentPushes.length >= count, `captured ${sentPushes.length}, wanted ${count}`);
}

const pushA = client();
const pushB = client();
const pushAEmail = `push-a-${suffix}@example.com`;
const pushBEmail = `push-b-${suffix}@example.com`;
await pushA.json("/api/me");
r = await pushA.json("/auth/register", { method: "POST",
  json: { name: "Push Ada", email: pushAEmail, password: "push ada password" } });
check("push user A registers", r.res.status === 201, JSON.stringify(r.data));
r = await pushA.json("/api/me");
check("me reports push configured with public key",
  r.data.push && r.data.push.configured === true && r.data.push.publicKey.length === 87,
  JSON.stringify(r.data.push));
const pushAUsername = r.data.user.username;
await pushB.json("/api/me");
r = await pushB.json("/auth/register", { method: "POST",
  json: { name: "Push Bello", email: pushBEmail, password: "push bello password",
    inviteUsername: pushAUsername } });
check("push user B registers via invite, friends made", r.res.status === 201, JSON.stringify(r.data));
r = await pushA.json("/api/friends");
const pushBRow = r.data.friends.find((f) => f.name === "Push Bello");
check("push pair are friends", Boolean(pushBRow));

const subA = await makePushSubscription("push-a");
const subB = await makePushSubscription("push-b");
r = await stranger.json("/api/push/subscribe", { method: "POST", json: { subscription: subA.subscription } });
check("signed-out cannot subscribe", r.res.status === 401);
r = await pushA.json("/api/push/subscribe", { method: "POST",
  json: { subscription: { ...subA.subscription, endpoint: "https://evil.example.com/push" } } });
check("unknown push service refused", r.res.status === 400);
r = await pushA.json("/api/push/subscribe", { method: "POST", json: { subscription: subA.subscription } });
check("A subscribes this device", r.res.ok, JSON.stringify(r.data));
r = await pushB.json("/api/push/subscribe", { method: "POST", json: { subscription: subB.subscription } });
check("B subscribes this device", r.res.ok);
r = await pushB.json("/api/push/status");
check("push status on with one subscription",
  r.data.enabled === true && r.data.subscriptions === 1, JSON.stringify(r.data));

const pushesBefore = sentPushes.length;
r = await pushA.json("/api/challenges", { method: "POST", json: {
  name: "Push challenge", activity: "push-ups", unit: "push-ups",
  startDate: todayLagos, startReps: 1, dailyIncrease: 1, durationDays: 30,
  timezone: "Africa/Lagos", opponentUserId: pushBRow.userId } });
check("push challenge created with opponent invite", r.res.status === 201, JSON.stringify(r.data));
const pushChallengeId = r.data.id;
await waitForPushes(pushesBefore + 1, "challenge invite push sent");
let captured = await decryptCaptured(sentPushes.at(-1), subB);
check("invite push wording and target",
  /challenged you/.test(captured.title) && captured.url === "/#/friends", JSON.stringify(captured));
check("push sent with VAPID and aes128gcm",
  /^vapid t=/.test(sentPushes.at(-1).headers.authorization || "")
  && sentPushes.at(-1).headers["content-encoding"] === "aes128gcm");

r = await pushB.json("/api/friends");
const pushInvite = r.data.pendingInvites.find((i) => i.challengeId === pushChallengeId);
r = await pushB.json(`/api/challenge-invites/${pushInvite.id}/accept`, { method: "POST", json: {} });
check("B accepts push challenge", r.res.ok);

let mark = sentPushes.length;
r = await upload(pushA, pushChallengeId, "push-a-take", "");
check("A posts proof in push challenge", r.res.status === 201, JSON.stringify(r.data));
const pushProofId = r.data.id;
await waitForPushes(mark + 1, "proof posted push sent to friend");
captured = await decryptCaptured(sentPushes.at(-1), subB);
check("proof posted push asks for approval",
  /posted proof/.test(captured.title) && captured.url === `/#/challenge/${pushChallengeId}`,
  JSON.stringify(captured));

mark = sentPushes.length;
r = await pushB.json(`/api/proofs/${pushProofId}/approve`, { method: "POST", json: {} });
check("B approves A proof", r.res.ok);
await waitForPushes(mark + 1, "approved push sent to poster");
captured = await decryptCaptured(sentPushes.at(-1), subA);
check("approved push wording", /approved your proof/.test(captured.title), JSON.stringify(captured));

mark = sentPushes.length;
r = await pushB.json(`/api/challenges/${pushChallengeId}/nudge`,
  { method: "POST", json: { toUserId: (await pushA.json("/api/me")).data.user.id } });
check("B nudges A", r.res.ok);
await waitForPushes(mark + 1, "nudge push sent");
captured = await decryptCaptured(sentPushes.at(-1), subA);
check("nudge push says short clip", /Ten seconds is enough/.test(captured.body), JSON.stringify(captured));

mark = sentPushes.length;
await pushA.json(`/api/chat/${pushBRow.userId}`, { method: "POST", json: { body: "first secret message" } });
await pushA.json(`/api/chat/${pushBRow.userId}`, { method: "POST", json: { body: "second secret message" } });
await waitForPushes(mark + 1, "chat push sent");
await new Promise((resolve) => setTimeout(resolve, 600));
check("second chat push cooled down, no spam", sentPushes.length === mark + 1,
  `captured ${sentPushes.length - mark}`);
captured = await decryptCaptured(sentPushes.at(-1), subB);
check("chat push hides message text",
  /sent you a message/.test(captured.title) && !JSON.stringify(captured).includes("secret"),
  JSON.stringify(captured));

// Opt out deletes subscriptions and stops pushes; turning back on works.
r = await pushB.json("/api/push/preferences", { method: "POST", json: { enabled: false } });
check("B turns notifications off", r.res.ok && r.data.enabled === false);
r = await pushB.json("/api/push/status");
check("opt out deletes subscriptions", r.data.enabled === false && r.data.subscriptions === 0);
r = await pushB.json("/api/push/test", { method: "POST", json: {} });
check("test push refused while off", r.res.status === 400);
await pushB.json("/api/push/preferences", { method: "POST", json: { enabled: true } });
await pushB.json("/api/push/subscribe", { method: "POST", json: { subscription: subB.subscription } });
mark = sentPushes.length;
r = await pushB.json("/api/push/test", { method: "POST", json: {} });
check("test push sent after turning back on", r.res.ok && r.data.sent === 1, JSON.stringify(r.data));
await waitForPushes(mark + 1, "test push captured");

// Unsubscribe one device, then sign-out cleanup.
r = await pushA.json("/api/push/subscribe",
  { method: "DELETE", json: { endpoint: subA.subscription.endpoint } });
check("A unsubscribes this device", r.res.ok);
r = await pushA.json("/api/push/status");
check("unsubscribe removes the subscription", r.data.subscriptions === 0);
await pushA.json("/api/push/subscribe", { method: "POST", json: { subscription: subA.subscription } });
r = await pushA.json("/auth/logout", { method: "POST", json: { endpoint: subA.subscription.endpoint } });
check("A signs out", r.res.ok);
await pushA.json("/api/me");
r = await pushA.json("/auth/login", { method: "POST",
  json: { email: pushAEmail, password: "push ada password" } });
check("A signs back in", r.res.ok);
r = await pushA.json("/api/push/status");
check("sign out deleted this device subscription", r.data.subscriptions === 0);

const homeForPush = await (await fetch(base + "/")).text();
check("push prompt and short clip copy in page",
  homeForPush.includes("Turn on notifications")
  && homeForPush.includes("So your friend can reach you")
  && homeForPush.includes("Short clip. Ten seconds is enough.")
  && homeForPush.includes("Send this to one friend"));
const swForPush = await (await fetch(base + "/sw.js")).text();
check("service worker handles push and tap",
  swForPush.includes('addEventListener("push"')
  && swForPush.includes('addEventListener("notificationclick"')
  && swForPush.includes("showNotification"));

pushStub.close();

brevoStub.close();
console.log(`\nAll ${passed} e2e checks passed including forgot password and push notifications.`);
