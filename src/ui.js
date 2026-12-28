// The whole frontend: one HTML document, vanilla JS, no build step.
// The Worker serves this for every non-API page route and the JS below
// renders the right screen from the URL.

export const MANIFEST = JSON.stringify({
  name: "One More",
  short_name: "One More",
  description: "One challenge with your best friend. Video proof every night. No video, no day.",
  start_url: "/",
  display: "standalone",
  background_color: "#101013",
  theme_color: "#101013",
  icons: [
    { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
  ],
});

export const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<rect width="512" height="512" rx="96" fill="#101013"/>
<text x="256" y="330" font-family="Arial, Helvetica, sans-serif" font-size="230" font-weight="700" fill="#ff6b35" text-anchor="middle">+1</text>
</svg>`;

export const SERVICE_WORKER = `
const CACHE = "one-more-v2";
self.addEventListener("install", (e) => { self.skipWaiting(); });
self.addEventListener("activate", (e) => { e.waitUntil(clients.claim()); });
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== self.location.origin || url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/")) return;
  e.respondWith(
    fetch(e.request).then((res) => {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(e.request, copy));
      return res;
    }).catch(() => caches.match(e.request))
  );
});
`;

export const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>One More</title>
<meta name="description" content="One challenge with your best friend. Video proof every night. No video, no day.">
<meta name="theme-color" content="#101013">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icon-192.png">
<style>
  :root {
    --bg: #101013;
    --surface: #17171c;
    --line: #26262e;
    --text: #f4f1ea;
    --muted: #a7a29a;
    --accent: #ff6b35;
    --accent-text: #1a0e06;
    --good: #7bc47f;
    --bad: #e0655a;
  }
  * { box-sizing: border-box; }
  html, body { margin: 0; padding: 0; }
  body {
    background: var(--bg);
    color: var(--text);
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    font-size: 16px;
    line-height: 1.45;
    -webkit-font-smoothing: antialiased;
  }
  main { max-width: 560px; margin: 0 auto; padding: 20px 20px 120px; }
  h1 { font-size: 28px; margin: 0 0 8px; font-weight: 700; }
  h2 { font-size: 20px; margin: 32px 0 12px; font-weight: 700; }
  p { margin: 0 0 12px; }
  .muted { color: var(--muted); }
  .small { font-size: 14px; }
  a { color: var(--accent); }
  button, .button {
    display: inline-block;
    font: inherit;
    font-weight: 600;
    border: 1px solid var(--line);
    background: var(--surface);
    color: var(--text);
    border-radius: 10px;
    padding: 12px 18px;
    cursor: pointer;
    text-decoration: none;
    text-align: center;
  }
  button.primary, .button.primary {
    background: var(--accent);
    border-color: var(--accent);
    color: var(--accent-text);
  }
  button:disabled { opacity: 0.5; cursor: default; }
  button:focus-visible, a:focus-visible, input:focus-visible, select:focus-visible, textarea:focus-visible, summary:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }
  .quiet { background: none; border: none; color: var(--muted); padding: 8px 4px; font-weight: 500; }
  label { display: block; font-weight: 600; margin: 18px 0 6px; }
  input[type="text"], input[type="number"], input[type="date"], select, textarea {
    width: 100%;
    font: inherit;
    color: var(--text);
    background: var(--surface);
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 12px;
  }
  .row { display: flex; align-items: center; gap: 12px; }
  .grow { flex: 1; min-width: 0; }
  .topbar { display: flex; align-items: center; justify-content: space-between; padding: 4px 0 16px; }
  .wordmark { font-weight: 800; font-size: 20px; color: var(--text); text-decoration: none; }
  .wordmark span { color: var(--accent); }
  .avatar { width: 44px; height: 44px; border-radius: 50%; object-fit: cover; background: var(--surface); flex: none; }
  .avatar-fallback {
    width: 44px; height: 44px; border-radius: 50%; flex: none;
    background: var(--surface); border: 1px solid var(--line);
    display: flex; align-items: center; justify-content: center; font-weight: 700;
  }
  .divider { border: none; border-top: 1px solid var(--line); margin: 0; }
  .member { padding: 16px 0; }
  .status-done { color: var(--good); font-weight: 600; }
  .status-waiting { color: var(--muted); font-weight: 600; }
  .status-out { color: var(--bad); font-weight: 600; }
  video.proof { display: block; width: min(100%, 340px); max-height: 420px; background: #000; border-radius: 10px; margin-top: 12px; }
  .big-number { font-size: 88px; line-height: 1; font-weight: 800; margin: 8px 0 4px; }
  .flame { font-size: 20px; font-weight: 700; }
  .notice {
    border: 1px solid var(--line);
    border-radius: 10px;
    padding: 14px 16px;
    margin: 16px 0;
    background: var(--surface);
  }
  .notice.bad { border-color: var(--bad); }
  .challenge-link {
    display: block; padding: 18px 0; color: var(--text); text-decoration: none;
  }
  .challenge-link .name { font-size: 20px; font-weight: 700; }
  .sticky-action {
    position: fixed; left: 0; right: 0; bottom: 0;
    background: var(--bg);
    border-top: 1px solid var(--line);
    padding: 14px 20px calc(14px + env(safe-area-inset-bottom));
  }
  .sticky-action .inner { max-width: 560px; margin: 0 auto; display: flex; gap: 10px; }
  .sticky-action .primary { flex: 1; padding: 16px; font-size: 17px; }
  .sheet {
    position: fixed; inset: 0; background: rgba(0,0,0,0.7);
    display: flex; align-items: flex-end; justify-content: center; z-index: 10;
  }
  .sheet-body {
    background: var(--bg); width: 100%; max-width: 560px;
    border-top: 1px solid var(--line);
    border-radius: 16px 16px 0 0;
    padding: 20px 20px calc(20px + env(safe-area-inset-bottom));
    max-height: 92vh; overflow-y: auto;
  }
  progress { width: 100%; height: 8px; accent-color: var(--accent); }
  details.history-day { border-top: 1px solid var(--line); padding: 12px 0; }
  details.history-day summary { cursor: pointer; font-weight: 600; }
  .history-member { padding: 10px 0 2px; }
  .error-text { color: var(--bad); }
  .invite-code { font-size: 20px; font-weight: 700; letter-spacing: 1px; }
  @media (max-width: 480px) { .big-number { font-size: 72px; } }
</style>
</head>
<body>
<main id="app"><p class="muted">Loading...</p></main>
<div id="overlay"></div>
<script>
"use strict";
var app = document.getElementById("app");
var overlay = document.getElementById("overlay");
var me = null;
var countdownTimer = null;

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function csrf() {
  var m = document.cookie.match(/(?:^|; )om_csrf=([^;]*)/);
  return m ? decodeURIComponent(m[1]) : "";
}
function api(path, options) {
  options = options || {};
  options.headers = options.headers || {};
  if (options.method && options.method !== "GET") options.headers["x-csrf-token"] = csrf();
  if (options.json) {
    options.headers["content-type"] = "application/json";
    options.body = JSON.stringify(options.json);
    delete options.json;
  }
  return fetch(path, options).then(function (res) {
    return res.json().catch(function () { return {}; }).then(function (data) {
      if (!res.ok) throw new Error(data.error || "Something went wrong. Try again.");
      return data;
    });
  });
}
function fmt(n) { return Number(n).toLocaleString("en-NG"); }
function niceDate(dateStr) {
  var d = new Date(dateStr + "T12:00:00Z");
  return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}
function shortDate(dateStr) {
  var d = new Date(dateStr + "T12:00:00Z");
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}
function avatarHtml(user) {
  if (user.picture) return '<img class="avatar" src="' + esc(user.picture) + '" alt="">';
  var initial = esc((user.name || "?").trim().charAt(0).toUpperCase() || "?");
  return '<div class="avatar-fallback" aria-hidden="true">' + initial + "</div>";
}
function topbar() {
  return '<div class="topbar"><a class="wordmark" href="/">One <span>More</span></a>' +
    (me && me.user ? '<button class="quiet" id="logout">Sign out</button>' : "") + "</div>";
}
function wireTopbar() {
  var b = document.getElementById("logout");
  if (b) b.onclick = function () {
    api("/auth/logout", { method: "POST" }).then(function () { location.href = "/"; });
  };
}
function showError(err) {
  app.innerHTML = topbar() + '<h1>That did not work</h1><p class="error-text">' + esc(err.message) +
    '</p><p><a href="/">Go back to your challenges</a></p>';
  wireTopbar();
}

// ---------- signed out ----------
function renderSignedOut(invite) {
  var inviteNote = "";
  if (invite) {
    inviteNote = '<div class="notice"><strong>' + esc(invite.ownerName) + '</strong> invited you to <strong>' +
      esc(invite.name) + "</strong>. It starts " + esc(shortDate(invite.startDate)) +
      ". Sign in and you are in.</div>";
  }
  var demo = "";
  if (me.demoAllowed) {
    demo = '<h2>Just testing?</h2><p class="muted">Demo login is on for this server. Use it to try the app as two people before Google sign-in is set up.</p>' +
      '<div class="row"><button id="demo-fawaz" class="grow">Continue as Fawaz (demo)</button>' +
      '<button id="demo-friend" class="grow">Continue as Friend (demo)</button></div>';
  }
  var google = me.googleConfigured
    ? '<div id="google-signin" style="margin:16px 0"></div><p class="error-text" id="google-error"></p>'
    : '<p class="muted">Google sign-in is not set up on this server yet.</p>';
  app.innerHTML = topbar() +
    "<h1>One More</h1>" +
    "<p>You and your best friend. One challenge for 2027.</p>" +
    "<p>Day 1, January 1: one push-up. Every day after that, one more. " +
    "Day 365 is 365 push-ups. That is 66,795 push-ups each in one year.</p>" +
    "<p>Every night you post a video of you doing them. No video, no day. " +
    "Miss a day and you lose. Loser buys dinner. Winner picks the place.</p>" +
    inviteNote + google + demo +
    '<p class="small muted" style="margin-top:32px;border-top:1px solid var(--line);padding-top:16px">' +
    '<a href="/privacy">Privacy</a></p>';
  wireTopbar();
  ["fawaz", "friend"].forEach(function (who) {
    var b = document.getElementById("demo-" + who);
    if (b) b.onclick = function () {
      b.disabled = true;
      api("/auth/demo", { method: "POST", json: { who: who } })
        .then(function () { location.reload(); })
        .catch(showError);
    };
  });
  initGoogleSignIn();
}


// Official Google button (Google Identity Services). Google hands the
// browser an ID token, we post it to the server, the server checks it
// and starts the session. Reload keeps the invite page you came from.
var googleScriptLoading = false;
function initGoogleSignIn() {
  var holder = document.getElementById("google-signin");
  if (!holder || !me.googleClientId) return;
  function render() {
    if (!window.google || !google.accounts || !google.accounts.id) return;
    google.accounts.id.initialize({
      client_id: me.googleClientId,
      auto_select: false,
      cancel_on_tap_outside: true,
      callback: function (response) {
        var errBox = document.getElementById("google-error");
        if (errBox) errBox.textContent = "";
        api("/auth/google", { method: "POST", json: { credential: response.credential } })
          .then(function () { location.reload(); })
          .catch(function (err) {
            var box = document.getElementById("google-error");
            if (box) box.textContent = err.message;
          });
      }
    });
    google.accounts.id.renderButton(holder, {
      theme: "filled_black",
      size: "large",
      text: "signin_with",
      shape: "rectangular",
      width: Math.min(400, holder.clientWidth || 320)
    });
  }
  if (window.google && google.accounts && google.accounts.id) { render(); return; }
  if (googleScriptLoading) return;
  googleScriptLoading = true;
  var script = document.createElement("script");
  script.src = "https://accounts.google.com/gsi/client";
  script.async = true;
  script.defer = true;
  script.onload = render;
  script.onerror = function () {
    var box = document.getElementById("google-error");
    if (box) box.textContent = "Google sign-in could not load. Check your connection and reload.";
  };
  document.head.appendChild(script);
}

// ---------- home ----------
function renderHome() {
  app.innerHTML = topbar() + "<p class=\\"muted\\">Loading your challenges...</p>";
  wireTopbar();
  api("/api/challenges").then(function (data) {
    var list = "";
    if (!data.challenges.length) {
      list = '<div class="notice"><p><strong>No challenge yet.</strong></p>' +
        "<p class=\\"muted\\">Start one and send your friend the invite link. " +
        "Or if your friend already started one, join with their code.</p></div>";
    } else {
      list = data.challenges.map(function (c) {
        var line;
        if (c.phase === "before") line = "Starts " + shortDate(c.startDate) + ". Day 1 is " + c.startReps + " " + c.exercise + ".";
        else if (c.phase === "finished") line = c.winnerName ? c.winnerName + " won. Dinner is owed." : "Finished.";
        else line = "Day " + c.dayNumber + " of " + c.durationDays + ". Today: " + c.repsToday + " " + c.exercise + ". " +
          (c.postedToday ? "Your video is in." : "Your video is not in yet.");
        return '<a class="challenge-link" href="/c/' + c.id + '"><div class="row"><div class="grow">' +
          '<div class="name">' + esc(c.name) + "</div>" +
          '<div class="muted small">' + esc(line) + "</div></div>" +
          '<div class="flame">' + (c.streak > 0 ? "🔥 " + c.streak : "") + "</div></div></a><hr class=\\"divider\\">";
      }).join("");
    }
    app.innerHTML = topbar() +
      "<h1>Your challenges</h1>" +
      '<p class="muted">Signed in as ' + esc(me.user.name) + ".</p>" + list +
      '<p style="margin-top:24px"><a class="button primary" href="/new" style="display:block;padding:16px">Start a challenge</a></p>' +
      "<h2>Join with a code</h2>" +
      '<form id="join-form"><label for="join-code">Invite code from your friend</label>' +
      '<div class="row"><input type="text" id="join-code" class="grow" autocomplete="off" placeholder="For example K7QX2M">' +
      '<button type="submit">Join</button></div><p class="error-text" id="join-error"></p></form>';
    wireTopbar();
    document.getElementById("join-form").onsubmit = function (e) {
      e.preventDefault();
      var code = document.getElementById("join-code").value.trim().toUpperCase();
      if (!code) return;
      api("/api/challenges/join", { method: "POST", json: { code: code } })
        .then(function (r) { location.href = "/c/" + r.id; })
        .catch(function (err) { document.getElementById("join-error").textContent = err.message; });
    };
  }).catch(showError);
}

// ---------- create ----------
function renderCreate() {
  app.innerHTML = topbar() +
    "<h1>Start a challenge</h1>" +
    "<p class=\\"muted\\">The defaults are the 2027 push-up challenge. Change anything you want.</p>" +
    '<form id="create-form">' +
    '<label for="f-name">Challenge name</label><input type="text" id="f-name" value="One More 2027" required maxlength="80">' +
    '<label for="f-exercise">Exercise</label><input type="text" id="f-exercise" value="push-ups" required maxlength="40">' +
    '<label for="f-start">Start date</label><input type="date" id="f-start" value="2027-01-01" required>' +
    '<label for="f-reps">Reps on day 1</label><input type="number" id="f-reps" value="1" min="1" max="1000" required>' +
    '<label for="f-increase">Extra reps each day</label><input type="number" id="f-increase" value="1" min="0" max="100" required>' +
    '<label for="f-stake">What the loser owes</label><input type="text" id="f-stake" value="Loser buys dinner, winner picks the place" maxlength="140">' +
    '<label for="f-tz">Timezone for the midnight deadline</label>' +
    '<select id="f-tz"><option>Africa/Lagos</option><option>Africa/Accra</option><option>Europe/London</option><option>America/New_York</option><option>Asia/Dubai</option><option>UTC</option></select>' +
    '<p class="muted small" id="f-total" style="margin-top:16px"></p>' +
    '<p class="error-text" id="f-error"></p>' +
    '<button type="submit" class="primary" style="display:block;width:100%;padding:16px;margin-top:8px">Create challenge</button>' +
    "</form>";
  wireTopbar();
  function updateTotal() {
    var reps = Number(document.getElementById("f-reps").value) || 0;
    var inc = Number(document.getElementById("f-increase").value) || 0;
    var last = reps + 364 * inc;
    var total = 365 * (reps + last) / 2;
    document.getElementById("f-total").textContent =
      "365 days. Day 365 is " + fmt(last) + " reps. Total for the year: " + fmt(total) + " each.";
  }
  ["f-reps", "f-increase"].forEach(function (id) {
    document.getElementById(id).addEventListener("input", updateTotal);
  });
  updateTotal();
  document.getElementById("create-form").onsubmit = function (e) {
    e.preventDefault();
    api("/api/challenges", { method: "POST", json: {
      name: document.getElementById("f-name").value,
      exercise: document.getElementById("f-exercise").value,
      startDate: document.getElementById("f-start").value,
      startReps: Number(document.getElementById("f-reps").value),
      dailyIncrease: Number(document.getElementById("f-increase").value),
      stake: document.getElementById("f-stake").value,
      timezone: document.getElementById("f-tz").value,
    }}).then(function (r) { location.href = "/c/" + r.id; })
      .catch(function (err) { document.getElementById("f-error").textContent = err.message; });
  };
}

// ---------- join link ----------
function renderJoin(code) {
  app.innerHTML = topbar() + "<p class=\\"muted\\">Checking the invite...</p>";
  wireTopbar();
  api("/api/invite/" + encodeURIComponent(code)).then(function (invite) {
    if (!me.user) { renderSignedOut(invite); return; }
    if (invite.alreadyMember) { location.href = "/c/" + invite.challengeId; return; }
    app.innerHTML = topbar() +
      "<h1>" + esc(invite.name) + "</h1>" +
      "<p>" + esc(invite.ownerName) + " invited you. " + invite.memberCount +
      (invite.memberCount === 1 ? " person is" : " people are") + " in so far.</p>" +
      "<p>Starts " + esc(niceDate(invite.startDate)) + ". Day 1 is " + invite.startReps + " " + esc(invite.exercise) +
      ", then " + invite.dailyIncrease + " more every day for 365 days. Video proof every night. No video, no day.</p>" +
      "<p class=\\"muted\\">" + esc(invite.stake) + ".</p>" +
      '<button class="primary" id="join-btn" style="display:block;width:100%;padding:16px">Join this challenge</button>' +
      '<p class="error-text" id="join-error"></p>';
    wireTopbar();
    document.getElementById("join-btn").onclick = function () {
      api("/api/challenges/join", { method: "POST", json: { code: code } })
        .then(function (r) { location.href = "/c/" + r.id; })
        .catch(function (err) { document.getElementById("join-error").textContent = err.message; });
    };
  }).catch(showError);
}

// ---------- challenge ----------
function memberRow(c, m) {
  var status;
  if (m.out) status = '<span class="status-out">Out since ' + esc(shortDate(m.outDate)) + "</span>";
  else if (c.phase === "before") status = '<span class="status-waiting">Waiting for day 1</span>';
  else if (m.postedToday) status = '<span class="status-done">Done today</span>';
  else status = '<span class="status-waiting">Not yet today</span>';
  var video = "";
  if (m.todayProof) {
    video = '<video class="proof" controls preload="metadata" playsinline src="/api/proofs/' + m.todayProof.id + '/video"></video>' +
      (m.todayProof.note ? '<p class="small" style="margin-top:8px">' + esc(m.todayProof.note) + "</p>" : "");
  }
  var nudge = "";
  if (!m.isMe && !m.out && c.phase === "active" && !m.postedToday) {
    nudge = '<button data-nudge="' + m.userId + '">Nudge ' + esc(m.name.split(" ")[0]) + "</button>";
  }
  return '<div class="member"><div class="row">' + avatarHtml(m) +
    '<div class="grow"><strong>' + esc(m.name) + (m.isMe ? " (you)" : "") + "</strong><br>" + status +
    '<div class="muted small">' + fmt(m.repsDone) + " " + esc(c.exercise) + " done so far, " + m.daysPosted + (m.daysPosted === 1 ? " day posted" : " days posted") + "</div></div>" +
    nudge + "</div>" + video + "</div>";
}

function renderChallenge(id) {
  app.innerHTML = topbar() + "<p class=\\"muted\\">Loading...</p>";
  wireTopbar();
  Promise.all([
    api("/api/challenges/" + id),
    api("/api/challenges/" + id + "/history"),
  ]).then(function (results) {
    var c = results[0];
    var history = results[1];
    drawChallenge(c, history);
  }).catch(showError);
}

function drawChallenge(c, history) {
  if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
  var html = topbar();
  html += '<p class="small" style="margin:0"><a href="/">Your challenges</a></p>';
  html += "<h1>" + esc(c.name) + "</h1>";

  c.nudgesForMe.forEach(function (n) {
    html += '<div class="notice">' + esc(n.fromName) + " nudged you. Post today's video before midnight.</div>";
  });

  if (c.phase === "before") {
    html += "<p>Starts " + esc(niceDate(c.startDate)) + ".</p>" +
      '<div class="big-number">' + c.startReps + "</div>" +
      "<p>" + esc(c.exercise) + " on day 1, then " + c.dailyIncrease + " more every day. " +
      "Day 365 is " + fmt(c.repsOnLastDay) + ". Total: " + fmt(c.totalReps) + " each.</p>" +
      '<p class="muted">Send your friend the invite link below so they are in before day 1.</p>';
  } else if (c.phase === "finished" || c.winner) {
    var winner = c.members.filter(function (m) { return m.userId === c.winner; })[0];
    var losers = c.members.filter(function (m) { return m.out; });
    html += '<div class="notice"><p><strong>' +
      (winner ? esc(winner.name) + " wins." : "It is over.") + "</strong></p>" +
      losers.map(function (m) {
        return "<p>" + esc(m.name) + " missed " + esc(shortDate(m.outDate)) + ". Dinner is owed.</p>";
      }).join("") +
      "<p class=\\"muted\\">" + esc(c.stake) + ".</p>" +
      (c.restaurant ? "<p>Restaurant: <strong>" + esc(c.restaurant) + "</strong></p>" : "") +
      "</div>";
    if (winner && winner.isMe && !c.restaurant) {
      html += '<form id="restaurant-form"><label for="restaurant">Pick the place</label>' +
        '<div class="row"><input type="text" id="restaurant" class="grow" maxlength="80" placeholder="Restaurant name">' +
        '<button type="submit" class="primary">Save</button></div></form>';
    }
    html += '<p style="margin-top:16px"><button id="rematch" class="primary" style="display:block;width:100%;padding:16px">Start a rematch</button></p>';
  } else {
    var flame = c.streak >= 100 ? "💯 " + c.streak : "🔥 " + c.streak;
    var warning = c.msToMidnight < 4 * 3600 * 1000 && c.members.some(function (m) { return !m.out && !m.postedToday; })
      ? " ⏳" : "";
    html += '<p class="muted" style="margin:0">' + esc(niceDate(c.today)) + " in " + esc(c.timezone) + "</p>" +
      '<div class="big-number">' + c.repsToday + "</div>" +
      "<p><strong>" + esc(c.exercise) + " today.</strong> Day " + c.dayNumber + " of " + c.durationDays + ".</p>" +
      '<p class="flame">' + flame + warning + ' <span class="muted small" style="font-weight:400">day streak, everyone posted</span></p>' +
      '<p class="muted">Video in before midnight. <span id="countdown"></span> left.</p>';
  }

  html += "<h2>Who has posted</h2>" +
    c.members.map(function (m) { return memberRow(c, m); }).join('<hr class="divider">') +
    '<hr class="divider">';

  html += "<h2>Invite your friend</h2>" +
    '<p class="muted">Send them this link. They sign in with Google and they are in.</p>' +
    '<p class="invite-code">' + esc(c.inviteCode) + "</p>" +
    '<div class="row"><input type="text" readonly class="grow" id="invite-link" value="' + esc(c.inviteUrl) + '">' +
    '<button id="copy-invite">Copy link</button></div>';

  html += "<h2>Past days</h2>" + historyHtml(c, history);

  html += '<p class="muted small" style="margin-top:32px">' + esc(c.stake) +
    ". Total owed by " + esc(shortDate(c.endDate)) + ": " + fmt(c.totalReps) + " " + esc(c.exercise) + " each.</p>";

  var meMember = c.members.filter(function (m) { return m.isMe; })[0];
  var canPost = c.phase === "active" && meMember && !meMember.out;
  if (canPost) {
    html += '<div class="sticky-action"><div class="inner">' +
      '<button class="primary" id="record-btn">' +
      (meMember.postedToday ? "Replace today's video" : "Record today's video") + "</button>" +
      '<button id="choose-btn">Choose</button></div></div>' +
      '<input type="file" id="record-input" accept="video/*" capture="environment" hidden>' +
      '<input type="file" id="choose-input" accept="video/*" hidden>';
  }

  app.innerHTML = html;
  wireTopbar();

  if (c.phase === "active") {
    var deadline = Date.now() + c.msToMidnight;
    var tick = function () {
      var el = document.getElementById("countdown");
      if (!el) return;
      var ms = Math.max(0, deadline - Date.now());
      var h = Math.floor(ms / 3600000);
      var min = Math.floor((ms % 3600000) / 60000);
      var s = Math.floor((ms % 60000) / 1000);
      el.textContent = h + "h " + min + "m " + s + "s";
    };
    tick();
    countdownTimer = setInterval(tick, 1000);
  }

  if (c.nudgesForMe.length) {
    api("/api/challenges/" + c.id + "/nudges/seen", { method: "POST", json: {} }).catch(function () {});
  }

  app.querySelectorAll("[data-nudge]").forEach(function (btn) {
    btn.onclick = function () {
      btn.disabled = true;
      api("/api/challenges/" + c.id + "/nudge", { method: "POST", json: { toUserId: btn.getAttribute("data-nudge") } })
        .then(function () { btn.textContent = "Nudged"; })
        .catch(function (err) { btn.disabled = false; alert(err.message); });
    };
  });

  var copyBtn = document.getElementById("copy-invite");
  if (copyBtn) copyBtn.onclick = function () {
    var input = document.getElementById("invite-link");
    input.select();
    var done = function () { copyBtn.textContent = "Copied"; };
    if (navigator.clipboard) navigator.clipboard.writeText(input.value).then(done, function () { document.execCommand("copy"); done(); });
    else { document.execCommand("copy"); done(); }
  };

  var restForm = document.getElementById("restaurant-form");
  if (restForm) restForm.onsubmit = function (e) {
    e.preventDefault();
    api("/api/challenges/" + c.id + "/restaurant", { method: "POST",
      json: { restaurant: document.getElementById("restaurant").value } })
      .then(function () { renderChallenge(c.id); })
      .catch(function (err) { alert(err.message); });
  };

  var rematch = document.getElementById("rematch");
  if (rematch) rematch.onclick = function () {
    rematch.disabled = true;
    api("/api/challenges/" + c.id + "/rematch", { method: "POST", json: {} })
      .then(function (r) { location.href = "/c/" + r.id; })
      .catch(function (err) { rematch.disabled = false; alert(err.message); });
  };

  if (canPost) {
    var recordInput = document.getElementById("record-input");
    var chooseInput = document.getElementById("choose-input");
    document.getElementById("record-btn").onclick = function () { recordInput.click(); };
    document.getElementById("choose-btn").onclick = function () { chooseInput.click(); };
    [recordInput, chooseInput].forEach(function (input) {
      input.onchange = function () {
        if (input.files && input.files[0]) openUploadSheet(c, input.files[0]);
        input.value = "";
      };
    });
  }

  app.querySelectorAll("details.history-day").forEach(function (d) {
    d.addEventListener("toggle", function () {
      if (!d.open) return;
      d.querySelectorAll("video[data-src]").forEach(function (v) {
        v.src = v.getAttribute("data-src");
        v.removeAttribute("data-src");
      });
    });
  });
}

function historyHtml(c, history) {
  if (!history.days.length) {
    return '<p class="muted">Nothing yet. The first day shows up here once the challenge starts.</p>';
  }
  return history.days.map(function (day) {
    var summary = "Day " + day.dayNumber + ", " + shortDate(day.date) + ". " + day.reps + " " + c.exercise + ".";
    var rows = day.members.map(function (m) {
      var line;
      if (m.proof) line = '<span class="status-done">Posted</span>';
      else if (day.date === c.today) line = '<span class="status-waiting">Not yet</span>';
      else line = '<span class="status-out">Missed</span>';
      var video = m.proof
        ? '<video class="proof" controls preload="none" playsinline data-src="/api/proofs/' + m.proof.id + '/video"></video>' +
          (m.proof.note ? '<p class="small" style="margin-top:8px">' + esc(m.proof.note) + "</p>" : "")
        : "";
      return '<div class="history-member"><strong>' + esc(m.name) + "</strong> " + line + video + "</div>";
    }).join("");
    return '<details class="history-day"><summary>' + esc(summary) + "</summary>" + rows + "</details>";
  }).join("");
}

// ---------- upload ----------
function openUploadSheet(c, file) {
  var maxMb = 20;
  var tooBig = file.size > maxMb * 1024 * 1024;
  var url = URL.createObjectURL(file);
  overlay.innerHTML =
    '<div class="sheet" role="dialog" aria-modal="true" aria-label="Post today video">' +
    '<div class="sheet-body">' +
    "<h2 style=\\"margin-top:0\\">Today: " + c.repsToday + " " + esc(c.exercise) + "</h2>" +
    '<video class="proof" controls playsinline src="' + url + '"></video>' +
    (tooBig
      ? '<p class="error-text" style="margin-top:12px">This video is ' + (file.size / 1048576).toFixed(1) +
        "MB. The limit is " + maxMb + "MB. Record a shorter one or lower the camera quality and try again.</p>"
      : '<p class="muted small" style="margin-top:12px">Videos up to ' + maxMb + "MB. This one is " +
        (file.size / 1048576).toFixed(1) + "MB.</p>") +
    '<label for="proof-note">Note for your friend (optional)</label>' +
    '<input type="text" id="proof-note" maxlength="140" placeholder="For example: last ten nearly killed me">' +
    '<div id="upload-progress" style="margin-top:16px"></div>' +
    '<p class="error-text" id="upload-error"></p>' +
    '<div class="row" style="margin-top:16px"><button id="upload-cancel">Cancel</button>' +
    '<button class="primary grow" id="upload-go" ' + (tooBig ? "disabled" : "") + ">Post video</button></div>" +
    "</div></div>";
  document.getElementById("upload-cancel").onclick = closeSheet;
  document.getElementById("upload-go").onclick = function () {
    var go = document.getElementById("upload-go");
    go.disabled = true;
    go.textContent = "Posting...";
    var form = new FormData();
    form.append("video", file);
    form.append("note", document.getElementById("proof-note").value);
    var xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/challenges/" + c.id + "/proof");
    xhr.setRequestHeader("x-csrf-token", csrf());
    xhr.upload.onprogress = function (e) {
      if (e.lengthComputable) {
        document.getElementById("upload-progress").innerHTML =
          '<progress value="' + e.loaded + '" max="' + e.total + '"></progress>' +
          '<p class="muted small">Uploading, ' + Math.round(e.loaded / e.total * 100) + "%</p>";
      }
    };
    xhr.onload = function () {
      if (xhr.status >= 200 && xhr.status < 300) {
        closeSheet();
        renderChallenge(c.id);
      } else {
        var msg = "Upload failed. Try again.";
        try { msg = JSON.parse(xhr.responseText).error || msg; } catch (e) {}
        document.getElementById("upload-error").textContent = msg;
        go.disabled = false;
        go.textContent = "Post video";
      }
    };
    xhr.onerror = function () {
      document.getElementById("upload-error").textContent = "Upload failed. Check your connection and try again.";
      go.disabled = false;
      go.textContent = "Post video";
    };
    xhr.send(form);
  };
}
function closeSheet() { overlay.innerHTML = ""; }

// ---------- router ----------
function route() {
  var path = location.pathname;
  api("/api/me").then(function (data) {
    me = data;
    var joinMatch = path.match(/^\\/join\\/([A-Za-z0-9]+)$/);
    var challengeMatch = path.match(/^\\/c\\/([A-Za-z0-9-]+)$/);
    if (joinMatch) { renderJoin(joinMatch[1].toUpperCase()); return; }
    if (!me.user) { renderSignedOut(null); return; }
    if (path === "/new") renderCreate();
    else if (challengeMatch) renderChallenge(challengeMatch[1]);
    else renderHome();
  }).catch(showError);
}
route();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(function () {});
</script>
</body>
</html>`;

