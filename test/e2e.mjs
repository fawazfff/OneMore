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

console.log(`\nAll ${passed} e2e checks passed. Challenge: ${base}/c/${challengeId} invite ${inviteCode}`);