export const PRIVACY_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Privacy - One More</title>
<meta name="description" content="What One More stores, who can see your videos, and how to ask for your data to be deleted.">
<meta name="theme-color" content="#101013">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<style>
  body { background:#101013; color:#f4f1ea; font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif; font-size:16px; line-height:1.55; margin:0; }
  main { max-width:560px; margin:0 auto; padding:24px 20px 64px; }
  h1 { font-size:28px; margin:0 0 8px; }
  h2 { font-size:19px; margin:28px 0 8px; }
  p, li { margin:0 0 10px; }
  .muted { color:#a7a29a; }
  a { color:#ff6b35; }
  .wordmark { font-weight:800; font-size:20px; color:#f4f1ea; text-decoration:none; display:inline-block; margin-bottom:20px; }
  .wordmark span { color:#ff6b35; }
</style>
</head>
<body>
<main>
<a class="wordmark" href="/">One <span>More</span></a>
<h1>Privacy</h1>
<p class="muted">Last updated 28 December 2026.</p>
<p>One More is a small challenge app for you and your friend. You sign in with Google, start a challenge together, and post a short video every day as proof you did the day's push-ups. This page says what the app stores and who can see it.</p>

<h2>What we store</h2>
<ul>
<li>From Google sign-in: your name, email address, and profile photo. We do not get your Google password.</li>
<li>Your challenges: the name, exercise, start date, stake, timezone, and who joined.</li>
<li>Your daily proof videos, plus any note you write with them.</li>
<li>Nudges you send or receive inside a challenge.</li>
<li>A session cookie so you stay signed in. It is only used for sign-in.</li>
</ul>

<h2>Who can see your videos</h2>
<p>Only people in the same challenge can watch your proof videos. Someone who is not in the challenge cannot open them, even with a direct link. Your name and profile photo are shown to the other people in your challenge.</p>

<h2>What we do not do</h2>
<p>There are no ads. We do not sell your data. We do not use your videos for anything except showing them to your challenge members as proof.</p>

<h2>Where the data lives</h2>
<p>The app runs on Cloudflare. Account and challenge records are stored in a Cloudflare database, and videos are stored in Cloudflare storage.</p>

<h2>Deleting your data</h2>
<p>Email <a href="mailto:fawazsibrahim@gmail.com">fawazsibrahim@gmail.com</a> from the address you signed in with and ask for your account and videos to be deleted. We will delete them and confirm by reply.</p>

<h2>Questions</h2>
<p>For anything about this page or your data, email <a href="mailto:fawazsibrahim@gmail.com">fawazsibrahim@gmail.com</a>.</p>
</main>
</body>
</html>`;
