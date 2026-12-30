// The whole frontend: one HTML document, vanilla JS, no build step.
// The Worker serves this for every non-API page route. Views switch
// client-side on hash routes: #/home #/friends #/record #/history
// #/profile #/challenge/:id. /join/CODE shows the invite preview.

export const MANIFEST = JSON.stringify({
  name: "One More",
  short_name: "One More",
  description: "Keep a streak with your friends. Any challenge, a short clip every day. Ten seconds is enough.",
  start_url: "/",
  display: "standalone",
  background_color: "#FFF6E9",
  theme_color: "#FF8A1E",
  icons: [
    { src: "/icon-192.png", sizes: "192x192", type: "image/png" },
    { src: "/icon-512.png", sizes: "512x512", type: "image/png" },
    { src: "/icon.svg", sizes: "any", type: "image/svg+xml" },
  ],
});

export const ICON_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#FF7A1A"/><stop offset="1" stop-color="#FFC21C"/></linearGradient>
<clipPath id="c"><rect width="512" height="512" rx="118"/></clipPath></defs>
<g clip-path="url(#c)"><rect width="512" height="512" fill="url(#g)"/>
<path d="M256 18c26 44 64 62 64 104 0 30-28 52-64 52s-64-22-64-52c0-20 10-34 22-48 4 16 12 26 24 32-6-34 2-64 18-88z" fill="#E8590C"/>
<ellipse cx="168" cy="252" rx="40" ry="58" fill="#2B1A0E"/>
<path d="M402 196 312 262l92 8" fill="none" stroke="#2B1A0E" stroke-width="42" stroke-linecap="round" stroke-linejoin="round"/>
<path d="M128 356c44 58 112 88 184 76 58-10 104-46 128-96" fill="none" stroke="#2B1A0E" stroke-width="44" stroke-linecap="round"/>
<circle cx="112" cy="330" r="24" fill="#FF8FA3" opacity=".75"/><circle cx="408" cy="330" r="24" fill="#FF8FA3" opacity=".75"/></g></svg>`;

export const SERVICE_WORKER = `
const CACHE = "one-more-v10";
const SHELL = ["/", "/icon.svg", "/icon-192.png", "/icon-512.png", "/manifest.webmanifest"];
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(SHELL)).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => clients.claim())
  );
});
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  // Never cache API, auth, or video. Private data lives in the per-user
  // client cache, cleared on sign out.
  if (e.request.method !== "GET" || url.origin !== self.location.origin
    || url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/")
    || url.pathname === "/reset") return;
  const isStatic = /\.(png|svg|webmanifest)$/.test(url.pathname) || url.pathname.startsWith("/avatars/");
  if (isStatic) {
    // Cache first: icons and avatars are versioned or immutable.
    e.respondWith(caches.match(e.request).then((hit) => hit || fetch(e.request).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    })));
    return;
  }
  // Pages: network first so a new deploy is never trapped, shell
  // fallback offline.
  e.respondWith(
    fetch(e.request).then((res) => {
      if (res.ok) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(e.request, copy));
      }
      return res;
    }).catch(() => caches.match(e.request).then((hit) => hit || caches.match("/")))
  );
});

self.addEventListener("push", (e) => {
  let data = {};
  try { data = e.data ? e.data.json() : {}; } catch (err) { data = {}; }
  const title = data.title || "One More";
  const options = {
    body: data.body || "Open One More to see what is new.",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    tag: data.tag || "one-more",
    renotify: Boolean(data.tag),
    data: { url: data.url || "/#/home" }
  };
  e.waitUntil(self.registration.showNotification(title, options));
});
self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const target = (e.notification.data && e.notification.data.url) || "/#/home";
  e.waitUntil(
    clients.matchAll({ type: "window", includeUncontrolled: true }).then((list) => {
      for (const client of list) {
        const url = new URL(client.url);
        if (url.origin === self.location.origin && "focus" in client) {
          if ("navigate" in client) client.navigate(target).catch(() => {});
          return client.focus();
        }
      }
      return clients.openWindow(target);
    })
  );
});
`;

export const HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>One More</title>
<meta name="description" content="Keep a streak with your friends. Any challenge, a short clip every day. Ten seconds is enough.">
<link rel="canonical" href="https://one-more.fawazsibrahim.workers.dev/">
<meta property="og:type" content="website">
<meta property="og:site_name" content="One More">
<meta property="og:title" content="One More">
<meta property="og:description" content="Keep a streak with your friends. Any challenge, a short clip every day. Ten seconds is enough.">
<meta property="og:url" content="https://one-more.fawazsibrahim.workers.dev/">
<meta property="og:image" content="https://one-more.fawazsibrahim.workers.dev/og.png?v=20261230-1">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta property="og:image:alt" content="One More. Keep a streak with your friends.">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="One More">
<meta name="twitter:description" content="Keep a streak with your friends. Any challenge, a short clip every day. Ten seconds is enough.">
<meta name="twitter:image" content="https://one-more.fawazsibrahim.workers.dev/og.png?v=20261230-1">
<meta name="theme-color" content="#FF8A1E">
<link rel="preconnect" href="https://accounts.google.com">
<link rel="manifest" href="/manifest.webmanifest">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<link rel="apple-touch-icon" href="/icon-192.png">
<style>
  :root{
    color-scheme:light;
    --bg:#FFF6E9; --bg-2:#FFFDF8; --surface:#FFFFFF; --surface-2:#FFF0DC; --surface-3:#FFE3C2;
    --line:#EAD3B4; --line-soft:#F3E2C8;
    --text:#2B1A0E; --muted:#6B4A33; --faint:#7A5C44;
    --accent:#F76707; --accent-2:#A84302; --accent-ink:#2B1200; --accent-soft:#FFE8CC;
    --good:#1E6B2E; --good-soft:#E6F4EA; --bad:#B42318; --bad-soft:#FDECEA;
    --shadow:0 14px 34px rgba(146,64,14,.14),0 3px 10px rgba(146,64,14,.10);
    --shadow-sm:0 5px 16px rgba(146,64,14,.10);
    --r:24px; --r-sm:16px;
    --nav-h:76px;
  }
  *{box-sizing:border-box}
  html,body{margin:0;padding:0}
  body{background:var(--bg);color:var(--text);font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.45;-webkit-font-smoothing:antialiased}
  button{font:inherit;color:inherit;background:none;border:none;cursor:pointer;padding:0}
  a{color:var(--accent-2);text-decoration:none}
  a:hover{text-decoration:underline}
  :focus-visible{outline:2px solid var(--accent);outline-offset:2px;border-radius:6px}
  h1{font-size:28px;line-height:1.15;margin:0;font-weight:800;letter-spacing:-.01em}
  h2{font-size:19px;margin:0;font-weight:750}
  h3{font-size:16px;margin:0;font-weight:700}
  p{margin:0}
  .muted{color:var(--muted)} .faint{color:var(--faint)} .small{font-size:13.5px} .tiny{font-size:12.5px}
  .row{display:flex;align-items:center;gap:12px} .grow{flex:1;min-width:0}
  .stack{display:flex;flex-direction:column;gap:16px}
  svg.ic{width:22px;height:22px;flex:none;stroke:currentColor;fill:none;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
  svg.ic.sm{width:18px;height:18px} svg.ic.lg{width:28px;height:28px}

  /* ---------- shell ---------- */
  .shell{min-height:100dvh}
  .topbar{position:sticky;top:0;z-index:30;display:flex;align-items:center;gap:12px;padding:12px 18px;padding-top:calc(12px + env(safe-area-inset-top));background:rgba(23,18,16,.92);backdrop-filter:blur(10px);border-bottom:1px solid var(--line-soft)}
  .logo{display:flex;align-items:center;gap:9px;font-weight:850;font-size:19px;color:var(--text)}
  .logo:hover{text-decoration:none}
  .logo-mark{width:34px;height:34px;border-radius:10px;background:var(--surface-2);border:1px solid var(--line);display:flex;align-items:center;justify-content:center;color:var(--accent)}
  .logo-mark svg{width:20px;height:20px;fill:var(--accent);stroke:none}
  .streak-pill{margin-left:auto;display:flex;align-items:center;gap:6px;background:var(--accent-soft);border:1px solid rgba(255,107,44,.35);color:var(--accent-2);font-weight:800;padding:6px 12px;border-radius:999px;font-size:15px}
  .streak-pill svg{width:17px;height:17px;fill:var(--accent);stroke:none}
  .content{max-width:720px;margin:0 auto;padding:20px 18px calc(var(--nav-h) + 44px + env(safe-area-inset-bottom))}
  .sidebar{display:none}
  .bottomnav{position:fixed;left:0;right:0;bottom:0;z-index:40;display:flex;background:var(--bg-2);border-top:1px solid var(--line);box-shadow:0 -8px 24px rgba(0,0,0,.35);padding:6px 8px calc(6px + env(safe-area-inset-bottom))}
  .bottomnav a{flex:1;display:flex;flex-direction:column;align-items:center;gap:2px;color:var(--faint);font-size:11.5px;font-weight:650;padding:6px 0 4px;border-radius:12px;min-height:52px;justify-content:center}
  .bottomnav a:hover{text-decoration:none}
  .bottomnav a.active{color:var(--accent-2)}
  .bottomnav a.active .nav-ic{background:var(--accent-soft)}
  .nav-ic{display:flex;align-items:center;justify-content:center;width:46px;height:28px;border-radius:999px}
  .bottomnav a.record{color:var(--muted)}
  .record-btn{width:56px;height:56px;border-radius:50%;background:var(--accent);color:var(--accent-ink);display:flex;align-items:center;justify-content:center;margin-top:-26px;box-shadow:0 8px 22px rgba(255,107,44,.45);border:4px solid var(--bg)}
  .record-btn svg{width:26px;height:26px;stroke-width:2.2}
  .bottomnav a.record.active{color:var(--accent-2)}
  .bottomnav a.record.active .record-btn{background:var(--accent-2)}
  @media(min-width:1024px){
    .topbar{display:none}
    .bottomnav{display:none}
    .shell{display:flex}
    .sidebar{display:flex;flex-direction:column;gap:6px;width:248px;flex:none;position:sticky;top:0;height:100dvh;padding:26px 18px;border-right:1px solid var(--line-soft);background:var(--bg-2)}
    .sidebar .logo{margin:0 6px 26px;font-size:21px}
    .sidebar a.navlink{display:flex;align-items:center;gap:13px;padding:12px 14px;border-radius:14px;color:var(--muted);font-weight:650;font-size:16px}
    .sidebar a.navlink:hover{text-decoration:none;background:var(--surface);color:var(--text)}
    .sidebar a.navlink.active{background:var(--accent-soft);color:var(--accent-2)}
    .sidebar .side-foot{margin-top:auto}
    .sidebar a.navlink.record-link{background:var(--accent);color:var(--accent-ink);justify-content:center;margin-top:14px;padding:14px;border-radius:14px;font-weight:800}
    .sidebar a.navlink.record-link:hover,.sidebar a.navlink.record-link.active{background:var(--accent-2);color:var(--accent-ink)}
    .content{flex:1;padding:34px 36px 70px}
    .home-grid{display:grid;grid-template-columns:minmax(0,720px);gap:28px;justify-content:center}
  }
  @media(min-width:1360px){
    .home-grid{grid-template-columns:minmax(0,720px) 300px}
    .rail{display:flex !important}
    .home-main>.streak-card{display:none}
  }
  .rail{display:none;flex-direction:column;gap:16px;position:sticky;top:34px;align-self:start}

  /* ---------- cards and controls ---------- */
  .card{background:var(--surface);border:1px solid var(--line-soft);border-radius:var(--r);box-shadow:var(--shadow-sm);padding:20px}
  .card.flat{box-shadow:none}
  .btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;font-weight:750;border-radius:14px;padding:13px 20px;background:var(--surface-2);border:1px solid var(--line);color:var(--text);font-size:15.5px;min-height:50px}
  .btn:hover{background:var(--surface-3);text-decoration:none}
  .btn.primary{background:var(--accent);border-color:var(--accent);color:var(--accent-ink)}
  .btn.primary:hover{background:var(--accent-2)}
  .btn.secondary{background:transparent;border-color:var(--line);color:var(--muted)}
  .btn.secondary:hover{background:var(--surface-2);color:var(--text)}
  .btn.good{background:var(--good);border-color:var(--good);color:#0d2412}
  .btn.block{display:flex;width:100%}
  .btn.big{padding:16px 22px;font-size:17px;border-radius:16px}
  .btn.small-btn{min-height:40px;padding:8px 14px;font-size:14px;border-radius:11px}
  .btn:disabled{opacity:.45;cursor:default}
  .btn.danger{color:var(--bad)}
  .switch{position:relative;width:58px;height:34px;flex:none;border-radius:999px;background:var(--surface-3);border:1.5px solid var(--line);transition:background-color var(--dur-quick,150ms)}
  .switch::after{content:"";position:absolute;top:3px;left:3px;width:26px;height:26px;border-radius:50%;background:#fff;box-shadow:var(--shadow-sm);transition:transform var(--dur-quick,150ms)}
  .switch[aria-checked="true"]{background:var(--accent);border-color:var(--accent)}
  .switch[aria-checked="true"]::after{transform:translateX(24px)}
  .switch:disabled{opacity:.45;cursor:default}
  .icon-btn{display:inline-flex;align-items:center;justify-content:center;width:42px;height:42px;border-radius:12px;background:var(--surface-2);border:1px solid var(--line);color:var(--muted);flex:none}
  .icon-btn:hover{color:var(--text)}
  .chip{display:inline-flex;align-items:center;gap:6px;white-space:nowrap;padding:5px 11px;border-radius:999px;font-size:13px;font-weight:700;background:var(--surface-2);border:1px solid var(--line);color:var(--muted)}
  .chip.done{background:var(--good-soft);border-color:rgba(92,196,111,.4);color:var(--good)}
  .chip.warn{background:var(--accent-soft);border-color:rgba(255,107,44,.4);color:var(--accent-2)}
  label.field{display:block;font-weight:700;font-size:14.5px;margin:0 0 7px}
  .input,select.input,textarea.input{width:100%;font:inherit;color:var(--text);background:var(--bg-2);border:1px solid var(--line);border-radius:13px;padding:13px 14px;font-size:16px}
  .input::placeholder{color:var(--faint)}
  .input:focus{outline:2px solid var(--accent);outline-offset:0;border-color:var(--accent)}
  .input.invalid{border-color:var(--bad)}
  .field-err{color:var(--bad);font-size:13.5px;margin-top:6px;font-weight:600}
  .form-err{background:var(--bad-soft);border:1px solid rgba(240,112,95,.45);color:#ffb4a6;border-radius:13px;padding:12px 14px;font-size:14.5px;font-weight:600}
  .avatar{width:44px;height:44px;border-radius:50%;object-fit:cover;flex:none;background:var(--surface-3)}
  .avatar.lg{width:84px;height:84px;font-size:32px}
  .avatar.sm{width:34px;height:34px;font-size:14px}
  .avatar-fallback{display:flex;align-items:center;justify-content:center;font-weight:800;color:#fff;border:1px solid var(--line)}
  .section-head{display:flex;align-items:center;justify-content:space-between;gap:12px;margin:6px 2px -4px}
  .empty{text-align:center;padding:34px 22px}
  .empty .empty-ic{width:64px;height:64px;border-radius:20px;background:var(--surface-2);border:1px solid var(--line);display:flex;align-items:center;justify-content:center;margin:0 auto 16px;color:var(--accent)}
  .empty .empty-ic svg{width:30px;height:30px}
  .error-box{text-align:center;padding:40px 22px}
  .divider{display:flex;align-items:center;gap:14px;color:var(--faint);font-size:13.5px;font-weight:650;margin:20px 0}
  .divider:before,.divider:after{content:"";flex:1;border-top:1px solid var(--line)}
  .seg{display:flex;background:var(--bg-2);border:1px solid var(--line);border-radius:14px;padding:4px;gap:4px}
  .seg button{flex:1;padding:10px;border-radius:10px;font-weight:750;color:var(--muted);font-size:15px}
  .seg button[aria-pressed="true"]{background:var(--surface-3);color:var(--text);box-shadow:var(--shadow-sm)}
  .pw-wrap{position:relative}
  .pw-wrap .input{padding-right:52px}
  .pw-toggle{position:absolute;right:6px;top:50%;transform:translateY(-50%);width:40px;height:40px;display:flex;align-items:center;justify-content:center;color:var(--muted);border-radius:10px}
  
/* ---------- signed out ---------- */
  .landing{max-width:1060px;margin:0 auto;padding:18px 18px 60px}
  .landing-top{display:flex;align-items:center;justify-content:space-between;padding:8px 0 26px}
  .landing-grid{display:grid;gap:26px}
  @media(min-width:900px){.landing-grid{grid-template-columns:1.15fr .85fr;align-items:start;gap:44px}.landing{padding-top:30px}}
  @media(max-width:899px){
    .landing-grid{display:flex;flex-direction:column;gap:22px}
    .hero{display:contents}
    .hero-flame{order:1;margin-bottom:0}
    .hero h1{order:2}
    .hero .lede{order:3;margin-top:0}
    .numbers{order:4;margin:0}
    .auth-card{order:5}
    .how{order:6}
  }
  .hero-flame{width:92px;height:92px;border-radius:28px;background:var(--surface);border:1px solid var(--line);box-shadow:var(--shadow);display:flex;align-items:center;justify-content:center;margin-bottom:24px}
  .hero-flame svg{width:54px;height:54px;fill:var(--accent)}
  .hero h1{font-size:clamp(36px,7vw,56px);line-height:1.06;font-weight:850}
  .hero .lede{font-size:18px;color:var(--muted);margin-top:16px;max-width:520px}
  .numbers{display:flex;gap:12px;margin:28px 0;flex-wrap:wrap}
  .number-tile{flex:1;min-width:130px;background:var(--surface);border:1px solid var(--line-soft);border-radius:18px;padding:16px;box-shadow:var(--shadow-sm)}
  .number-tile .n{font-size:30px;font-weight:850;line-height:1.1}
  .number-tile .n span{color:var(--accent-2)}
  .number-tile .t{color:var(--muted);font-size:13.5px;margin-top:4px;font-weight:600}
  .how{list-style:none;margin:0;padding:0;display:flex;flex-direction:column;gap:14px}
  .how li{display:flex;gap:14px;align-items:flex-start;font-size:16.5px}
  .how .how-ic{width:40px;height:40px;flex:none;border-radius:13px;background:var(--accent-soft);border:1px solid rgba(255,107,44,.3);color:var(--accent-2);display:flex;align-items:center;justify-content:center}
  .how .how-ic svg{width:20px;height:20px}
  .auth-card{padding:26px 24px}
  .auth-card h2{font-size:22px;margin-bottom:6px}
  .google-slot{display:flex;justify-content:center;min-height:44px}
  .google-slot iframe{color-scheme:light}
  .invite-banner{background:var(--accent-soft);border:1px solid rgba(255,107,44,.45);border-radius:var(--r);padding:18px 20px;margin-bottom:18px}
  .demo-row{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:12px}

  /* ---------- home ---------- */
  .greeting{display:flex;align-items:center;gap:14px}
  .greeting h1{font-size:26px}
  .streak-card{background:linear-gradient(150deg,var(--surface-2),var(--surface) 60%);border:1px solid var(--line);border-radius:24px;box-shadow:var(--shadow);padding:22px}
  .streak-top{display:flex;align-items:center;gap:20px}
  .streak-flame{position:relative;width:88px;height:88px;flex:none;display:flex;align-items:center;justify-content:center}
  .streak-flame svg{width:84px;height:84px;fill:var(--accent)}
  .streak-flame .count{position:absolute;bottom:8px;font-size:21px;font-weight:850;color:#fff;text-shadow:0 1px 6px rgba(0,0,0,.55)}
  .week-row{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px;margin-top:16px;width:100%}
  .week-day{display:flex;flex-direction:column;align-items:center;gap:5px;min-width:0}
  .week-day .d{font-size:11px;font-weight:750;color:var(--faint);text-transform:uppercase}
  .week-day .c{width:min(34px,100%);height:auto;aspect-ratio:1;border-radius:50%;display:flex;align-items:center;justify-content:center;background:var(--bg-2);border:1.5px solid var(--line);color:var(--faint)}
  .week-day .c svg{width:16px;height:16px;stroke-width:3}
  .week-day.done .c{background:var(--good);border-color:var(--good);color:#0d2412}
  .week-day.today .c{border-color:var(--accent);color:var(--accent-2)}
  .week-day.missed .c{color:var(--bad);border-color:rgba(240,112,95,.5)}
  .hourglass-note{display:flex;gap:9px;align-items:flex-start;margin-top:14px;background:var(--accent-soft);border:1px solid rgba(255,107,44,.35);border-radius:13px;padding:11px 13px;font-size:14px;font-weight:650;color:#ffc9a8}
  .hourglass-note svg{width:18px;height:18px;flex:none;margin-top:1px}
  .today-card{border-radius:24px;padding:24px;background:var(--surface);border:1px solid var(--line);box-shadow:var(--shadow)}
  .today-top{display:flex;gap:18px;align-items:center}
  .reps-huge{font-size:76px;line-height:.95;font-weight:850;letter-spacing:-.02em}
  .reps-huge span{color:var(--accent-2)}
  .ring-wrap{margin-left:auto;flex:none;position:relative;width:104px;height:104px}
  .ring-wrap svg{transform:rotate(-90deg)}
  .ring-label{position:absolute;inset:0;display:flex;flex-direction:column;align-items:center;justify-content:center;text-align:center}
  .ring-label .a{font-weight:850;font-size:17px;line-height:1.1}
  .ring-label .b{font-size:11px;color:var(--muted);font-weight:700}
  .countdown{display:flex;width:100%;align-items:center;gap:8px;font-weight:750;color:var(--muted);font-size:clamp(12.5px,3.6vw,14px);white-space:nowrap;overflow:hidden;text-overflow:ellipsis;margin-top:14px}
  .countdown svg{width:18px;height:18px;color:var(--accent-2);flex:none}
  .countdown .time{color:var(--text);font-variant-numeric:tabular-nums}
  .member-states{display:flex;flex-direction:column;gap:10px;margin:18px 0}
  .member-state{display:flex;align-items:center;gap:12px;background:var(--bg-2);border:1px solid var(--line-soft);border-radius:16px;padding:11px 14px}
  .member-name{font-weight:750;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .state-badge{margin-left:auto;flex:none;white-space:nowrap;display:inline-flex;align-items:center;gap:6px;font-weight:750;font-size:13.5px;color:var(--muted)}
  .state-badge.done{color:var(--good)} .state-badge.out{color:var(--bad)}
  .state-badge .dot{width:24px;height:24px;border-radius:50%;display:flex;align-items:center;justify-content:center;background:var(--surface-3);color:var(--muted)}
  .state-badge.done .dot{background:var(--good);color:#0d2412}
  .state-badge .dot svg{width:14px;height:14px;stroke-width:3}
  .nudge-banner{display:flex;gap:12px;align-items:center;background:var(--accent-soft);border:1px solid rgba(255,107,44,.4);border-radius:16px;padding:14px 16px;font-weight:650}
  .nudge-banner svg{color:var(--accent-2);flex:none}

  /* ---------- feed ---------- */
  .proof-card{overflow:hidden;padding:0}
  .proof-head{display:flex;align-items:center;gap:12px;padding:16px 18px 12px}
  .proof-head .who{font-weight:800;font-size:16px}
  .proof-head .meta{color:var(--muted);font-size:13.5px;font-weight:600}
  .reps-chip{margin-left:auto;background:var(--accent-soft);border:1px solid rgba(255,107,44,.35);color:var(--accent-2);font-weight:850;border-radius:999px;padding:6px 12px;font-size:14px;white-space:nowrap}
  .video-wrap{position:relative;background:#000}
  .video-wrap video{display:block;width:100%;max-height:520px;object-fit:contain;background:#000}
  .play-overlay{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;background:rgba(0,0,0,.18);width:100%}
  .play-overlay .play-circle{width:68px;height:68px;border-radius:50%;background:rgba(23,18,16,.78);border:1.5px solid rgba(255,255,255,.35);display:flex;align-items:center;justify-content:center;color:#fff}
  .play-overlay .play-circle svg{width:28px;height:28px;fill:#fff;stroke:none;margin-left:3px}
  .proof-foot{display:flex;align-items:center;gap:12px;padding:13px 18px 16px}
  .proof-note{color:var(--muted);font-size:14.5px;flex:1;min-width:0}
  .kudos-btn{display:inline-flex;align-items:center;gap:7px;font-weight:800;padding:9px 15px;border-radius:999px;background:var(--surface-2);border:1px solid var(--line);color:var(--muted);min-height:42px}
  .kudos-btn svg{width:19px;height:19px}
  .kudos-btn[aria-pressed="true"]{color:var(--accent-2);border-color:rgba(255,107,44,.55);background:var(--accent-soft)}
  .kudos-btn[aria-pressed="true"] svg{fill:var(--accent)}
  .challenge-row{display:flex;align-items:center;gap:14px;width:100%;text-align:left;background:var(--surface);border:1px solid var(--line-soft);border-radius:18px;padding:17px 18px;box-shadow:var(--shadow-sm);color:var(--text)}
  .challenge-row:hover{background:var(--surface-2);text-decoration:none}
  .challenge-row .name{font-weight:800;font-size:17px}
  .challenge-row .sub{color:var(--muted);font-size:14px;font-weight:600;margin-top:2px}
  .challenge-row .chev{color:var(--faint);flex:none}
  .two-actions{display:grid;grid-template-columns:1fr 1fr;gap:12px}

  /* ---------- friends / profile ---------- */
  .friend-card{display:flex;align-items:center;gap:14px}
  .friend-card>.btn{flex:none}
  .friend-card .name{font-weight:800;font-size:17px}
  .friend-card .sub{color:var(--muted);font-size:13.5px;font-weight:600;margin-top:2px}
  .invite-code-big{font-size:26px;font-weight:850;letter-spacing:3px}
  .copy-row{display:flex;gap:10px;margin-top:12px}
  .copy-row .input{font-size:14px;padding:11px 12px}
  .stat-grid{display:grid;grid-template-columns:1fr 1fr;gap:12px}
  @media(min-width:640px){.stat-grid{grid-template-columns:repeat(4,1fr)}}
  .stat-tile{min-width:0;background:var(--surface);border:1px solid var(--line-soft);border-radius:18px;padding:18px 16px;box-shadow:var(--shadow-sm)}
  .stat-tile .v{font-size:30px;font-weight:850;line-height:1.1;display:flex;align-items:center;gap:7px}
  .stat-tile .v svg{width:24px;height:24px;fill:var(--accent);stroke:none}
  .stat-tile .t{color:var(--muted);font-size:13px;font-weight:700;margin-top:4px}
  .profile-head{display:flex;flex-direction:column;align-items:center;text-align:center;gap:6px;padding:8px 0 2px}
  .name-edit{display:flex;gap:10px;align-items:center;justify-content:center;flex-wrap:wrap}

  

/* ---------- record ---------- */
  .camera-area{border:2px dashed var(--line);border-radius:24px;background:var(--bg-2);padding:36px 22px;text-align:center}
  .camera-area .cam-ic{width:84px;height:84px;border-radius:50%;background:var(--accent);color:var(--accent-ink);display:flex;align-items:center;justify-content:center;margin:0 auto 18px;box-shadow:0 10px 26px rgba(255,107,44,.4)}
  .camera-area .cam-ic svg{width:38px;height:38px;stroke-width:2.1}
  .preview-video{width:100%;max-height:480px;border-radius:18px;background:#000;display:block}
  .progress-track{height:12px;border-radius:999px;background:var(--surface-3);overflow:hidden}
  .progress-fill{height:100%;background:var(--accent);border-radius:999px;transition:width .2s ease;width:0}
  .warn-box{display:flex;gap:10px;background:var(--accent-soft);border:1px solid rgba(255,107,44,.4);border-radius:14px;padding:13px 15px;font-weight:650;font-size:14.5px;color:#ffc9a8}
  .warn-box svg{flex:none;color:var(--accent-2);width:20px;height:20px}

  /* ---------- history calendar ---------- */
  .cal-head{display:flex;align-items:center;gap:10px}
  .cal-head h2{flex:1;text-align:center}
  .cal-grid{display:grid;grid-template-columns:repeat(7,minmax(0,1fr));gap:6px;margin-top:16px;width:100%}
  .cal-dow{min-width:0;overflow:hidden;text-align:center;font-size:11.5px;font-weight:800;color:var(--faint);text-transform:uppercase;padding:4px 0}
  .cal-cell{min-width:0;padding:2px 0;aspect-ratio:1;border-radius:13px;background:var(--bg-2);border:1px solid var(--line-soft);display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1px;font-weight:750;font-size:14.5px;color:var(--muted);position:relative;min-height:48px}
  .cal-cell svg{width:15px;height:15px;stroke-width:3}
  .cal-cell.blank{background:none;border:none}
  .cal-cell.done{background:var(--good-soft);border-color:rgba(92,196,111,.45);color:var(--text)}
  .cal-cell.done svg{color:var(--good)}
  .cal-cell.partial{background:var(--accent-soft);border-color:rgba(255,107,44,.45);color:var(--text)}
  .cal-cell.partial svg{color:var(--accent-2)}
  .cal-cell.missed{color:var(--faint)}
  .cal-cell.missed svg{color:var(--bad)}
  .cal-cell.future{opacity:.45}
  .cal-cell.today{box-shadow:inset 0 0 0 2px var(--accent)}
  button.cal-cell:hover{border-color:var(--accent)}
  .cal-legend{display:flex;gap:16px;flex-wrap:wrap;margin-top:16px;color:var(--muted);font-size:13px;font-weight:650}
  .cal-legend span{display:inline-flex;align-items:center;gap:6px}
  .cal-legend svg{width:14px;height:14px;stroke-width:3}
  @media(max-width:640px){
    .cal-grid{gap:4px}
    .cal-dow{font-size:10.5px}
    .cal-cell{font-size:13px;border-radius:10px;min-height:42px}
    .cal-cell svg{width:12px;height:12px}
    .stat-tile{padding:14px 12px}
    .stat-tile .v{font-size:24px}
  }

  /* ---------- sheets, toasts, skeletons ---------- */
  .sheet-backdrop{position:fixed;inset:0;background:rgba(8,5,3,.72);z-index:60;display:flex;align-items:flex-end;justify-content:center}
  .sheet{background:var(--bg-2);border:1px solid var(--line);border-bottom:none;border-radius:26px 26px 0 0;width:100%;max-width:620px;max-height:92dvh;overflow-y:auto;padding:14px 22px calc(24px + env(safe-area-inset-bottom));box-shadow:var(--shadow)}
  .sheet-grab{width:44px;height:5px;border-radius:999px;background:var(--surface-3);margin:0 auto 16px}
  .sheet-head{display:flex;align-items:center;gap:12px;margin-bottom:6px}
  .sheet-head h2{flex:1;font-size:21px}
  @media(min-width:760px){.sheet-backdrop{align-items:center;padding:24px}.sheet{border-radius:26px;border-bottom:1px solid var(--line)}}
  .form-grid{display:grid;gap:16px;margin-top:14px}
  .form-2{display:grid;grid-template-columns:1fr 1fr;gap:14px}
  #toasts{position:fixed;left:0;right:0;bottom:calc(var(--nav-h) + 18px + env(safe-area-inset-bottom));z-index:80;display:flex;flex-direction:column;align-items:center;gap:8px;pointer-events:none;padding:0 18px}
  @media(min-width:1024px){#toasts{bottom:28px}}
  .toast{background:var(--surface-3);border:1px solid var(--line);color:var(--text);font-weight:700;border-radius:14px;padding:13px 18px;box-shadow:var(--shadow);display:flex;gap:9px;align-items:center;max-width:520px}
  .toast svg{color:var(--good);width:19px;height:19px;flex:none}
  .toast.bad svg{color:var(--bad)}
  .sk{border-radius:16px;background:linear-gradient(100deg,var(--surface) 40%,var(--surface-2) 50%,var(--surface) 60%);background-size:200% 100%;animation:shimmer 1.4s infinite}
  @keyframes shimmer{from{background-position:120% 0}to{background-position:-80% 0}}
  .sk-line{height:16px;border-radius:8px}
  .sk-circle{border-radius:50%}
  @media(prefers-reduced-motion:reduce){
    .sk{animation:none}
    .progress-fill{transition:none}
    *{scroll-behavior:auto !important}
  }
  .winner-card{text-align:center;padding:30px 22px}
  .winner-card .trophy{width:76px;height:76px;border-radius:24px;background:var(--accent-soft);border:1px solid rgba(255,107,44,.4);color:var(--accent-2);display:flex;align-items:center;justify-content:center;margin:0 auto 16px}
  .winner-card .trophy svg{width:38px;height:38px}
  /* ---------- v3 profile, invite, presets ---------- */
  .avatar-wrap{position:relative;display:inline-flex;flex:none}
  .avatar-edit{position:absolute;right:-2px;bottom:-2px;width:34px;height:34px;border-radius:50%;background:var(--accent);color:var(--accent-ink);display:flex;align-items:center;justify-content:center;border:3px solid var(--bg);box-shadow:var(--shadow-sm)}
  .avatar-edit svg{width:16px;height:16px;stroke-width:2.4}
  .username-line{color:var(--accent-2);font-weight:750}
  .bio-line{color:var(--muted);max-width:440px;text-align:center}
  .invite-card{background:linear-gradient(150deg,var(--surface-2),var(--surface) 65%);border:1px solid var(--line);border-radius:24px;box-shadow:var(--shadow);padding:22px}
  .share-row{display:grid;grid-template-columns:1fr 1fr 1fr;gap:10px;margin-top:12px}
  @media(max-width:520px){.share-row{grid-template-columns:1fr 1fr}.share-row .btn:last-child{grid-column:1/-1}}
  .preset-grid{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin-top:16px}
  @media(max-width:520px){.preset-grid{grid-template-columns:repeat(2,1fr)}}
  .preset{display:flex;flex-direction:column;align-items:center;gap:9px;padding:18px 8px;border-radius:18px;background:var(--surface);border:1.5px solid var(--line-soft);color:var(--text);font-weight:750;font-size:14.5px;min-height:96px;justify-content:center}
  .preset .preset-ic{width:46px;height:46px;border-radius:15px;background:var(--accent-soft);border:1px solid rgba(255,107,44,.3);color:var(--accent-2);display:flex;align-items:center;justify-content:center}
  .preset .preset-ic svg{width:24px;height:24px}
  .preset:hover{border-color:var(--accent)}
  .preset[aria-pressed="true"]{border-color:var(--accent);background:var(--accent-soft)}
  .step-note{color:var(--faint);font-size:13px;font-weight:750;margin-top:4px}
  .invite-person{display:flex;flex-direction:column;align-items:center;text-align:center;gap:5px}
  .invite-stats{display:flex;gap:12px;justify-content:center;margin:16px 0 4px;flex-wrap:wrap}
  .invite-stat{background:var(--bg-2);border:1px solid var(--line-soft);border-radius:16px;padding:12px 18px;min-width:118px}
  .invite-stat .v{font-size:24px;font-weight:850;display:flex;align-items:center;justify-content:center;gap:6px}
  .invite-stat .v svg{width:21px;height:21px;fill:var(--accent);stroke:none}
  .invite-stat .t{color:var(--muted);font-size:12.5px;font-weight:700;margin-top:2px}
  .photo-preview{width:112px;height:112px;border-radius:50%;object-fit:cover;border:2px solid var(--line);background:var(--surface-3)}
  .username-wrap{position:relative}
  .username-wrap .at{position:absolute;left:14px;top:50%;transform:translateY(-50%);color:var(--faint);font-weight:800}
  .username-wrap .input{padding-left:34px}
  .field-ok{color:var(--good);font-size:13.5px;margin-top:6px;font-weight:700}
  .code-input{text-align:center;font-size:26px;font-weight:850;letter-spacing:10px;padding-left:24px}
  .forgot-link{color:var(--accent-2);font-weight:750;font-size:15px;min-height:44px;display:inline-flex;align-items:center;padding:0 4px}
  .forgot-link:hover{text-decoration:underline}
  .friend-actions{display:flex;flex-direction:column;gap:8px;flex:none}
  @media(max-width:520px){.friend-card{align-items:flex-start}.friend-actions .btn{padding:8px 11px}}

  /* ---------- v4 cream, colour, phone-first ---------- */
  body{background:linear-gradient(180deg,#FFE8CC 0,#FFF6E9 340px,#FFF6E9 100%)}
  .logo-svg{width:100%;height:100%;display:block;border-radius:22%}
  .logo-mark{width:40px;height:40px;border-radius:12px;background:none;border:none;overflow:hidden;box-shadow:var(--shadow-sm)}
  .logo-mark svg{width:100%;height:100%;fill:none}
  .mascot{display:inline-flex}.mascot svg{width:100%;height:auto;display:block}
  .topbar{background:rgba(255,246,233,.94);border-bottom:1px solid var(--line-soft)}
  .streak-pill{background:#FFF;border:1.5px solid #FFD8A8;color:var(--accent-2);min-height:44px}
  .streak-pill svg{fill:var(--accent)}
  .content{padding:16px 16px calc(var(--nav-h) + 56px + env(safe-area-inset-bottom))}
  .bottomnav{left:12px;right:12px;bottom:calc(10px + env(safe-area-inset-bottom));border:1.5px solid var(--line-soft);border-radius:30px;background:rgba(255,255,255,.97);box-shadow:0 16px 38px rgba(146,64,14,.20);padding:8px 8px}
  .bottomnav a{color:var(--muted);font-size:12px;min-height:56px;border-radius:22px}
  .bottomnav a.active{color:var(--accent-2);font-weight:850}
  .bottomnav a.active .nav-ic{background:var(--accent-soft);box-shadow:inset 0 0 0 1.5px #FFD8A8}
  .nav-ic{width:50px;height:30px}
  .record-btn{width:62px;height:62px;margin-top:-34px;background:linear-gradient(145deg,#FF7A1A,#FFC21C);color:var(--accent-ink);border:5px solid #FFF6E9;box-shadow:0 12px 26px rgba(232,89,12,.42)}
  .bottomnav a.record.active .record-btn{background:linear-gradient(145deg,#FF922B,#FFD43B)}
  .card,.today-card,.streak-card,.invite-card{background:var(--surface);border:1.5px solid var(--line-soft);border-radius:26px}
  .btn{background:#FFF;border:1.5px solid var(--line);color:var(--text);min-height:50px;border-radius:16px}
  .btn:hover{background:var(--surface-2)}
  .btn.primary{background:linear-gradient(135deg,#FF7A1A,#FF922B);border-color:#E8590C;color:var(--accent-ink)}
  .btn.primary:hover{background:linear-gradient(135deg,#FF922B,#FFA94D)}
  .btn.good{background:#2F9E44;border-color:#2F9E44;color:#FFF}
  .btn.small-btn{min-height:44px}
  .icon-btn{width:44px;height:44px;background:#FFF;border:1.5px solid var(--line);color:var(--muted);border-radius:14px}
  .chip{background:var(--surface-2);border:1.5px solid var(--line-soft);color:var(--muted)}
  .chip.done{background:var(--good-soft);border-color:#B2DFBC;color:var(--good)}
  .chip.warn{background:var(--accent-soft);border-color:#FFD8A8;color:var(--accent-2)}
  .input,select.input,textarea.input{background:#FFFDF8;border:1.5px solid var(--line);color:var(--text);min-height:52px;border-radius:15px}
  .input::placeholder{color:var(--faint)}
  .input:focus{outline:3px solid #FFB25E;border-color:var(--accent-2)}
  .field-err{color:var(--bad);font-size:14px}
  .form-err{background:var(--bad-soft);border:1.5px solid #F3B8B2;color:#7A1F16}
  .seg{background:var(--surface-2);border:1.5px solid var(--line-soft)}
  .seg button{min-height:48px;color:var(--muted)}
  .seg button[aria-pressed="true"]{background:#FFF;color:var(--text);box-shadow:var(--shadow-sm);font-weight:850}
  .pw-toggle{width:44px;height:44px}
  .avatar-fallback{border:2px solid #FFF}
  .empty .empty-ic{width:auto;height:auto;background:none;border:none}
  .empty .empty-ic .mascot{width:120px}
  .hourglass-note,.warn-box,.nudge-banner{background:#FFF3BF;border:1.5px solid #F1D36B;color:#5C4300}
  .hourglass-note svg,.warn-box svg,.nudge-banner svg{color:#8A5A00}
  .member-state{background:var(--bg-2);border:1.5px solid var(--line-soft);border-radius:18px}
  .state-badge.done .dot{background:#2F9E44;color:#FFF}
  .week-day .c{background:var(--surface-2);border:1.5px solid var(--line)}
  .week-day.done .c{background:#2F9E44;border-color:#2F9E44;color:#FFF}
  .week-day.today .c{border-color:var(--accent-2);color:var(--accent-2)}
  .streak-flame svg{fill:var(--accent)}
  .reps-chip{background:var(--type-soft,var(--accent-soft));border:1.5px solid var(--type-soft,#FFD8A8);color:var(--type-ink,var(--accent-2))}
  .kudos-btn{background:#FFF;border:1.5px solid var(--line);color:var(--muted);min-height:44px}
  .kudos-btn[aria-pressed="true"]{color:var(--accent-2);border-color:#FFB25E;background:var(--accent-soft)}
  .challenge-row{background:#FFF;border:1.5px solid var(--line-soft);border-radius:22px;min-height:76px}
  .challenge-row:hover{background:var(--type-soft,#FFF0DC)}
  .challenge-row .type-ic{width:48px;height:48px;flex:none;border-radius:16px;background:var(--type-soft,var(--accent-soft));color:var(--type-ink,var(--accent-2));display:flex;align-items:center;justify-content:center}
  .dot-grid{display:grid;grid-template-columns:repeat(7,7px);gap:4px;flex:none}
  .dot-grid .dot{width:7px;height:7px;border-radius:50%;background:var(--line-soft)}
  .dot-grid .dot.on{background:var(--type,var(--accent))}
  @media(max-width:430px){.dot-grid{display:none}}
  .tick-bar{display:flex;gap:4px;margin-top:14px}
  .tick-bar .tick{flex:1;height:16px;border-radius:5px;background:var(--surface-2);border:1px solid var(--line-soft)}
  .tick-bar .tick.on{background:linear-gradient(180deg,#FF922B,#F76707);border-color:#E8590C}
  .home-hero{background:linear-gradient(150deg,#FF7A1A,#FF922B 55%,#FFC21C);border-radius:30px;padding:24px 22px;color:var(--accent-ink);box-shadow:0 18px 38px rgba(232,89,12,.28);position:relative;overflow:hidden}
  .home-hero:after{content:"";position:absolute;right:-44px;top:-44px;width:150px;height:150px;border-radius:50%;background:rgba(255,255,255,.20)}
  .home-hero .greeting{position:relative;z-index:1}
  .home-hero h1{color:var(--accent-ink)}
  .home-hero .muted{color:#5C2E05;font-weight:650}
  .home-hero .avatar{border:3px solid rgba(255,255,255,.85)}
  .friends-strip{display:flex;gap:16px;overflow-x:auto;padding:4px 2px 8px;scrollbar-width:none}
  .friends-strip::-webkit-scrollbar{display:none}
  .friend-bubble{flex:none;width:82px;text-align:center;color:var(--text)}
  .friend-bubble:hover{text-decoration:none}
  .friend-bubble .ring{display:flex;padding:3px;border-radius:50%;background:conic-gradient(from 210deg,var(--type,#F76707),#FFC21C,var(--type,#F76707));width:66px;height:66px;margin:0 auto}
  .friend-bubble .ring .avatar{width:100%;height:100%;border:3px solid #FFF}
  .friend-bubble .fname{display:block;font-weight:800;font-size:13.5px;margin-top:7px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .friend-bubble .fstatus{display:block;font-size:12px;color:var(--muted);font-weight:650;line-height:1.3}
  .friend-bubble .fstatus.done{color:var(--good)}
  .landing{padding:14px 16px 56px}
  .hero-band{background:linear-gradient(155deg,#FF7A1A,#FF922B 55%,#FFC21C);border-radius:34px;padding:30px 24px;color:var(--accent-ink);box-shadow:0 20px 42px rgba(232,89,12,.26);position:relative;overflow:hidden}
  .hero-band:after{content:"";position:absolute;right:-60px;bottom:-80px;width:210px;height:210px;border-radius:50%;background:rgba(255,255,255,.18)}
  .hero-band>*{position:relative;z-index:1}
  .hero-mascot{width:132px;margin-bottom:14px}
  .hero h1{color:var(--accent-ink)}
  .hero .lede{color:#5C2E05;font-weight:600}
  .type-tiles{display:grid;grid-template-columns:repeat(4,1fr);gap:10px;margin:22px 0}
  @media(max-width:520px){.type-tiles{grid-template-columns:repeat(4,1fr);gap:8px}}
  .type-tile{border-radius:18px;padding:13px 6px;text-align:center;font-weight:800;font-size:13px;background:var(--type-soft);color:var(--type-ink);border:1.5px solid rgba(255,255,255,.55)}
  .type-tile svg{width:24px;height:24px;display:block;margin:0 auto 6px}
  .how .how-ic{background:#FFF;border:1.5px solid rgba(255,255,255,.7);color:var(--accent-2)}
  .auth-card{border-radius:28px}
  .invite-banner{background:#FFF3BF;border:1.5px solid #F1D36B;color:#5C4300}
  .preset{background:#FFF;border:2px solid var(--line-soft);min-height:104px}
  .preset .preset-ic{background:var(--type-soft,var(--accent-soft));border:none;color:var(--type-ink,var(--accent-2));width:52px;height:52px;border-radius:17px}
  .preset:hover{border-color:var(--type,var(--accent))}
  .preset[aria-pressed="true"]{border-color:var(--type,var(--accent));background:var(--type-soft,var(--accent-soft))}
  .sheet{background:var(--bg-2);border:1.5px solid var(--line-soft)}
  .sheet-backdrop{background:rgba(59,32,8,.55)}
  .toast{background:#2B1A0E;border:1.5px solid #2B1A0E;color:#FFF6E9}
  .toast svg{color:#69DB7C}.toast.bad svg{color:#FFA8A8}
  .sk{background:linear-gradient(100deg,#F7E8D2 40%,#FFF3E0 50%,#F7E8D2 60%);background-size:200% 100%}
  .camera-area{background:#FFF;border:2px dashed #FFB25E}
  .camera-area .cam-ic{background:linear-gradient(145deg,#FF7A1A,#FFC21C);color:var(--accent-ink)}
  .cal-cell{background:#FFF;border:1.5px solid var(--line-soft);color:var(--muted);min-height:48px}
  .cal-cell.done{background:var(--good-soft);border-color:#B2DFBC;color:var(--text)}
  .cal-cell.partial{background:var(--accent-soft);border-color:#FFD8A8;color:var(--text)}
  .cal-cell.today{box-shadow:inset 0 0 0 2.5px var(--accent-2)}
  .stat-tile{background:#FFF;border:1.5px solid var(--line-soft)}
  .stat-tile .v svg{fill:var(--accent)}
  .invite-stat{background:var(--surface-2);border:1.5px solid var(--line-soft)}
  .invite-stat .v svg{fill:var(--accent)}
  .username-line{color:var(--accent-2)}
  .avatar-edit{background:linear-gradient(145deg,#FF7A1A,#FFC21C);color:var(--accent-ink);border-color:#FFF6E9;width:40px;height:40px}
  .celebrate{text-align:center;padding:28px 20px 8px}
  .celebrate .mascot{width:190px;margin:0 auto}
  .celebrate .big-day{font-size:92px;line-height:1;font-weight:900;color:var(--accent-2);letter-spacing:-.02em}
  .celebrate .day-word{font-size:24px;font-weight:850;color:var(--accent-2)}
  :focus-visible{outline:3px solid #A84302;outline-offset:2px}
  @media(min-width:1024px){
    .sidebar{background:rgba(255,253,248,.96);border-right:1.5px solid var(--line-soft)}
    .sidebar a.navlink{color:var(--muted);min-height:50px}
    .sidebar a.navlink:hover{background:var(--surface-2);color:var(--text)}
    .sidebar a.navlink.active{background:var(--accent-soft);color:var(--accent-2);font-weight:850}
    .sidebar a.navlink.record-link{background:linear-gradient(135deg,#FF7A1A,#FF922B);color:var(--accent-ink)}
    .content{padding:30px 36px 70px}
  }
  @media(max-width:360px){.reps-huge{font-size:60px}.hero h1{font-size:34px}.type-tile{font-size:12px}}
  @media(prefers-reduced-motion:reduce){.sk{animation:none}*{animation:none !important;transition:none !important;scroll-behavior:auto !important}}

  /* ---------- v5 polish: motion, phone landing, tablet ---------- */
  :root{
    --dur-instant:100ms; --dur-quick:150ms; --dur-standard:220ms; --dur-slow:320ms;
    --ease-enter:cubic-bezier(0,0,.2,1); --ease-exit:cubic-bezier(.4,0,1,1);
    --ease-standard:cubic-bezier(.4,0,.2,1);
  }
  .btn,.preset,.kudos-btn,.icon-btn,.seg button,.cal-cell,.chip{transition:transform var(--dur-instant) var(--ease-standard),background-color var(--dur-quick) var(--ease-standard),border-color var(--dur-quick) var(--ease-standard),color var(--dur-quick) var(--ease-standard)}
  .btn:active,.preset:active,.kudos-btn:active,.icon-btn:active,.seg button:active{transform:scale(.98)}
  .challenge-row,.friend-card,.friend-bubble,.bottomnav a,.sidebar a.navlink,.logo,.streak-pill{transition:transform var(--dur-instant) var(--ease-standard),background-color var(--dur-quick) var(--ease-standard),color var(--dur-quick) var(--ease-standard)}
  .challenge-row:active,.friend-bubble:active,.bottomnav a:active{transform:scale(.985)}
  .bottomnav .nav-ic{transition:background-color var(--dur-standard) var(--ease-standard),transform var(--dur-standard) var(--ease-standard)}
  .bottomnav a.active .nav-ic{transform:translateY(-1px)}
  .record-btn{transition:transform var(--dur-quick) var(--ease-standard),background-color var(--dur-quick) var(--ease-standard)}
  .bottomnav a.record:active .record-btn{transform:scale(.94)}
  @keyframes view-in{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
  .view-enter{animation:view-in var(--dur-quick) var(--ease-enter)}
  @keyframes sheet-in{from{opacity:0;transform:translateY(28px)}to{opacity:1;transform:none}}
  @keyframes backdrop-in{from{opacity:0}to{opacity:1}}
  .sheet-backdrop{animation:backdrop-in var(--dur-quick) var(--ease-enter)}
  .sheet{animation:sheet-in var(--dur-standard) var(--ease-enter)}
  .sheet-backdrop.closing{opacity:0;transition:opacity var(--dur-quick) var(--ease-exit)}
  .sheet-backdrop.closing .sheet{transform:translateY(28px);transition:transform var(--dur-quick) var(--ease-exit)}
  @keyframes toast-in{from{opacity:0;transform:translateY(10px) scale(.98)}to{opacity:1;transform:none}}
  .toast{animation:toast-in var(--dur-standard) var(--ease-enter)}
  .toast.leaving{opacity:0;transform:translateY(6px);transition:opacity var(--dur-quick) var(--ease-exit),transform var(--dur-quick) var(--ease-exit)}
  @keyframes flame-pulse{0%,100%{transform:scale(1)}50%{transform:scale(1.12)}}
  .streak-pill svg{transform-origin:50% 85%}
  .streak-pill.pulse svg{animation:flame-pulse 900ms var(--ease-standard) 2}
  @keyframes kudos-pop{0%{transform:scale(1)}40%{transform:scale(1.18)}100%{transform:scale(1)}}
  .kudos-btn.pop svg{animation:kudos-pop var(--dur-slow) var(--ease-standard)}
  .kudos-btn svg{transition:fill var(--dur-quick) var(--ease-standard)}
  @keyframes mascot-bounce{0%{transform:translateY(14px) scale(.96);opacity:0}55%{transform:translateY(-8px) scale(1.02);opacity:1}75%{transform:translateY(2px) scale(1)}100%{transform:none;opacity:1}}
  .celebrate .mascot{animation:mascot-bounce 520ms var(--ease-enter)}
  .friend-bubble .ring{transition:background var(--dur-standard) var(--ease-standard),transform var(--dur-quick) var(--ease-standard)}
  .friend-bubble .fstatus{transition:color var(--dur-standard) var(--ease-standard)}
  .progress-fill{transition:width var(--dur-slow) var(--ease-standard)}
  .logo{min-height:44px}
  .landing-top a.muted{display:inline-flex;align-items:center;min-height:44px;padding:0 4px}

  .how-diagram{display:flex;align-items:stretch;gap:6px;margin-top:4px}
  .how-step{flex:1;background:#FFF;border:1.5px solid var(--line-soft);border-radius:20px;padding:16px 8px;text-align:center;display:flex;flex-direction:column;align-items:center;gap:5px}
  .how-step .how-ic{width:48px;height:48px;border-radius:16px;background:var(--accent-soft);color:var(--accent-2);display:flex;align-items:center;justify-content:center}
  .how-step .how-ic svg{width:26px;height:26px}
  .how-step strong{font-size:14.5px;line-height:1.25}
  .how-step span:last-child{font-size:12.5px;color:var(--muted);line-height:1.3}
  .how-arrow{align-self:center;color:var(--faint);flex:none}
  .how-arrow svg{width:18px;height:18px}
  .landing-footer{display:flex;justify-content:center;gap:26px;margin-top:34px;padding-top:18px;border-top:1.5px solid var(--line-soft)}
  .landing-footer a{color:var(--muted);font-weight:700;font-size:14px;display:inline-flex;align-items:center;min-height:44px}
  @media(max-width:899px){.how-wrap{order:3}.hero .how-diagram{margin-top:0}}
  .approve-btn{background:#2F9E44;border-color:#2F9E44;color:#FFF;min-height:48px}
  .status-chip{display:inline-flex;align-items:center;gap:6px;font-weight:800;font-size:13px;padding:7px 12px;border-radius:999px}
  .status-chip.pending{background:#FFF3BF;color:#5C4300;border:1.5px solid #F1D36B}
  .status-chip.approved{background:var(--good-soft);color:var(--good);border:1.5px solid #B2DFBC}
  .status-chip.expired{background:var(--bad-soft);color:var(--bad);border:1.5px solid #F3B8B2}
  .unread-badge{background:#E8590C;color:#FFF;font-size:11px;font-weight:850;min-width:20px;height:20px;border-radius:999px;display:inline-flex;align-items:center;justify-content:center;padding:0 6px}
  .chat-wrap{display:flex;flex-direction:column;gap:10px;padding-bottom:8px;flex:1;justify-content:flex-end}
  .chat-page{display:flex;flex-direction:column;min-height:calc(100dvh - 220px)}
  .chat-msg{max-width:78%;padding:11px 15px;border-radius:20px;line-height:1.4;word-wrap:break-word}
  .chat-msg.mine{align-self:flex-end;background:linear-gradient(135deg,#FF7A1A,#FF922B);color:var(--accent-ink);border-bottom-right-radius:6px;font-weight:600}
  .chat-msg.theirs{align-self:flex-start;background:#FFF;border:1.5px solid var(--line-soft);border-bottom-left-radius:6px}
  .chat-time{font-size:11px;opacity:.75;margin-top:4px;display:block}
  .chat-bar{position:sticky;bottom:calc(var(--nav-h) + 22px + env(safe-area-inset-bottom));display:flex;gap:10px;background:var(--bg-2);padding:10px;border:1.5px solid var(--line-soft);border-radius:22px;box-shadow:var(--shadow-sm)}
  .chat-bar .input{flex:1;min-height:48px}
  .cal-cell.done{background:linear-gradient(145deg,#FF7A1A,#E8590C);border-color:#D9480F;color:#FFF}
  .cal-cell.done svg{color:#FFF}
  .cal-cell.pending{background:#FFF3BF;border-color:#F1D36B;color:#5C4300}
  .legend{display:flex;gap:16px;flex-wrap:wrap;font-size:13px;font-weight:700;color:var(--muted)}
  .legend .sw{width:16px;height:16px;border-radius:5px;display:inline-block;vertical-align:-3px;margin-right:6px}
  .streak-pill{text-decoration:none}
  .streak-pill:hover{text-decoration:none;background:var(--accent-soft)}
  /* phone landing: hero, then create account, then how it works */
  @media(max-width:899px){
    .landing{padding:10px 14px 44px}
    .landing-top{padding:4px 0 14px}
    .landing-grid{gap:16px}
    .hero{display:contents}
    .hero-band{order:1;padding:22px 18px;border-radius:28px}
    .auth-card{order:2}
    .how{order:3;gap:12px;padding:2px 4px}
    .hero-mascot{width:86px;margin-bottom:8px}
    .hero h1{font-size:34px}
    .hero .lede{font-size:16.5px;margin-top:10px}
    .type-tiles{gap:7px;margin:16px 0 2px}
    .type-tile{padding:10px 3px;font-size:11.5px;border-radius:15px}
    .type-tile svg{width:20px;height:20px;margin-bottom:4px}
    .how li{font-size:15.5px;gap:12px}
    .how .how-ic{width:36px;height:36px;border-radius:12px}
    .auth-card{padding:22px 20px}
  }
  @media(max-width:360px){
    .hero h1{font-size:31px}
    .hero-band{padding:20px 16px}
    .type-tile{font-size:10.5px}
    .content{padding-left:14px;padding-right:14px}
  }
  /* tablet: wider content, two-column landing and cards, roomier nav */
  @media(min-width:700px) and (max-width:1023px){
    .content{max-width:880px;padding:26px 30px calc(var(--nav-h) + 56px + env(safe-area-inset-bottom))}
    .topbar{padding-left:30px;padding-right:30px}
    .bottomnav{left:50%;right:auto;transform:translateX(-50%);width:min(620px,calc(100% - 48px))}
    .landing{max-width:920px;padding:22px 30px 60px}
    .landing-grid{display:grid;grid-template-columns:1.05fr .95fr;align-items:start;gap:30px}
    .hero{display:block}
    .how{margin-top:22px}
    .home-main .proof-card{margin:0}
    .stat-grid{grid-template-columns:repeat(4,1fr)}
    .preset-grid{grid-template-columns:repeat(4,1fr)}
    .sheet{max-width:640px}
  }
  @media(min-width:1024px){
    .landing{max-width:1120px}
    .how{margin-top:24px}
  }
  @media(prefers-reduced-motion:reduce){
    :root{--dur-instant:1ms;--dur-quick:1ms;--dur-standard:1ms;--dur-slow:1ms}
    .sk,.streak-pill.pulse svg,.kudos-btn.pop svg,.celebrate .mascot,.view-enter,.sheet,.sheet-backdrop,.toast{animation:none !important}
    *{animation:none !important;transition:none !important;scroll-behavior:auto !important}
  }
</style>
</head>
<body>
<div id="app"></div>
<div id="overlay"></div>
<div id="toasts" aria-live="polite"></div>
<script>
"use strict";
var app = document.getElementById("app");
var overlay = document.getElementById("overlay");
var me = null;                 // /api/me payload
var summaries = null;          // /api/challenges list
var primary = null;            // full state of the primary challenge
var pendingJoinCode = null;    // invite code to join right after sign-in
var pendingInviteUsername = null; // personal link inviter, friend after sign-in
var pendingOpponent = null;     // friend preselected in create challenge
var countdownTimer = null;
var countdownDeadline = 0;
var lastFocus = null;

var ICONS = {
  home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h5v-6h4v6h5V9.5"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.2 3.4-5 6.5-5s5.7 1.8 6.5 5"/><path d="M15.8 4.9a3.5 3.5 0 0 1 0 6.4"/><path d="M17.6 15.4c2 .7 3.3 2.2 3.9 4.6"/>',
  camera: '<path d="M4 8h2.6L8.6 4.5h6.8L17.4 8H20a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13.5" r="3.6"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  user: '<circle cx="12" cy="8" r="4"/><path d="M4 21c.8-4 4-6 8-6s7.2 2 8 6"/>',
  check: '<path d="M4 12.5 9.5 18 20 6.5"/>',
  x: '<path d="M5 5l14 14M19 5L5 19"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  copy: '<rect x="9" y="9" width="12" height="12" rx="2.5"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/>',
  bell: '<path d="M18 16v-5a6 6 0 1 0-12 0v5l-2 3h16z"/><path d="M10 21a2 2 0 0 0 4 0"/>',
  heart: '<path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7z"/>',
  chevR: '<path d="M9 5l7 7-7 7"/>',
  chevL: '<path d="M15 5l-7 7 7 7"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  hourglass: '<path d="M6 3h12M6 21h12M7.5 3c0 4.5 9 5.5 9 9s-9 4.5-9 9M16.5 3c0 4.5-9 5.5-9 9s9 4.5 9 9"/>',
  eye: '<path d="M2.5 12S6 5 12 5s9.5 7 9.5 7-3.5 7-9.5 7-9.5-7-9.5-7z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M4 4l16 16"/><path d="M9.9 5.2A9.6 9.6 0 0 1 12 5c6 0 9.5 7 9.5 7a17.6 17.6 0 0 1-3 3.7M6.1 6.6A16.9 16.9 0 0 0 2.5 12S6 19 12 19c1.5 0 2.9-.4 4.1-1"/>',
  logout: '<path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="M16 17l5-5-5-5M21 12H9"/>',
  trophy: '<path d="M8 21h8M12 17v4M7 4h10v5a5 5 0 0 1-10 0z"/><path d="M7 6H4a1 1 0 0 0-1 1c0 2.2 1.8 4 4 4M17 6h3a1 1 0 0 1 1 1c0 2.2-1.8 4-4 4"/>',
  video: '<rect x="2.5" y="6" width="13" height="12" rx="2.5"/><path d="M15.5 10.5 21.5 7v10l-6-3.5"/>',
  edit: '<path d="M17 3.5a2.1 2.1 0 0 1 3 3L8 18.5 3.5 20 5 15.5z"/>',
  alert: '<path d="M12 3 2.5 20h19z"/><path d="M12 10v4.5M12 17.5v.1"/>',
  refresh: '<path d="M20 12a8 8 0 1 1-2.3-5.6M20 3v5h-5"/>',
  play: '<path d="M7 4.5v15l13-7.5z"/>',
  share: '<path d="M12 3v13M7.5 7.5 12 3l4.5 4.5"/><path d="M5 13v7a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1v-7"/>',
  message: '<path d="M21 12a8 8 0 0 1-8 8H4l2.3-2.9A8 8 0 1 1 21 12z"/>',
  code: '<path d="M8 7 3 12l5 5M16 7l5 5-5 5M13.5 4l-3 16"/>',
  book: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20V3H6.5A2.5 2.5 0 0 0 4 5.5z"/><path d="M4 19.5A2.5 2.5 0 0 0 6.5 22H20v-5"/>',
  dumbbell: '<path d="M6.5 6.5v11M3.5 9v6M17.5 6.5v11M20.5 9v6M6.5 12h11"/>',
  study: '<path d="M2.5 9.5 12 4l9.5 5.5L12 15z"/><path d="M6.5 11.8V17c0 1.7 2.5 3 5.5 3s5.5-1.3 5.5-3v-5.2M21.5 9.5V16"/>',
  run: '<circle cx="15" cy="4.5" r="1.8"/><path d="M12.5 8 9 10.5l1.5 3.5L8 20M12.5 8l3 2 3 .5M12.5 8 11 13l4 2.5 1 5M9 10.5 5.5 12"/>',
  pen: '<path d="M17 3.5a2.1 2.1 0 0 1 3 3L8 18.5 3.5 20 5 15.5z"/><path d="M14.5 6l3.5 3.5"/>',
  target: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="5"/><circle cx="12" cy="12" r="1.4"/>',
  userPlus: '<circle cx="10" cy="8" r="3.5"/><path d="M3.5 20c.7-3.2 3.2-5 6.5-5 1.7 0 3.2.5 4.4 1.4M18 14v7M14.5 17.5h7"/>'
};
function icon(name, cls) {
  return '<svg class="ic ' + (cls || "") + '" viewBox="0 0 24 24" aria-hidden="true">' + ICONS[name] + "</svg>";
}
var FLAME_PATH = "M8.5 14.5A2.5 2.5 0 0 0 11 12c0-1.38-.5-2-1-3-1.07-2.14-.22-4.05 2-6 .5 2.5 2 4.9 4 6.5 2 1.6 3 3.5 3 5.5a7 7 0 1 1-14 0c0-1.15.43-2.29 1-3a2.5 2.5 0 0 0 2.5 2.5z";
function flameSvg(cls) {
  return '<svg class="' + (cls || "") + '" viewBox="0 0 24 24" aria-hidden="true"><path d="' + FLAME_PATH + '"/></svg>';
}
function logoSvg(cls) {
  return '<svg class="logo-svg ' + (cls || "") + '" viewBox="0 0 512 512" aria-hidden="true">' +
    '<rect width="512" height="512" rx="118" fill="#FF8A1E"/>' +
    '<path d="M512 210v184a118 118 0 0 1-118 118H118A118 118 0 0 1 0 394V300c120 70 300 60 512-90z" fill="#FFC21C" opacity=".55"/>' +
    '<path d="M256 18c26 44 64 62 64 104 0 30-28 52-64 52s-64-22-64-52c0-20 10-34 22-48 4 16 12 26 24 32-6-34 2-64 18-88z" fill="#E8590C"/>' +
    '<ellipse cx="168" cy="252" rx="40" ry="58" fill="#2B1A0E"/>' +
    '<path d="M402 196 312 262l92 8" fill="none" stroke="#2B1A0E" stroke-width="42" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path d="M128 356c44 58 112 88 184 76 58-10 104-46 128-96" fill="none" stroke="#2B1A0E" stroke-width="44" stroke-linecap="round"/>' +
    '<circle cx="112" cy="330" r="24" fill="#FF8FA3" opacity=".75"/><circle cx="408" cy="330" r="24" fill="#FF8FA3" opacity=".75"/></svg>';
}
function mascotSvg(cls) {
  return '<span class="mascot ' + (cls || "") + '" aria-hidden="true">' +
    '<svg viewBox="0 0 640 560"><path d="M92 330c-42 8-66 34-70 74" fill="none" stroke="#E8590C" stroke-width="34" stroke-linecap="round"/>' +
    '<path d="M548 300c42-16 62-44 62-84" fill="none" stroke="#E8590C" stroke-width="34" stroke-linecap="round"/>' +
    '<g transform="translate(64,24)">' +
    '<rect width="512" height="512" rx="150" fill="#FF8A1E"/>' +
    '<path d="M512 210v152a150 150 0 0 1-150 150H150A150 150 0 0 1 0 362V300c120 70 300 60 512-90z" fill="#FFC21C" opacity=".55"/>' +
    '<path d="M256 18c26 44 64 62 64 104 0 30-28 52-64 52s-64-22-64-52c0-20 10-34 22-48 4 16 12 26 24 32-6-34 2-64 18-88z" fill="#E8590C"/>' +
    '<ellipse cx="168" cy="252" rx="40" ry="58" fill="#2B1A0E"/>' +
    '<path d="M402 196 312 262l92 8" fill="none" stroke="#2B1A0E" stroke-width="42" stroke-linecap="round" stroke-linejoin="round"/>' +
    '<path d="M128 356c44 58 112 88 184 76 58-10 104-46 128-96" fill="none" stroke="#2B1A0E" stroke-width="44" stroke-linecap="round"/>' +
    '<circle cx="112" cy="330" r="24" fill="#FF8FA3" opacity=".75"/><circle cx="408" cy="330" r="24" fill="#FF8FA3" opacity=".75"/></g></svg></span>';
}
function logoMark() {
  return '<span class="logo-mark">' + logoSvg() + "</span>";
}
var TYPE_COLORS = [
  [/push|press-up/, "#E8590C", "#FFE8CC", "#A84302"],
  [/cod|program|dev/, "#7048E8", "#EDE7FF", "#5F3DC4"],
  [/read|book/, "#1971C2", "#E3F0FF", "#1864AB"],
  [/gym|workout|lift|train/, "#D6336C", "#FFE3EE", "#A61E4D"],
  [/stud|learn|school/, "#E8A100", "#FFF3BF", "#8A5A00"],
  [/run|jog|walk|step/, "#2B8A3E", "#DFF5E3", "#1B6B3A"],
  [/writ|journal|blog/, "#0C8599", "#D9F4F7", "#0B7285"]
];
function typeStyle(c) {
  var a = String(activityOf(c) || "").toLowerCase();
  for (var i = 0; i < TYPE_COLORS.length; i++) {
    if (TYPE_COLORS[i][0].test(a)) return "--type:" + TYPE_COLORS[i][1] + ";--type-soft:" + TYPE_COLORS[i][2] + ";--type-ink:" + TYPE_COLORS[i][3];
  }
  var palette = [["#E8590C","#FFE8CC","#A84302"],["#7048E8","#EDE7FF","#5F3DC4"],["#1971C2","#E3F0FF","#1864AB"],["#D6336C","#FFE3EE","#A61E4D"],["#2B8A3E","#DFF5E3","#1B6B3A"]];
  var h = 0; for (var j = 0; j < a.length; j++) h = (h * 31 + a.charCodeAt(j)) >>> 0;
  var t = palette[h % palette.length];
  return "--type:" + t[0] + ";--type-soft:" + t[1] + ";--type-ink:" + t[2];
}
function dotGridHtml(c) {
  var total = Math.min(35, Math.max(7, c.durationDays || 30));
  var done = Math.round(total * Math.min(1, (c.dayNumber || 0) / Math.max(1, c.durationDays || 30)));
  var dots = "";
  for (var i = 0; i < total; i++) dots += '<span class="dot' + (i < done ? " on" : "") + '"></span>';
  return '<span class="dot-grid" aria-hidden="true">' + dots + "</span>";
}
function tickBarHtml(c) {
  var best = Math.max(1, c.bestStreak || c.streak || 1);
  var ticks = Math.min(20, best);
  var filled = Math.round(ticks * Math.min(1, (c.streak || 0) / best));
  var html = '<div class="tick-bar" role="img" aria-label="Streak ' + fmt(c.streak) + " of best " + fmt(best) + '">';
  for (var i = 0; i < ticks; i++) html += '<span class="tick' + (i < filled ? " on" : "") + '"></span>';
  return html + "</div>";
}

function esc(s) {
  return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
    return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
  });
}
function fmt(n) { return Number(n || 0).toLocaleString("en-NG"); }
function csrf() {
  var m = document.cookie.match(/(?:^|; )om_csrf=([^;]*)/);
  return m ? decodeURIComponent(m[1]) : "";
}
function api(path, options) {
  options = options || {};
  options.headers = options.headers || {};
  if (options.method && options.method !== "GET") options.headers["x-csrf-token"] = csrf();
  if (options.json !== undefined) {
    options.headers["content-type"] = "application/json";
    options.body = JSON.stringify(options.json);
    delete options.json;
  }
  return fetch(path, options).then(function (res) {
    return res.json().catch(function () { return {}; }).then(function (data) {
      if (!res.ok) {
        var err = new Error(data.error || "Something went wrong. Try again.");
        err.status = res.status;
        throw err;
      }
      return data;
    });
  });
}
/* Per-user stale-while-revalidate cache. Repeat opens and tab taps draw
   the last saved data instantly, then refresh quietly and redraw.
   Keyed by user id and cleared on sign out, so accounts never see each
   other's data. Auth responses are never cached. */
function cacheKey(name) {
  return me && me.user ? "om_cache_" + me.user.id + "_" + name : null;
}
function cacheRead(name) {
  var key = cacheKey(name);
  if (!key) return null;
  try {
    var raw = localStorage.getItem(key);
    if (!raw) return null;
    var entry = JSON.parse(raw);
    if (!entry || Date.now() - entry.ts > 7 * 86400000) return null;
    return entry;
  } catch (e) { return null; }
}
function cacheWrite(name, data) {
  var key = cacheKey(name);
  if (!key) return;
  try { localStorage.setItem(key, JSON.stringify({ ts: Date.now(), data: data })); } catch (e) {}
}
function cacheClearAll() {
  try {
    Object.keys(localStorage).filter(function (k) { return k.indexOf("om_cache_") === 0; })
      .forEach(function (k) { localStorage.removeItem(k); });
  } catch (e) {}
}
var staleToastShown = false;
function noteStale(entry) {
  if (entry && !navigator.onLine && !staleToastShown) {
    staleToastShown = true;
    toast("Offline. Showing your saved data.", true);
  }
}
function parseTime(v) {
  if (v == null) return null;
  if (typeof v === "number") return v < 1e12 ? v * 1000 : v;
  var n = Number(v);
  if (!isNaN(n) && String(v).trim().length >= 10) return n < 1e12 ? n * 1000 : n;
  var t = Date.parse(v);
  return isNaN(t) ? null : t;
}
function timeAgo(v) {
  var t = parseTime(v);
  if (!t) return "";
  var s = Math.max(0, Math.floor((Date.now() - t) / 1000));
  if (s < 60) return "just now";
  var m = Math.floor(s / 60);
  if (m < 60) return m + (m === 1 ? " minute ago" : " minutes ago");
  var h = Math.floor(m / 60);
  if (h < 24) return h + (h === 1 ? " hour ago" : " hours ago");
  var d = Math.floor(h / 24);
  if (d < 7) return d + (d === 1 ? " day ago" : " days ago");
  return new Date(t).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
}
function shortDate(dateStr) {
  if (!dateStr) return "";
  var d = new Date(dateStr + "T12:00:00Z");
  return d.toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" });
}
function niceDate(dateStr) {
  if (!dateStr) return "";
  var d = new Date(dateStr + "T12:00:00Z");
  return d.toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });
}
var AVATAR_COLORS = ["#B84A02", "#7A5C2E", "#2F7A3E", "#A61E4D", "#1864AB", "#8A5A00", "#5F3DC4"];
function avatarHtml(user, cls) {
  cls = cls || "";
  var name = (user && user.name) || "?";
  if (user && user.picture) {
    return '<img class="avatar ' + cls + '" src="' + esc(user.picture) + '" alt="" referrerpolicy="no-referrer" data-avatar-img data-name="' + esc(name) + '" data-cls="' + cls + '">';
  }
  return window.__avatarFallback(name, cls);
}
document.addEventListener("error", function (e) {
  var img = e.target;
  if (img && img.hasAttribute && img.hasAttribute("data-avatar-img")) {
    img.outerHTML = window.__avatarFallback(img.dataset.name, img.dataset.cls);
  }
}, true);
window.__avatarFallback = function (name, cls) {
  var clean = String(name || "?").trim();
  var parts = clean.split(/\\s+/);
  var initials = (parts[0].charAt(0) + (parts[1] ? parts[1].charAt(0) : "")).toUpperCase();
  var hash = 0;
  for (var i = 0; i < clean.length; i++) hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  var color = AVATAR_COLORS[hash % AVATAR_COLORS.length];
  return '<span class="avatar avatar-fallback ' + (cls || "") + '" style="background:' + color + '" aria-hidden="true">' + esc(initials || "?") + "</span>";
};
function firstName(name) { return String(name || "").trim().split(/\\s+/)[0] || ""; }
function activityOf(c) { return (c && (c.activity || c.exercise)) || "push-ups"; }
function unitOf(c) { return (c && (c.unit || c.activity || c.exercise)) || "push-ups"; }
// "30 minutes of coding", or just "13 push-ups" when unit is the activity.
function owedText(amount, c) {
  var act = activityOf(c), un = unitOf(c);
  if (un.toLowerCase() === act.toLowerCase()) return fmt(amount) + " " + un;
  return fmt(amount) + " " + un + " of " + act;
}
function owedUnitLine(c) {
  var act = activityOf(c), un = unitOf(c);
  if (un.toLowerCase() === act.toLowerCase()) return un;
  return un + " of " + act;
}
function myInviteUrl() {
  return me && me.user && me.user.username ? location.origin + "/u/" + me.user.username : "";
}
function shareInvite(url, text) {
  if (navigator.share) {
    navigator.share({ title: "One More", text: text, url: url }).catch(function () {});
  } else {
    copyText(url, "Invite link copied");
  }
}
function inviteCardHtml() {
  var url = myInviteUrl();
  if (!url) return "";
  var wa = "https://wa.me/?text=" + encodeURIComponent(
    "I want to challenge you on One More. Pick a challenge with me, post a short clip every day, keep the streak alive: " + url);
  return '<section class="invite-card"><div class="row"><span style="color:var(--accent-2);display:flex">' + icon("userPlus", "lg") + "</span>" +
    '<div class="grow"><h2>Send this to one friend</h2>' +
    '<p class="muted small" style="margin-top:3px">Your invite link. They make an account, you become friends, and you can challenge each other.</p></div></div>' +
    '<div class="copy-row"><input class="input" readonly value="' + esc(url) + '" aria-label="Your invite link" data-my-invite-input></div>' +
    '<div class="share-row">' +
    '<button class="btn primary" data-copy-my-invite>' + icon("copy", "sm") + "Copy link</button>" +
    '<button class="btn" data-share-my-invite>' + icon("share", "sm") + "Share</button>" +
    '<a class="btn" href="' + esc(wa) + '" target="_blank" rel="noopener">' + icon("message", "sm") + "WhatsApp</a></div></section>";
}
function wireInviteCard(root) {
  (root || document).querySelectorAll("[data-copy-my-invite]").forEach(function (btn) {
    btn.onclick = function () { copyText(myInviteUrl(), "Your invite link is copied"); };
  });
  (root || document).querySelectorAll("[data-share-my-invite]").forEach(function (btn) {
    btn.onclick = function () {
      shareInvite(myInviteUrl(), "I want to challenge you on One More. Post a short clip every day and keep the streak alive.");
    };
  });
}
function greetingWord() {
  var h = new Date().getHours();
  if (h < 12) return "Morning";
  if (h < 17) return "Afternoon";
  return "Evening";
}
function vibrate(ms) { if (navigator.vibrate) { try { navigator.vibrate(ms || 12); } catch (e) {} } }

function toast(msg, bad) {
  var box = document.getElementById("toasts");
  var el = document.createElement("div");
  el.className = "toast" + (bad ? " bad" : ""); el.setAttribute("role", "status");
  el.innerHTML = icon(bad ? "alert" : "check") + "<span>" + esc(msg) + "</span>";
  while (box.children.length >= 2) box.firstChild.remove();
  box.appendChild(el);
  setTimeout(function () {
    el.classList.add("leaving");
    setTimeout(function () { el.remove(); }, 170);
  }, 4200);
}
function copyText(text, doneMsg) {
  function done() { toast(doneMsg || "Copied"); }
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(text).then(done, function () { fallbackCopy(text); done(); });
  } else { fallbackCopy(text); done(); }
}
function fallbackCopy(text) {
  var ta = document.createElement("textarea");
  ta.value = text;
  ta.style.position = "fixed"; ta.style.opacity = "0";
  document.body.appendChild(ta);
  ta.select();
  try { document.execCommand("copy"); } catch (e) {}
  ta.remove();
}

/* ---------- sheets ---------- */
function openSheet(html, label) {
  lastFocus = document.activeElement;
  overlay.innerHTML =
    '<div class="sheet-backdrop" data-backdrop><div class="sheet" role="dialog" aria-modal="true" aria-label="' + esc(label || "Dialog") + '">' +
    '<div class="sheet-grab" aria-hidden="true"></div>' + html + "</div></div>";
  var backdrop = overlay.querySelector("[data-backdrop]");
  backdrop.addEventListener("mousedown", function (e) { if (e.target === backdrop) closeSheet(); });
  document.addEventListener("keydown", sheetKeys);
  var first = overlay.querySelector("input, select, textarea");
  if (first) setTimeout(function () { first.focus(); }, 30);
  overlay.querySelectorAll("[data-close]").forEach(function (b) { b.onclick = closeSheet; });
  return overlay.querySelector(".sheet");
}
function sheetKeys(e) { if (e.key === "Escape") closeSheet(); }
function closeSheet() {
  var backdrop = overlay.querySelector("[data-backdrop]");
  document.removeEventListener("keydown", sheetKeys);
  if (lastFocus && lastFocus.focus) lastFocus.focus();
  if (!backdrop || backdrop.classList.contains("closing")) { overlay.innerHTML = ""; return; }
  backdrop.classList.add("closing");
  setTimeout(function () {
    if (backdrop.parentNode === overlay) overlay.innerHTML = "";
  }, 160);
}
function sheetHead(title) {
  return '<div class="sheet-head"><h2>' + esc(title) + '</h2><button class="icon-btn" data-close aria-label="Close">' + icon("x") + "</button></div>";
}

/* ---------- skeletons and errors ---------- */
function skCard(lines) {
  var h = '<div class="card" aria-hidden="true"><div class="row"><div class="sk sk-circle" style="width:48px;height:48px"></div>' +
    '<div class="grow"><div class="sk sk-line" style="width:45%"></div><div class="sk sk-line" style="width:70%;margin-top:9px"></div></div></div>';
  for (var i = 0; i < (lines || 0); i++) h += '<div class="sk" style="height:120px;margin-top:16px"></div>';
  return h + "</div>";
}
function skeletonView(kind) {
  if (kind === "home") {
    return '<div class="stack" role="status" aria-label="Please wait">' +
      '<div class="row"><div class="sk sk-circle" style="width:52px;height:52px"></div><div class="grow"><div class="sk sk-line" style="width:40%;height:22px"></div><div class="sk sk-line" style="width:55%;margin-top:9px"></div></div></div>' +
      '<div class="sk" style="height:150px;border-radius:24px"></div>' +
      '<div class="sk" style="height:300px;border-radius:24px"></div>' + skCard(1) + "</div>";
  }
  if (kind === "feed") return '<div class="stack" role="status" aria-label="Please wait">' + skCard(1) + skCard(1) + "</div>";
  return '<div class="stack" role="status" aria-label="Please wait">' +
    '<div class="sk sk-line" style="width:45%;height:30px"></div>' + skCard(0) + skCard(0) + skCard(1) + "</div>";
}
function errorView(err, retryFn) {
  var view = document.getElementById("view");
  if (!view) return;
  view.innerHTML = '<div class="card error-box"><div class="empty-ic" style="margin:0 auto 16px;width:64px;height:64px;border-radius:20px;background:var(--bad-soft);display:flex;align-items:center;justify-content:center;color:var(--bad)">' +
    icon("alert", "lg") + "</div><h2>That did not work</h2>" +
    '<p class="muted" style="margin:10px 0 20px">' + esc(err.message || "Something went wrong.") + "</p>" +
    '<button class="btn primary" id="retry-btn">' + icon("refresh", "sm") + "Try again</button></div>";
  document.getElementById("retry-btn").onclick = retryFn;
}

/* ---------- proof video cards ---------- */
function proofCardHtml(p, opts) {
  opts = opts || {};
  var meta = [];
  if (p.challengeName && opts.showChallenge) meta.push(esc(p.challengeName));
  if (p.dayDate) meta.push(esc(shortDate(p.dayDate)));
  var ago = timeAgo(p.createdAt);
  if (ago) meta.push(esc(ago));
  return '<article class="card proof-card">' +
    '<div class="proof-head">' + avatarHtml(p) +
    '<div class="grow"><div class="who">' + esc(p.name) + (p.isMe ? ' <span class="faint small">(you)</span>' : "") + "</div>" +
    '<div class="meta">' + meta.join(" &middot; ") + "</div></div>" +
    (p.reps ? '<span class="reps-chip" style="' + typeStyle(p) + '">' + esc(owedText(p.reps, p)) + "</span>" : "") + "</div>" +
    '<div class="video-wrap"><video preload="metadata" playsinline src="/api/proofs/' + encodeURIComponent(p.id) + '/video" aria-label="Proof video from ' + esc(p.name) + '"></video>' +
    '<button class="play-overlay" data-play aria-label="Play video from ' + esc(p.name) + '"><span class="play-circle">' + icon("play") + "</span></button></div>" +
    '<div class="proof-foot"><p class="proof-note">' + esc(p.note || "") + "</p>" +
    (p.status === "approved"
      ? '<span class="status-chip approved">' + flameSvg() + "Approved</span>"
      : p.status === "pending"
        ? (p.canApprove
          ? '<button class="btn approve-btn" data-approve="' + esc(p.id) + '">' + icon("check", "sm") + "Approve</button>"
          : '<span class="status-chip pending">' + icon("clock", "sm") + "Waiting for approval</span>")
        : p.status === "expired"
          ? '<span class="status-chip expired">Not approved in time</span>' : "") +
    '<button class="kudos-btn" data-kudos="' + esc(p.id) + '" aria-pressed="' + (p.kudosByMe ? "true" : "false") + '" aria-label="Give kudos to ' + esc(p.name) + '">' +
    icon("heart") + '<span data-kudos-count>' + fmt(p.kudosCount || 0) + "</span></button></div></article>";
}
function wireProofCards(root) {
  (root || document).querySelectorAll("[data-play]").forEach(function (btn) {
    btn.onclick = function () {
      var video = btn.parentElement.querySelector("video");
      btn.remove();
      video.controls = true;
      video.play().catch(function () {});
      video.onclick = function () { if (video.paused) video.play().catch(function () {}); else video.pause(); };
    };
  });
  (root || document).querySelectorAll("[data-approve]").forEach(function (btn) {
    btn.onclick = function () {
      btn.disabled = true; btn.textContent = "Approving...";
      api("/api/proofs/" + encodeURIComponent(btn.getAttribute("data-approve")) + "/approve",
        { method: "POST", json: {} })
        .then(function () { toast("Approved. That day counts."); vibrate([15, 40, 15]); route(); })
        .catch(function (err) { btn.disabled = false; btn.textContent = "Approve"; toast(err.message, true); });
    };
  });
  (root || document).querySelectorAll("[data-kudos]").forEach(function (btn) {
    btn.onclick = function () {
      if (btn.disabled) return;
      btn.disabled = true;
      var pressed = btn.getAttribute("aria-pressed") === "true";
      var countEl = btn.querySelector("[data-kudos-count]");
      var count = Number(countEl.textContent.replace(/[^0-9]/g, "")) || 0;
      btn.setAttribute("aria-pressed", pressed ? "false" : "true");
      countEl.textContent = fmt(Math.max(0, count + (pressed ? -1 : 1)));
      btn.classList.remove("pop"); void btn.offsetWidth; btn.classList.add("pop");
      vibrate(10);
      api("/api/proofs/" + encodeURIComponent(btn.getAttribute("data-kudos")) + "/kudos", { method: "POST", json: {} })
        .then(function (r) {
          btn.setAttribute("aria-pressed", r.kudosByMe ? "true" : "false");
          countEl.textContent = fmt(r.kudosCount || 0);
        })
        .catch(function (err) {
          btn.setAttribute("aria-pressed", pressed ? "true" : "false");
          countEl.textContent = fmt(count);
          toast(err.message, true);
        })
        .then(function () { btn.disabled = false; });
    };
  });
}
/* ---------- shell ---------- */
var NAV = [
  { route: "home", label: "Home", icon: "home" },
  { route: "friends", label: "Friends", icon: "users" },
  { route: "record", label: "Record", icon: "camera" },
  { route: "history", label: "History", icon: "calendar" },
  { route: "profile", label: "Profile", icon: "user" }
];
function currentRoute() {
  var h = location.hash.replace(/^#\\/?/, "");
  var parts = h.split("/");
  return { name: parts[0] || "home", arg: parts[1] ? decodeURIComponent(parts[1]) : null };
}
function renderShell() {
  var streak = primary ? primary.streak : 0;
  var sideLinks = NAV.filter(function (n) { return n.route !== "record"; }).map(function (n) {
    return '<a class="navlink" data-nav="' + n.route + '" href="#/' + n.route + '">' + icon(n.icon) + n.label + "</a>";
  }).join("");
  var bottomLinks = NAV.map(function (n) {
    if (n.route === "record") {
      return '<a class="record" data-nav="record" href="#/record"><span class="record-btn">' + icon("camera") + "</span><span>Record</span></a>";
    }
    return '<a data-nav="' + n.route + '" href="#/' + n.route + '"><span class="nav-ic">' + icon(n.icon) + "</span><span>" + n.label + "</span></a>";
  }).join("");
  app.innerHTML =
    '<div class="shell">' +
    '<aside class="sidebar"><a class="logo" href="#/home">' + logoMark() + "One More</a>" +
    sideLinks +
    '<a class="navlink record-link" data-nav="record" href="#/record">' + icon("camera") + "Record proof</a>" +
    '<div class="side-foot"><div class="card flat" style="padding:16px"><div class="row">' +
    '<span style="color:var(--accent);display:flex">' + flameSvg() + "</span>" +
    '<div><div style="font-weight:850;font-size:19px" data-streak-count>' + fmt(streak) + ' day streak</div>' +
    '<div class="muted small">Everyone posted, every day.</div></div></div>' +
    '<div class="row" style="margin-top:14px">' + avatarHtml(me.user, "sm") +
    '<div class="grow" style="min-width:0"><div style="font-weight:750;white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(me.user.name) + '</div>' +
    '<div class="faint tiny" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis">' + esc(me.user.email || "") + "</div></div></div></div></div></aside>" +
    '<div class="grow" style="min-width:0">' +
    '<header class="topbar"><a class="logo" href="#/home">' + logoMark() + "One More</a>" +
    '<a class="streak-pill" href="#/history" aria-label="Current streak, open history">' + flameSvg() + '<span data-streak-count>' + fmt(streak) + "</span></a>" +
    '<a href="#/profile" aria-label="Your profile">' + avatarHtml(me.user, "sm") + "</a></header>" +
    '<main class="content" id="view"></main></div>' +
    '<nav class="bottomnav" aria-label="Main">' + bottomLinks + "</nav></div>";
  app.querySelector(".streak-pill svg").style.width = "17px";
  app.querySelector(".streak-pill svg").style.height = "17px";
  var sideFlame = app.querySelector(".side-foot svg");
  if (sideFlame) { sideFlame.style.width = "34px"; sideFlame.style.height = "34px"; sideFlame.style.fill = "var(--accent)"; }
  markNav();
}
function updateUnreadBadge(total) {
  document.querySelectorAll('[data-nav="friends"]').forEach(function (a) {
    var old = a.querySelector(".unread-badge");
    if (old) old.remove();
    if (total) {
      var badge = document.createElement("span");
      badge.className = "unread-badge";
      badge.textContent = total;
      badge.style.position = "absolute";
      badge.style.top = "2px";
      badge.style.right = "calc(50% - 26px)";
      a.style.position = "relative";
      a.appendChild(badge);
    }
  });
}
function markNav() {
  var r = currentRoute();
  var active = r.name === "challenge" ? "home" : r.name === "chat" ? "friends" : r.name;
  document.querySelectorAll("[data-nav]").forEach(function (a) {
    var on = a.getAttribute("data-nav") === active;
    a.classList.toggle("active", on);
    if (on) a.setAttribute("aria-current", "page"); else a.removeAttribute("aria-current");
  });
}
function updateStreakPill() {
  var streak = primary ? primary.streak : 0;
  document.querySelectorAll("[data-streak-count]").forEach(function (el) {
    el.textContent = el.closest(".side-foot") ? fmt(streak) + " day streak" : fmt(streak);
  });
}
function stopCountdown() {
  if (countdownTimer) { clearInterval(countdownTimer); countdownTimer = null; }
}
function startCountdown(msToMidnight) {
  stopCountdown();
  countdownDeadline = Date.now() + Math.max(0, msToMidnight || 0);
  function tick() {
    var ms = Math.max(0, countdownDeadline - Date.now());
    var h = Math.floor(ms / 3600000);
    var m = Math.floor((ms % 3600000) / 60000);
    var s = Math.floor((ms % 60000) / 1000);
    var text = h + "h " + (m < 10 ? "0" : "") + m + "m " + (s < 10 ? "0" : "") + s + "s";
    document.querySelectorAll("[data-countdown]").forEach(function (el) { el.textContent = text; });
  }
  tick();
  countdownTimer = setInterval(tick, 1000);
}
function selectedChallengeId() {
  try { return localStorage.getItem("om_challenge"); } catch (e) { return null; }
}
function setSelectedChallengeId(id) {
  try { localStorage.setItem("om_challenge", id); } catch (e) {}
}
function pickPrimary(list) {
  if (!list || !list.length) return null;
  var wanted = selectedChallengeId();
  var byId = list.filter(function (c) { return c.id === wanted; })[0];
  if (byId) return byId;
  return list.filter(function (c) { return c.phase === "active"; })[0] ||
    list.filter(function (c) { return c.phase === "before"; })[0] || list[0];
}
function refreshChallenges() {
  return api("/api/challenges").then(function (data) {
    summaries = data.challenges || [];
    var p = pickPrimary(summaries);
    if (!p) { primary = null; updateStreakPill(); return null; }
    return api("/api/challenges/" + encodeURIComponent(p.id)).then(function (full) {
      primary = full;
      updateStreakPill();
      return full;
    });
  });
}
function phaseOf(c) {
  if (c.phase) return c.phase;
  if (c.winner) return "finished";
  return "active";
}
function summaryLine(c) {
  var phase = phaseOf(c);
  if (phase === "before") return "Starts " + shortDate(c.startDate) + ". Day 1 is " + owedText(c.startReps || 1, c) + ".";
  if (phase === "finished") return c.winnerName ? c.winnerName + " won. Dinner is owed." : "Finished.";
  return "Day " + c.dayNumber + " of " + (c.durationDays || 365) + ". Today: " + owedText(c.repsToday, c) + ". " +
    (c.postedToday ? "Your video is in." : "Your video is not in yet.");
}
function weekRowHtml(week) {
  if (!week || !week.length) return "";
  var days = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
  return '<div class="week-row" aria-label="This week">' + week.map(function (d) {
    var dow = days[new Date(d.date + "T12:00:00Z").getUTCDay()];
    var cls = d.complete ? "done" : d.isToday ? "today" : d.isFuture ? "" : "missed";
    var inner = d.complete ? icon("check") : (!d.isFuture && !d.isToday ? icon("x") : "");
    var label = dow + " " + shortDate(d.date) + (d.complete ? ", done" : d.isToday ? ", today" : d.isFuture ? ", upcoming" : ", missed");
    return '<div class="week-day ' + cls + '" title="' + esc(label) + '"><span class="d">' + dow.slice(0, 1) + '</span><span class="c">' + inner + "</span></div>";
  }).join("") + "</div>";
}
function ringHtml(dayNumber, durationDays) {
  var pct = Math.min(1, Math.max(0, dayNumber / (durationDays || 365)));
  var r = 44, circ = 2 * Math.PI * r;
  return '<div class="ring-wrap" role="img" aria-label="Day ' + dayNumber + " of " + (durationDays || 365) + '">' +
    '<svg width="104" height="104" viewBox="0 0 104 104"><circle cx="52" cy="52" r="' + r + '" fill="none" stroke="var(--surface-3)" stroke-width="9"/>' +
    '<circle cx="52" cy="52" r="' + r + '" fill="none" stroke="var(--accent)" stroke-width="9" stroke-linecap="round" stroke-dasharray="' + circ.toFixed(1) + '" stroke-dashoffset="' + (circ * (1 - pct)).toFixed(1) + '"/></svg>' +
    '<div class="ring-label"><span class="a">Day ' + fmt(dayNumber) + '</span><span class="b">of ' + fmt(durationDays || 365) + "</span></div></div>";
}
function memberStateHtml(c, m) {
  var phase = phaseOf(c);
  var badge;
  if (m.out) badge = '<span class="state-badge out"><span class="dot">' + icon("x") + "</span>Out</span>";
  else if (phase === "before") badge = '<span class="state-badge">Waiting for day 1</span>';
  else if (m.approvedToday) badge = '<span class="state-badge done"><span class="dot">' + icon("check") + "</span>Approved</span>";
  else if (m.pendingToday) badge = '<span class="status-chip pending">' + icon("clock", "sm") + "Waiting for approval</span>";
  else badge = '<span class="state-badge"><span class="dot">' + icon("clock") + "</span>Not yet</span>";
  return '<div class="member-state">' + avatarHtml(m, "sm") +
    '<div class="grow" style="min-width:0"><div class="member-name">' + esc(m.name) + (m.isMe ? ' <span class="faint small">(you)</span>' : "") + "</div>" +
    '<div class="faint tiny">' + esc(owedText(m.repsDone, c)) + " so far, " + fmt(m.daysPosted) + (m.daysPosted === 1 ? " day posted" : " days posted") + "</div></div>" +
    badge + "</div>";
}
/* ---------- home ---------- */
function viewHome() {
  var view = document.getElementById("view");
  var cached = cacheRead("home");
  if (cached) {
    summaries = cached.data.summaries; primary = cached.data.primary;
    drawHome(cached.data.feed || [], cached.data.friends || []);
    noteStale(cached);
  } else {
    view.innerHTML = skeletonView("home");
  }
  Promise.all([refreshChallenges(), api("/api/feed").catch(function () { return { proofs: [] }; }), api("/api/friends").catch(function () { return { friends: [] }; })])
    .then(function (results) {
      updateUnreadBadge(results[2] && results[2].unreadTotal);
      cacheWrite("home", {
        summaries: summaries, primary: primary,
        feed: results[1].proofs || [], friends: (results[2] && results[2].friends) || []
      });
      if (currentRoute().name !== "home") return;
      drawHome(results[1].proofs || [], (results[2] && results[2].friends) || []);
    })
    .catch(function (err) { if (!cached && currentRoute().name === "home") errorView(err, viewHome); });
}
function drawHome(feed, friends) {
  var view = document.getElementById("view");
  var c = primary;
  var main = "";
  main += '<section class="home-hero"><div class="greeting">' + avatarHtml(me.user) +
    '<div class="grow"><h1>' + greetingWord() + ", " + esc(firstName(me.user.name)) + "</h1>" +
    '<p class="muted small">' + (c && phaseOf(c) === "active"
      ? "Day " + c.dayNumber + ". " + esc(owedText(c.repsToday, c)) + " today."
      : "Keep the streak alive with your friends.") + "</p></div></div></section>";

  if (c && c.nudgesForMe && c.nudgesForMe.length) {
    main += c.nudgesForMe.map(function (n) {
      return '<div class="nudge-banner">' + icon("bell") + "<span>" + esc(n.fromName) + " nudged you. Post your video for today.</span></div>";
    }).join("");
    api("/api/challenges/" + encodeURIComponent(c.id) + "/nudges/seen", { method: "POST", json: {} }).catch(function () {});
  }

  var reminder = localStorage.getItem("om_reminder");
  if (reminder && c && phaseOf(c) === "active") {
    var meMember = (c.members || []).filter(function (m) { return m.isMe; })[0];
    var nowTime = new Date().toTimeString().slice(0, 5);
    if (meMember && !meMember.postedToday && nowTime >= reminder) {
      main += '<div class="nudge-banner">' + icon("bell") +
        "<span>Your reminder: today's video is not in yet. Post it before the day ends.</span></div>";
    }
  }
  if (c && c.pendingApprovals && c.pendingApprovals.length) {
    main += c.pendingApprovals.map(function (a) {
      return '<div class="nudge-banner">' + icon("check") + "<span><strong>" + esc(a.name) +
        "</strong> posted proof. Watch it below and approve it so the day counts.</span></div>";
    }).join("");
  }
  if (c && c.solo && phaseOf(c) === "active") {
    main += '<div class="nudge-banner">' + icon("users") +
      "<span>It is just you in this challenge, so your proof counts when you post. Send this to one friend to hold you accountable.</span></div>";
  }
  var stripFriends = (friends || []).filter(function (f) { return f.isFriend; });
  if (stripFriends.length) {
    main += '<div class="section-head"><h2>Your people</h2><a class="small" href="#/friends" style="font-weight:800">Friends</a></div>' +
      '<div class="friends-strip">' + stripFriends.map(function (f) {
        var status = f.postedToday ? "Posted today" : "Not yet today";
        return '<a class="friend-bubble" style="' + typeStyle({ activity: f.activity || "push-ups" }) + '" href="#/friends" aria-label="' + esc(f.name) + ", " + status + '">' +
          '<span class="ring">' + avatarHtml(f) + '</span><span class="fname">' + esc(firstName(f.name)) + '</span>' +
          '<span class="fstatus' + (f.postedToday ? " done" : "") + '">' + status + "</span></a>";
      }).join("") + "</div>";
  }
  if (!summaries || !summaries.length) {
    main += '<div class="card empty"><div class="empty-ic">' + mascotSvg() + "</div>" +
      "<h2>Send this to one friend to start your streak</h2>" +
      '<p class="muted" style="margin:10px auto 6px;max-width:420px">It takes two of you. You each post a short clip every day, approve each other, and the streak grows.</p>' +
      '<p class="faint small" style="margin-bottom:18px">Your streak is 0 for now. That changes on day 1.</p>' +
      inviteCardHtml() +
      '<div class="two-actions" style="max-width:440px;margin:18px auto 0">' +
      '<button class="btn primary big" data-create>' + icon("plus", "sm") + "Create challenge</button>" +
      '<button class="btn big" data-join>Join with code</button></div></div>';
  } else {
    main += streakCardHtml(c);
    main += todayCardHtml(c);
  }

  if (feed.length) {
    main += '<div class="section-head"><h2>Proof from your people</h2><a class="small" href="#/friends" style="font-weight:700">Friends</a></div>' +
      feed.map(function (p) { return proofCardHtml(p, { showChallenge: summaries && summaries.length > 1 }); }).join("");
  } else if (summaries && summaries.length) {
    main += '<div class="section-head"><h2>Proof from your people</h2></div>' +
      '<div class="card empty"><div class="empty-ic">' + mascotSvg() + "</div>" +
      "<h3>No proof videos yet</h3>" +
      '<p class="muted small" style="margin-top:8px">When you or your friend posts today\\'s video, it shows up here.</p></div>';
  }

  if (summaries && summaries.length) {
    main += '<div class="section-head"><h2>Your challenges</h2></div>' +
      summaries.map(function (s) {
        return '<a class="challenge-row" style="' + typeStyle(s) + '" href="#/challenge/' + encodeURIComponent(s.id) + '">' +
          '<span class="type-ic">' + icon("target") + "</span>" +
          '<span class="grow"><span class="name">' + esc(s.name) + '</span><span class="sub" style="display:block">' + esc(summaryLine(s)) + "</span></span>" +
          dotGridHtml(s) +
          (s.streak ? '<span class="chip warn">' + flameSvg() + fmt(s.streak) + "</span>" : "") +
          '<span class="chev">' + icon("chevR") + "</span></a>";
      }).join("") +
      '<div class="two-actions"><button class="btn" data-create>' + icon("plus", "sm") + "Create challenge</button>" +
      '<button class="btn" data-join>Join with code</button></div>';
  }

  var rail = "";
  if (c) {
    rail = '<aside class="rail" aria-label="Streak and invite">' + streakCardHtml(c, true) +
      '<div class="card"><h3>Send this to one friend</h3>' +
      '<p class="muted small" style="margin:8px 0 4px">Send the link. They sign in and they are in.</p>' +
      '<p class="invite-code-big" style="font-size:22px">' + esc(c.inviteCode) + "</p>" +
      '<div class="copy-row"><input class="input" readonly value="' + esc(c.inviteUrl) + '" aria-label="Invite link" data-invite-input>' +
      '<button class="btn small-btn" data-copy-invite>' + icon("copy", "sm") + "Copy</button></div></div></aside>";
  }
  view.innerHTML = '<div class="home-grid"><div class="stack home-main">' + main + "</div>" + rail + "</div>";
  view.querySelectorAll(".challenge-row svg, .chip svg, .empty-ic svg").forEach(function (s) {
    if (!s.classList.contains("ic")) { s.style.width = "22px"; s.style.height = "22px"; s.style.fill = "var(--accent)"; }
  });
  wireProofCards(view);
  wireCreateJoin(view);
  wireInviteCard(view);
  view.querySelectorAll("[data-copy-invite]").forEach(function (btn) {
    btn.onclick = function () {
      var input = btn.parentElement.querySelector("[data-invite-input]");
      copyText(input.value, "Invite link copied");
    };
  });
  if (c && phaseOf(c) === "active") startCountdown(c.msToMidnight);
}
function streakCardHtml(c, compact) {
  if (!c) return "";
  var phase = phaseOf(c);
  var notPosted = (c.members || []).filter(function (m) { return !m.out && !m.postedToday; });
  var hourglass = "";
  if (phase === "active" && c.msToMidnight < 4 * 3600 * 1000 && notPosted.length) {
    var names = notPosted.map(function (m) { return m.isMe ? "You" : firstName(m.name); }).join(" and ");
    hourglass = '<div class="hourglass-note">' + icon("hourglass") + "<span>Under 4 hours left today and " +
      esc(names) + (notPosted.length === 1 && !notPosted[0].isMe ? " has" : " have") +
      " not posted. The streak is on the line.</span></div>";
  }
  var title = phase === "before" ? "Streak starts " + shortDate(c.startDate)
    : c.streak === 1 ? "1 day streak" : fmt(c.streak) + " day streak";
  var sub = phase === "before" ? "Post on day 1 and the flame lights."
    : "Post and approve each other every day. Best so far: " + fmt(c.bestStreak || c.streak) + ".";
  return '<section class="streak-card" aria-label="Your streak"><div class="streak-top">' +
    '<div class="streak-flame">' + flameSvg() + '<span class="count">' + fmt(c.streak) + "</span></div>" +
    '<div class="grow" style="min-width:0"><h2 style="font-size:22px">' + esc(title) + "</h2>" +
    '<p class="muted small" style="margin-top:3px">' + esc(sub) + "</p></div></div>" +
    tickBarHtml(c) +
    '<p class="muted small" style="margin-top:8px">' + (c.bestStreak && c.streak < c.bestStreak
      ? fmt(c.bestStreak - c.streak) + " more " + ((c.bestStreak - c.streak) === 1 ? "day" : "days") + " to beat your best."
      : "This is your best streak so far. Keep it going.") + "</p>" +
    weekRowHtml(c.week) + (compact ? "" : hourglass) + "</section>" + (compact ? hourglass : "");
}
function todayCardHtml(c) {
  if (!c) return "";
  var phase = phaseOf(c);
  var meMember = (c.members || []).filter(function (m) { return m.isMe; })[0];
  var head = '<div class="row" style="justify-content:space-between;gap:10px"><span class="chip">' + esc(c.name) + "</span>" +
    '<a class="small" href="#/challenge/' + encodeURIComponent(c.id) + '" style="font-weight:700">Challenge details</a></div>';
  if (phase === "before") {
    return '<section class="today-card stack" style="gap:14px;' + typeStyle(c) + '">' + head +
      '<div><p class="muted" style="font-weight:650">Starts ' + esc(niceDate(c.startDate)) + '</p>' +
      '<div class="reps-huge">' + fmt(c.startReps || 1) + "</div>" +
      "<p><strong>" + esc(owedUnitLine(c)) + " on day 1</strong>, then " + (c.dailyIncrease == null ? 1 : c.dailyIncrease) +
      " more " + esc(unitOf(c)) + " every day. Day " + fmt(c.durationDays || 365) + " is " + esc(owedText(c.repsOnLastDay || 365, c)) + ". Total: " + esc(owedText(c.totalReps, c)) + " each.</p></div>" +
      '<div class="member-states" style="margin:0">' + (c.members || []).map(function (m) { return memberStateHtml(c, m); }).join("") + "</div>" +
      '<p class="muted small">Send your friend the invite link from the challenge page so they are in before day 1.</p></section>';
  }
  if (phase === "finished" || c.winner) {
    var winner = (c.members || []).filter(function (m) { return m.userId === c.winner; })[0];
    return '<section class="today-card winner-card">' + head +
      '<div class="trophy">' + icon("trophy") + "</div>" +
      "<h2 style=\\"font-size:26px\\">" + (winner ? esc(winner.name) + " wins" : "It is over") + "</h2>" +
      '<p class="muted" style="margin:10px 0 20px">' + esc(c.stake || "Loser buys dinner, winner picks the place") + ".</p>" +
      '<a class="btn primary big block" href="#/challenge/' + encodeURIComponent(c.id) + '">See the result</a></section>';
  }
  var done = meMember && meMember.postedToday;
  var out = meMember && meMember.out;
  var action;
  if (out) action = '<div class="warn-box">' + icon("alert") + "<span>You missed a day, so you are out of this one. You can still watch and give kudos.</span></div>";
  else if (done) action = '<a class="btn good big block" href="#/record">' + icon("check") + "Done today. Replace video</a>";
  else action = '<a class="btn primary big block" href="#/record">' + icon("camera") + "Record proof</a>";
  return '<section class="today-card" style="' + typeStyle(c) + '">' + head +
    '<div class="today-top" style="margin-top:16px"><div><p class="muted" style="font-weight:650">Today you owe</p>' +
    '<div class="reps-huge">' + fmt(c.repsToday) + "</div>" +
    '<p style="font-weight:750;font-size:18px">' + esc(owedUnitLine(c)) + "</p></div>" +
    ringHtml(c.dayNumber, c.durationDays) + "</div>" +
    '<p class="countdown">' + icon("clock") + '<span>Post your video for today. <span class="time" data-countdown></span> left</span></p>' +
    '<div class="member-states">' + (c.members || []).map(function (m) { return memberStateHtml(c, m); }).join("") + "</div>" +
    action + "</section>";
}
function wireCreateJoin(root) {
  root.querySelectorAll("[data-create]").forEach(function (b) { b.onclick = function () { openCreateSheet(); }; });
  root.querySelectorAll("[data-join]").forEach(function (b) { b.onclick = openJoinSheet; });
}

/* ---------- create and join sheets ---------- */
var CHALLENGE_PRESETS = [
  { id: "pushups", label: "Push-ups", icon: "dumbbell", activity: "push-ups", unit: "push-ups",
    name: "One More 2027", startReps: 1, dailyIncrease: 1, durationDays: 365, startDate: "2027-01-01" },
  { id: "coding", label: "Coding", icon: "code", activity: "coding", unit: "minutes",
    name: "Coding every day", startReps: 30, dailyIncrease: 5, durationDays: 30 },
  { id: "reading", label: "Reading", icon: "book", activity: "reading", unit: "pages",
    name: "Reading every day", startReps: 10, dailyIncrease: 1, durationDays: 30 },
  { id: "gym", label: "Gym", icon: "target", activity: "gym", unit: "minutes",
    name: "Gym every day", startReps: 30, dailyIncrease: 0, durationDays: 30 },
  { id: "study", label: "Study", icon: "study", activity: "studying", unit: "minutes",
    name: "Study every day", startReps: 30, dailyIncrease: 5, durationDays: 30 },
  { id: "running", label: "Running", icon: "run", activity: "running", unit: "km",
    name: "Running every day", startReps: 2, dailyIncrease: 0, durationDays: 30 },
  { id: "writing", label: "Writing", icon: "pen", activity: "writing", unit: "words",
    name: "Writing every day", startReps: 200, dailyIncrease: 50, durationDays: 30 },
  { id: "custom", label: "Custom", icon: "plus", activity: "", unit: "",
    name: "", startReps: 10, dailyIncrease: 0, durationDays: 30 }
];
function openCreateSheet(opponent) {
  if (opponent && opponent.userId) pendingOpponent = opponent;
  var chosenOpponent = pendingOpponent;
  pendingOpponent = null;
  var todayStr = new Date().toLocaleDateString("en-CA");
  var sheet = openSheet(
    sheetHead("Create a challenge") +
    '<div id="create-step-1">' +
    '<p class="muted small">What is the challenge? Pick one, or make your own. Proof is still a video every day.</p>' +
    '<p class="step-note">Step 1 of 2</p>' +
    '<div class="preset-grid">' + CHALLENGE_PRESETS.map(function (preset) {
      return '<button type="button" class="preset" style="' + typeStyle({ activity: preset.activity || preset.label }) + '" data-preset="' + preset.id + '" aria-pressed="false">' +
        '<span class="preset-ic">' + icon(preset.icon) + "</span>" + esc(preset.label) + "</button>";
    }).join("") + "</div>" +
    (chosenOpponent
      ? '<div class="nudge-banner" style="margin-top:16px">' + icon("users") + "<span>Challenging <strong>" +
        esc(chosenOpponent.name) + "</strong>. They get an invite in the app to accept.</span></div>"
      : "") +
    "</div>" +
    '<div id="create-step-2" hidden>' +
    '<p class="step-note">Step 2 of 2</p>' +
    '<form id="create-form" class="form-grid" novalidate>' +
    '<div><label class="field" for="f-name">Challenge name</label><input class="input" id="f-name" required maxlength="80" placeholder="Give it a name"></div>' +
    '<div class="form-2"><div><label class="field" for="f-activity">Activity</label>' +
    '<input class="input" id="f-activity" required maxlength="40" placeholder="coding, push-ups, anything"></div>' +
    '<div><label class="field" for="f-unit">Unit</label>' +
    '<input class="input" id="f-unit" required maxlength="30" list="unit-options" placeholder="minutes, pages, reps">' +
    '<datalist id="unit-options"><option value="push-ups"></option><option value="minutes"></option>' +
    '<option value="pages"></option><option value="problems"></option><option value="km"></option>' +
    '<option value="reps"></option><option value="words"></option></datalist></div></div>' +
    '<div class="form-2"><div><label class="field" for="f-reps">Amount on day 1</label><input class="input" type="number" id="f-reps" min="1" max="100000" required></div>' +
    '<div><label class="field" for="f-increase">Extra each day</label><input class="input" type="number" id="f-increase" min="0" max="10000" required>' +
    '<p class="faint tiny" style="margin-top:6px">0 means the same amount every day.</p></div></div>' +
    '<div class="form-2"><div><label class="field" for="f-start">Start date</label><input class="input" type="date" id="f-start" required></div>' +
    '<div><label class="field" for="f-days">Number of days</label><input class="input" type="number" id="f-days" min="1" max="365" required></div></div>' +
    '<div><label class="field" for="f-opponent">Opponent</label>' +
    '<select class="input" id="f-opponent"><option value="">Invite link only, I will send it myself</option></select>' +
    '<p class="faint tiny" style="margin-top:6px">Pick a friend and they get an invite in the app to accept.</p></div>' +
    '<div><label class="field" for="f-stake">What the loser owes</label><input class="input" id="f-stake" value="Loser buys dinner, winner picks the place" maxlength="140"></div>' +
    '<div><label class="field" for="f-tz">Timezone for the daily deadline</label>' +
    '<select class="input" id="f-tz"><option selected>Africa/Lagos</option><option>Africa/Accra</option><option>Europe/London</option><option>America/New_York</option><option>Asia/Dubai</option><option>UTC</option></select></div>' +
    '<p class="muted small" id="f-total"></p><div id="f-error"></div>' +
    '<button type="submit" class="btn primary big block" id="f-submit">Create challenge</button>' +
    '<button type="button" class="btn block" id="f-back">Back to challenge types</button></form></div>',
    "Create a challenge");

  // Fill the opponent list from real friends.
  api("/api/friends").then(function (data) {
    var select = sheet.querySelector("#f-opponent");
    if (!select) return;
    (data.friends || []).filter(function (f) { return f.isFriend; }).forEach(function (f) {
      var option = document.createElement("option");
      option.value = f.userId;
      option.textContent = f.name + (f.username ? " (@" + f.username + ")" : "");
      select.appendChild(option);
    });
    if (chosenOpponent) select.value = chosenOpponent.userId;
  }).catch(function () {});

  function updateTotal() {
    var reps = Number(sheet.querySelector("#f-reps").value) || 0;
    var inc = Number(sheet.querySelector("#f-increase").value) || 0;
    var days = Math.min(365, Math.max(1, Number(sheet.querySelector("#f-days").value) || 1));
    var activity = sheet.querySelector("#f-activity").value.trim() || "your activity";
    var unit = sheet.querySelector("#f-unit").value.trim() || activity;
    var last = reps + (days - 1) * inc;
    var total = days * (reps + last) / 2;
    sheet.querySelector("#f-total").textContent =
      days + (days === 1 ? " day. " : " days. ") + "Day " + days + " is " +
      owedText(last, { activity: activity, unit: unit }) + ". Total: " +
      owedText(total, { activity: activity, unit: unit }) + " each.";
  }
  ["#f-reps", "#f-increase", "#f-days", "#f-activity", "#f-unit"].forEach(function (sel) {
    sheet.querySelector(sel).addEventListener("input", updateTotal);
  });

  sheet.querySelectorAll("[data-preset]").forEach(function (btn) {
    btn.onclick = function () {
      var preset = CHALLENGE_PRESETS.filter(function (x) { return x.id === btn.getAttribute("data-preset"); })[0];
      sheet.querySelectorAll("[data-preset]").forEach(function (b) { b.setAttribute("aria-pressed", "false"); });
      btn.setAttribute("aria-pressed", "true");
      sheet.querySelector("#f-name").value = preset.name;
      sheet.querySelector("#f-activity").value = preset.activity;
      sheet.querySelector("#f-unit").value = preset.unit;
      sheet.querySelector("#f-reps").value = preset.startReps;
      sheet.querySelector("#f-increase").value = preset.dailyIncrease;
      sheet.querySelector("#f-days").value = preset.durationDays;
      sheet.querySelector("#f-start").value = preset.startDate || todayStr;
      sheet.querySelector("#create-step-1").hidden = true;
      sheet.querySelector("#create-step-2").hidden = false;
      updateTotal();
      var focusTarget = preset.id === "custom"
        ? sheet.querySelector("#f-activity") : sheet.querySelector("#f-name");
      setTimeout(function () { focusTarget.focus(); }, 30);
    };
  });
  sheet.querySelector("#f-back").onclick = function () {
    sheet.querySelector("#create-step-2").hidden = true;
    sheet.querySelector("#create-step-1").hidden = false;
  };

  sheet.querySelector("#create-form").onsubmit = function (e) {
    e.preventDefault();
    var btn = sheet.querySelector("#f-submit");
    var name = sheet.querySelector("#f-name").value.trim();
    var activity = sheet.querySelector("#f-activity").value.trim();
    var unit = sheet.querySelector("#f-unit").value.trim();
    var errorBox = sheet.querySelector("#f-error");
    if (!name) { errorBox.innerHTML = '<p class="form-err">Give the challenge a name.</p>'; return; }
    if (!activity) { errorBox.innerHTML = '<p class="form-err">Type the activity. Coding, reading, anything.</p>'; return; }
    if (!unit) { errorBox.innerHTML = '<p class="form-err">Type the unit, like minutes or pages.</p>'; return; }
    btn.disabled = true;
    btn.textContent = "Creating...";
    var opponentId = sheet.querySelector("#f-opponent").value;
    api("/api/challenges", { method: "POST", json: {
      name: name,
      activity: activity,
      unit: unit,
      exercise: activity,
      startDate: sheet.querySelector("#f-start").value,
      startReps: Number(sheet.querySelector("#f-reps").value),
      dailyIncrease: Number(sheet.querySelector("#f-increase").value),
      durationDays: Number(sheet.querySelector("#f-days").value),
      stake: sheet.querySelector("#f-stake").value.trim(),
      timezone: sheet.querySelector("#f-tz").value,
      opponentUserId: opponentId || null
    }}).then(function (r) {
      closeSheet();
      toast(r.inviteSentTo
        ? "Challenge created. " + firstName(r.inviteSentTo.name) + " has an invite to accept."
        : "Challenge created. Send this to one friend.");
      setSelectedChallengeId(r.id);
      location.hash = "#/challenge/" + r.id;
      if (currentRoute().name === "challenge") route();
    }).catch(function (err) {
      btn.disabled = false;
      btn.textContent = "Create challenge";
      errorBox.innerHTML = '<p class="form-err">' + esc(err.message) + "</p>";
    });
  };
}
function openJoinSheet() {
  var sheet = openSheet(
    sheetHead("Join with a code") +
    '<p class="muted small">Your friend has a code on their challenge page, like K7QX2M. Type it here and you are in.</p>' +
    '<form id="join-form" class="form-grid" novalidate>' +
    '<div><label class="field" for="join-code">Invite code</label>' +
    '<input class="input" id="join-code" autocomplete="off" autocapitalize="characters" placeholder="K7QX2M" style="text-transform:uppercase;letter-spacing:2px;font-weight:800"></div>' +
    '<div id="join-error"></div>' +
    '<button type="submit" class="btn primary big block" id="join-submit">Join challenge</button></form>',
    "Join with a code");
  sheet.querySelector("#join-form").onsubmit = function (e) {
    e.preventDefault();
    var code = sheet.querySelector("#join-code").value.trim().toUpperCase();
    if (!code) {
      sheet.querySelector("#join-error").innerHTML = '<p class="form-err">Type the code your friend sent you.</p>';
      return;
    }
    var btn = sheet.querySelector("#join-submit");
    btn.disabled = true;
    btn.textContent = "Joining...";
    api("/api/challenges/join", { method: "POST", json: { code: code } })
      .then(function (r) {
        closeSheet();
        toast("You are in. Short clip every day.");
        setSelectedChallengeId(r.id);
        location.hash = "#/challenge/" + r.id;
      })
      .catch(function (err) {
        btn.disabled = false;
        btn.textContent = "Join challenge";
        sheet.querySelector("#join-error").innerHTML = '<p class="form-err">' + esc(err.message) + "</p>";
      });
  };
}
/* ---------- friends ---------- */
function viewFriends() {
  var view = document.getElementById("view");
  var cached = cacheRead("friends");
  if (cached) { drawFriends(cached.data); noteStale(cached); }
  else view.innerHTML = skeletonView("list");
  api("/api/friends").then(function (data) {
    updateUnreadBadge(data.unreadTotal);
    cacheWrite("friends", data);
    if (currentRoute().name !== "friends") return;
    drawFriends(data);
  }).catch(function (err) { if (!cached && currentRoute().name === "friends") errorView(err, viewFriends); });
}
function drawFriends(data) {
  var view = document.getElementById("view");
  var friends = data.friends || [];
  var challenges = data.challenges || [];
  var pending = data.pendingInvites || [];
  var sent = data.sentInvites || [];
  var html = '<div class="stack"><div><h1>Friends</h1>' +
    '<p class="muted" style="margin-top:6px">Your people, their streaks, and whether today\\'s video is in.</p></div>';

  html += inviteCardHtml();

  if (pending.length) {
    html += '<div class="section-head"><h2>Challenges waiting for you</h2></div>' +
      pending.map(function (inv) {
        return '<div class="card"><div class="row">' + avatarHtml({ name: inv.fromName, picture: inv.fromPicture }) +
          '<div class="grow" style="min-width:0"><div style="font-weight:800">' + esc(inv.fromName) + " challenged you</div>" +
          '<div class="muted small">' + esc(inv.challengeName) + ". Day 1 is " + esc(owedText(inv.startReps, inv)) +
          ", then " + inv.dailyIncrease + " more " + esc(unitOf(inv)) + " every day for " + fmt(inv.durationDays) + " days.</div>" +
          '<div class="muted small">Starts ' + esc(shortDate(inv.startDate)) + ". " + esc(inv.stake || "") + "</div></div></div>" +
          '<div class="two-actions" style="margin-top:16px">' +
          '<button class="btn primary" data-accept-invite="' + esc(inv.id) + '">' + icon("check", "sm") + "Accept challenge</button>" +
          '<button class="btn secondary" data-decline-invite="' + esc(inv.id) + '">Decline</button></div></div>';
      }).join("");
  }
  if (sent.length) {
    html += sent.map(function (inv) {
      return '<div class="nudge-banner">' + icon("clock") + "<span>Waiting for <strong>" + esc(inv.toName) +
        "</strong> to accept <strong>" + esc(inv.challengeName) + "</strong>.</span></div>";
    }).join("");
  }

  if (!friends.length) {
    html += '<div class="card empty"><div class="empty-ic">' + mascotSvg() + "</div>" +
      "<h2>No friends yet</h2>" +
      '<p class="muted" style="margin:10px auto 22px;max-width:420px">Send this to one friend, using your link above. When they make an account, you become friends here and you can challenge each other.</p>' +
      '<div class="two-actions" style="max-width:440px;margin:0 auto">' +
      '<button class="btn primary big" data-create>' + icon("plus", "sm") + "Create challenge</button>" +
      '<button class="btn big" data-join>Join with code</button></div></div>';
  } else {
    html += '<div class="section-head"><h2>Your friends</h2></div>' +
      friends.map(function (f) {
        var shared = (f.challenges || []).map(function (c) { return c.name; }).join(", ");
        var firstChallenge = (f.challenges || [])[0];
        var status = f.postedToday
          ? '<span class="chip done">' + icon("check", "sm") + "Posted today</span>"
          : '<span class="chip warn">' + icon("clock", "sm") + "Not yet today</span>";
        var streakChip = f.streak
          ? '<span class="chip warn">' + flameSvg() + fmt(f.streak) + " day streak</span>" : "";
        var actions = "";
        if (f.isFriend) {
          actions += '<a class="btn small-btn" href="#/chat/' + encodeURIComponent(f.userId) + '">' +
            icon("message", "sm") + "Chat" +
            (f.unread ? ' <span class="unread-badge">' + fmt(f.unread) + "</span>" : "") + "</a>";
          actions += '<button class="btn primary small-btn" data-challenge-friend="' + esc(f.userId) +
            '" data-friend-name="' + esc(f.name) + '">' + icon("target", "sm") + "Challenge</button>";
        } else {
          actions += '<button class="btn small-btn" data-add-friend="' + esc(f.userId) + '">' +
            icon("userPlus", "sm") + "Add friend</button>";
        }
        if (firstChallenge && !f.postedToday) {
          actions += '<button class="btn small-btn secondary" data-nudge="' + esc(f.userId) +
            '" data-challenge="' + esc(firstChallenge.id) + '">' + icon("bell", "sm") + "Nudge</button>";
        }
        return '<div class="card friend-card">' + avatarHtml(f) +
          '<div class="grow" style="min-width:0"><div class="name">' + esc(f.name) + "</div>" +
          (f.username ? '<div class="username-line small">@' + esc(f.username) + "</div>" : "") +
          (f.bio ? '<div class="muted small" style="margin-top:2px">' + esc(f.bio) + "</div>" : "") +
          '<div class="sub">' + fmt(f.daysPosted) + (f.daysPosted === 1 ? " day posted" : " days posted") +
          (shared ? "<br>" + esc(shared) : "") + "</div>" +
          '<div style="margin-top:9px;display:flex;gap:8px;flex-wrap:wrap">' + status + streakChip + "</div></div>" +
          '<div class="friend-actions">' + actions + "</div></div>";
      }).join("");
  }

  if (challenges.length) {
    html += '<div class="section-head"><h2>Challenge invite links</h2></div>' +
      '<p class="muted small" style="margin-top:-8px">These links put someone straight into that challenge. Your personal link above just makes you friends first.</p>' +
      challenges.map(function (c) {
        return '<div class="card"><div class="row"><div class="grow"><h3>' + esc(c.name) + "</h3>" +
          '<p class="muted small">' + fmt(c.memberCount) + (c.memberCount === 1 ? " person" : " people") + " in so far</p></div>" +
          '<span class="invite-code-big" style="font-size:20px">' + esc(c.inviteCode) + "</span></div>" +
          '<div class="copy-row"><input class="input" readonly value="' + esc(c.inviteUrl) + '" aria-label="Invite link for ' + esc(c.name) + '" data-invite-input>' +
          '<button class="btn" data-copy-invite>' + icon("copy", "sm") + "Copy link</button>" +
          '<button class="btn" data-copy-code="' + esc(c.inviteCode) + '">Copy code</button></div></div>';
      }).join("");
  }
  html += "</div>";
  view.innerHTML = html;
  view.querySelectorAll(".chip svg").forEach(function (svg) {
    if (!svg.classList.contains("ic")) { svg.style.width = "15px"; svg.style.height = "15px"; svg.style.fill = "var(--accent)"; }
  });
  wireCreateJoin(view);
  wireInviteCard(view);
  view.querySelectorAll("[data-copy-invite]").forEach(function (btn) {
    btn.onclick = function () { copyText(btn.parentElement.querySelector("[data-invite-input]").value, "Invite link copied"); };
  });
  view.querySelectorAll("[data-copy-code]").forEach(function (btn) {
    btn.onclick = function () { copyText(btn.getAttribute("data-copy-code"), "Code copied"); };
  });
  view.querySelectorAll("[data-nudge]").forEach(function (btn) {
    btn.onclick = function () {
      btn.disabled = true;
      vibrate(12);
      api("/api/challenges/" + encodeURIComponent(btn.getAttribute("data-challenge")) + "/nudge",
        { method: "POST", json: { toUserId: btn.getAttribute("data-nudge") } })
        .then(function () { btn.innerHTML = icon("check", "sm") + "Nudged"; toast("Nudge sent"); })
        .catch(function (err) { btn.disabled = false; toast(err.message, true); });
    };
  });
  view.querySelectorAll("[data-challenge-friend]").forEach(function (btn) {
    btn.onclick = function () {
      openCreateSheet({ userId: btn.getAttribute("data-challenge-friend"), name: btn.getAttribute("data-friend-name") });
    };
  });
  view.querySelectorAll("[data-add-friend]").forEach(function (btn) {
    btn.onclick = function () {
      btn.disabled = true;
      api("/api/friends/add", { method: "POST", json: { userId: btn.getAttribute("data-add-friend") } })
        .then(function (r) {
          toast("You and " + firstName(r.friend.name) + " are friends now.");
          viewFriends();
        })
        .catch(function (err) { btn.disabled = false; toast(err.message, true); });
    };
  });
  view.querySelectorAll("[data-accept-invite]").forEach(function (btn) {
    btn.onclick = function () {
      btn.disabled = true;
      btn.textContent = "Accepting...";
      api("/api/challenge-invites/" + encodeURIComponent(btn.getAttribute("data-accept-invite")) + "/accept",
        { method: "POST", json: {} })
        .then(function (r) {
          toast("You are in. Short clip every day.");
          setSelectedChallengeId(r.challengeId);
          location.hash = "#/challenge/" + r.challengeId;
        })
        .catch(function (err) { btn.disabled = false; toast(err.message, true); viewFriends(); });
    };
  });
  view.querySelectorAll("[data-decline-invite]").forEach(function (btn) {
    btn.onclick = function () {
      btn.disabled = true;
      api("/api/challenge-invites/" + encodeURIComponent(btn.getAttribute("data-decline-invite")) + "/decline",
        { method: "POST", json: {} })
        .then(function () { toast("Invite declined"); viewFriends(); })
        .catch(function (err) { btn.disabled = false; toast(err.message, true); });
    };
  });
}

/* ---------- record ---------- */
var recordFile = null;
var recordUrl = null;
/* ---------- friends chat ---------- */
var chatTimer = null;
function stopChatPoll() { if (chatTimer) { clearInterval(chatTimer); chatTimer = null; } }
function viewChat(friendId) {
  var view = document.getElementById("view");
  view.innerHTML = skeletonView("list");
  function load(scroll) {
    return api("/api/chat/" + encodeURIComponent(friendId)).then(function (data) {
      if (currentRoute().name !== "chat") { stopChatPoll(); return; }
      drawChat(friendId, data, scroll);
    });
  }
  load(true).catch(function (err) { errorView(err, function () { viewChat(friendId); }); });
  stopChatPoll();
  chatTimer = setInterval(function () {
    if (currentRoute().name !== "chat") { stopChatPoll(); return; }
    if (document.activeElement && document.activeElement.id === "chat-input"
      && document.activeElement.value) return;
    load(false).catch(function () {});
  }, 8000);
}
function drawChat(friendId, data, scroll) {
  var view = document.getElementById("view");
  var f = data.friend;
  var msgs = data.messages || [];
  var list = msgs.length
    ? msgs.map(function (m) {
        return '<div class="chat-msg ' + (m.mine ? "mine" : "theirs") + '">' + esc(m.body) +
          '<span class="chat-time">' + esc(timeAgo(m.createdAt)) + "</span></div>";
      }).join("")
    : '<div class="card empty"><div class="empty-ic">' + mascotSvg() + "</div>" +
      "<h3>Say hello to " + esc(firstName(f.name)) + "</h3>" +
      '<p class="muted small" style="margin-top:8px">Talk about the challenge, or just check in. A nudge with words.</p></div>';
  view.innerHTML = '<div class="stack chat-page" style="gap:14px">' +
    '<div class="row"><a class="icon-btn" href="#/friends" aria-label="Back to Friends">' + icon("chevL") + "</a>" +
    avatarHtml(f, "sm") +
    '<div class="grow"><h1 style="font-size:21px">' + esc(f.name) + "</h1>" +
    (f.username ? '<p class="faint small">@' + esc(f.username) + "</p>" : "") + "</div>" +
    '<button class="btn small-btn secondary" id="chat-report">Report a problem</button></div>' +
    '<div class="chat-wrap" id="chat-list">' + list + "</div>" +
    '<form class="chat-bar" id="chat-form"><input class="input" id="chat-input" maxlength="1000" ' +
    'placeholder="Message ' + esc(firstName(f.name)) + '" autocomplete="off" aria-label="Message">' +
    '<button class="btn primary" type="submit" id="chat-send">Send</button></form></div>';
  if (scroll) window.scrollTo(0, document.body.scrollHeight);
  document.getElementById("chat-report").onclick = function () { openBugSheet("Friends"); };
  document.getElementById("chat-form").onsubmit = function (e) {
    e.preventDefault();
    var input = document.getElementById("chat-input");
    var text = input.value.trim();
    if (!text) return;
    var btn = document.getElementById("chat-send");
    btn.disabled = true;
    api("/api/chat/" + encodeURIComponent(friendId), { method: "POST", json: { body: text } })
      .then(function () { input.value = ""; btn.disabled = false; viewChat(friendId); })
      .catch(function (err) { btn.disabled = false; toast(err.message, true); });
  };
}

function viewRecord() {
  var view = document.getElementById("view");
  view.innerHTML = skeletonView("list");
  refreshChallenges().then(function () {
    if (currentRoute().name !== "record") return;
    drawRecord();
  }).catch(function (err) { if (currentRoute().name === "record") errorView(err, viewRecord); });
}
function drawRecord() {
  var view = document.getElementById("view");
  recordFile = null;
  if (recordUrl) { URL.revokeObjectURL(recordUrl); recordUrl = null; }
  var active = (summaries || []).filter(function (s) { return phaseOf(s) === "active"; });
  if (!summaries || !summaries.length) {
    view.innerHTML = '<div class="stack"><h1>Record proof</h1>' +
      '<div class="card empty"><div class="empty-ic">' + icon("camera", "lg") + "</div>" +
      "<h2>No challenge yet</h2>" +
      '<p class="muted" style="margin:10px auto 22px;max-width:420px">Create a challenge or join your friend\\'s first. Then this is where you post your short clip every day.</p>' +
      '<div class="two-actions" style="max-width:440px;margin:0 auto">' +
      '<button class="btn primary big" data-create>' + icon("plus", "sm") + "Create challenge</button>" +
      '<button class="btn big" data-join>Join with code</button></div></div></div>';
    wireCreateJoin(view);
    return;
  }
  if (!active.length) {
    var c0 = primary;
    var msg = c0 && phaseOf(c0) === "before"
      ? "Your challenge starts " + niceDate(c0.startDate) + ". Day 1 is " + owedText(c0.startReps || 1, c0) + ". Come back then and post the video here."
      : "There is no active challenge to post to right now.";
    view.innerHTML = '<div class="stack"><h1>Record proof</h1>' +
      '<div class="card empty"><div class="empty-ic">' + icon("calendar", "lg") + "</div>" +
      "<h2>Nothing to record today</h2>" +
      '<p class="muted" style="margin:10px auto 0;max-width:440px">' + esc(msg) + "</p></div></div>";
    return;
  }
  var chosen = pickPrimary(active);
  var selector = "";
  if (active.length > 1) {
    selector = '<div><label class="field" for="record-challenge">Challenge</label>' +
      '<select class="input" id="record-challenge">' + active.map(function (s) {
        return '<option value="' + esc(s.id) + '"' + (s.id === chosen.id ? " selected" : "") + ">" + esc(s.name) + "</option>";
      }).join("") + "</select></div>";
  }
  view.innerHTML = '<div class="stack"><div><h1>Record proof</h1>' +
    '<p class="muted" style="margin-top:6px" id="record-sub"></p></div>' +
    selector +
    '<div id="record-replace"></div>' +
    '<div class="camera-area" id="camera-area">' +
    '<div class="cam-ic">' + icon("camera") + "</div>" +
    '<h2 id="record-owed"></h2>' +
    '<p class="muted" style="margin:8px auto 22px;max-width:400px">Short clip. Ten seconds is enough. Prop the phone up, hit record, one take is fine.</p>' +
    '<button class="btn primary big block" id="record-btn" style="max-width:420px;margin:0 auto">' + icon("video") + "Record video</button>" +
    '<button class="btn block" id="choose-btn" style="max-width:420px;margin:10px auto 0">Choose a video instead</button>' +
    '<p class="faint small" style="margin-top:16px">Short clip, ten seconds is enough. Videos up to 20MB, and a short clip is usually well under that.</p></div>' +
    '<div id="preview-slot"></div>' +
    '<div><label class="field" for="proof-note">Note for your friend (optional)</label>' +
    '<input class="input" id="proof-note" maxlength="140" placeholder="For example: nearly gave up at the end"></div>' +
    '<div id="upload-slot"></div><div id="record-error"></div>' +
    '<button class="btn primary big block" id="post-btn" disabled>Post today\\'s proof</button>' +
    '<input type="file" id="record-input" accept="video/*" capture="environment" hidden>' +
    '<input type="file" id="choose-input" accept="video/*" hidden></div>';

  var current = chosen;
  function syncChallenge() {
    document.getElementById("record-sub").textContent =
      current.name + ". Day " + current.dayNumber + " of " + (current.durationDays || 365) + ".";
    document.getElementById("record-owed").textContent =
      "Today: " + owedText(current.repsToday, current);
    document.getElementById("record-replace").innerHTML = current.postedToday
      ? '<div class="warn-box">' + icon("alert") + "<span>You already posted today. Posting again replaces today's video.</span></div>"
      : "";
    document.getElementById("post-btn").textContent = current.postedToday ? "Replace today's proof" : "Post today's proof";
  }
  syncChallenge();
  var sel = document.getElementById("record-challenge");
  if (sel) sel.onchange = function () {
    current = active.filter(function (s) { return s.id === sel.value; })[0] || current;
    setSelectedChallengeId(current.id);
    syncChallenge();
  };
  var recordInput = document.getElementById("record-input");
  var chooseInput = document.getElementById("choose-input");
  document.getElementById("record-btn").onclick = function () { vibrate(15); recordInput.click(); };
  document.getElementById("choose-btn").onclick = function () { chooseInput.click(); };
  [recordInput, chooseInput].forEach(function (input) {
    input.onchange = function () {
      if (input.files && input.files[0]) pickRecordFile(input.files[0]);
      input.value = "";
    };
  });
  function pickRecordFile(file) {
    var errBox = document.getElementById("record-error");
    errBox.innerHTML = "";
    if (file.size > 20 * 1024 * 1024) {
      recordFile = null;
      document.getElementById("post-btn").disabled = true;
      errBox.innerHTML = '<p class="form-err">This video is ' + (file.size / 1048576).toFixed(1) +
        "MB. The limit is 20MB. Record a shorter one or lower the camera quality and try again.</p>";
      return;
    }
    recordFile = file;
    if (recordUrl) URL.revokeObjectURL(recordUrl);
    recordUrl = URL.createObjectURL(file);
    document.getElementById("preview-slot").innerHTML =
      '<div class="card" style="padding:16px"><video class="preview-video" controls playsinline src="' + recordUrl + '"></video>' +
      '<div class="row" style="margin-top:14px"><p class="muted small grow">' + esc(file.name || "Your video") + ", " +
      (file.size / 1048576).toFixed(1) + 'MB. Watch it back, then post.</p>' +
      '<button class="btn small-btn" id="retake-btn">Retake</button></div></div>';
    document.getElementById("camera-area").style.display = "none";
    document.getElementById("post-btn").disabled = false;
    document.getElementById("retake-btn").onclick = function () {
      recordFile = null;
      document.getElementById("preview-slot").innerHTML = "";
      document.getElementById("camera-area").style.display = "";
      document.getElementById("post-btn").disabled = true;
    };
  }
  document.getElementById("post-btn").onclick = function () {
    if (!recordFile) return;
    var btn = document.getElementById("post-btn");
    var errBox = document.getElementById("record-error");
    btn.disabled = true;
    btn.textContent = "Posting...";
    errBox.innerHTML = "";
    var form = new FormData();
    form.append("video", recordFile);
    form.append("note", document.getElementById("proof-note").value.trim());
    var xhr = new XMLHttpRequest();
    xhr.open("POST", "/api/challenges/" + encodeURIComponent(current.id) + "/proof");
    xhr.setRequestHeader("x-csrf-token", csrf());
    xhr.upload.onprogress = function (e) {
      if (!e.lengthComputable) return;
      var pct = Math.round(e.loaded / e.total * 100);
      document.getElementById("upload-slot").innerHTML =
        '<div><div class="progress-track" role="progressbar" aria-valuenow="' + pct + '" aria-valuemin="0" aria-valuemax="100">' +
        '<div class="progress-fill" style="width:' + pct + '%"></div></div>' +
        '<p class="muted small" style="margin-top:8px">Uploading your video, ' + pct + "%</p></div>";
    };
    xhr.onload = function () {
      if (xhr.status >= 200 && xhr.status < 300) {
        vibrate([15, 40, 15]);
        openCelebration(current);
      } else {
        var msg = "Upload failed. Try again.";
        try { msg = JSON.parse(xhr.responseText).error || msg; } catch (e) {}
        fail(msg);
      }
    };
    xhr.onerror = function () { fail("Upload failed. Check your connection and try again."); };
    function fail(msg) {
      document.getElementById("upload-slot").innerHTML = "";
      errBox.innerHTML = '<p class="form-err">' + esc(msg) + "</p>";
      btn.disabled = false;
      syncChallenge();
    }
    xhr.send(form);
  };
}
function openCelebration(c) {
  var sheet = openSheet(
    '<div class="celebrate">' + mascotSvg() +
    '<div class="big-day" data-count-up="' + c.dayNumber + '">' + fmt(c.dayNumber) + '</div><div class="day-word">day streak</div>' +
    '<p class="muted" style="margin:14px auto 4px;max-width:340px">Proof posted. Day ' + fmt(c.dayNumber) +
    " is in the bag. See you tomorrow for one more.</p>" +
    weekRowHtml(c.week) +
    '<button class="btn primary big block" id="celebrate-done" style="margin-top:22px">Back to Home</button></div>',
    "Proof posted");
  var bigDay = sheet.querySelector("[data-count-up]");
  if (bigDay && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    var target = Number(bigDay.getAttribute("data-count-up")) || 0;
    var started = performance.now();
    var stepCount = function (now) {
      var t = Math.min(1, (now - started) / 450);
      bigDay.textContent = fmt(Math.round(target * (1 - Math.pow(1 - t, 3))));
      if (t < 1) requestAnimationFrame(stepCount);
    };
    requestAnimationFrame(stepCount);
  }
  var pill = document.querySelector(".streak-pill");
  if (pill) { pill.classList.remove("pulse"); void pill.offsetWidth; pill.classList.add("pulse"); }
  sheet.querySelector("#celebrate-done").onclick = function () {
    closeSheet();
    location.hash = "#/home";
    if (currentRoute().name === "home") route();
  };
}
/* ---------- history ---------- */
var historyState = { challengeId: null, month: null, data: null, full: null };
function viewHistory() {
  var view = document.getElementById("view");
  view.innerHTML = skeletonView("list");
  refreshChallenges().then(function () {
    if (currentRoute().name !== "history") return;
    if (!summaries || !summaries.length) {
      view.innerHTML = '<div class="stack"><h1>History</h1>' +
        '<div class="card empty"><div class="empty-ic">' + icon("calendar", "lg") + "</div>" +
        "<h2>No challenge yet</h2>" +
        '<p class="muted" style="margin:10px auto 22px;max-width:420px">Once you are in a challenge, every day lands on this calendar. Green means everyone posted.</p>' +
        '<div class="two-actions" style="max-width:440px;margin:0 auto">' +
        '<button class="btn primary big" data-create>' + icon("plus", "sm") + "Create challenge</button>" +
        '<button class="btn big" data-join>Join with code</button></div></div></div>';
      wireCreateJoin(view);
      return;
    }
    var chosen = pickPrimary(summaries);
    return loadHistory(chosen.id);
  }).catch(function (err) { if (currentRoute().name === "history") errorView(err, viewHistory); });
}
function loadHistory(challengeId) {
  var view = document.getElementById("view");
  var cached = cacheRead("history-" + challengeId);
  if (cached) {
    historyState.challengeId = challengeId;
    historyState.full = cached.data.full;
    historyState.data = cached.data.data;
    historyState.month = (cached.data.full.today || new Date().toISOString().slice(0, 10)).slice(0, 7);
    drawHistory();
    noteStale(cached);
  } else {
    view.innerHTML = skeletonView("list");
  }
  return Promise.all([
    api("/api/challenges/" + encodeURIComponent(challengeId)),
    api("/api/challenges/" + encodeURIComponent(challengeId) + "/history")
  ]).then(function (results) {
    if (currentRoute().name !== "history") return;
    historyState.challengeId = challengeId;
    historyState.full = results[0];
    historyState.data = results[1];
    var today = results[0].today || new Date().toISOString().slice(0, 10);
    historyState.month = today.slice(0, 7);
    cacheWrite("history-" + challengeId, { full: results[0], data: results[1] });
    drawHistory();
  }).catch(function (err) { if (!cached && currentRoute().name === "history") errorView(err, viewHistory); });
}
function drawHistory() {
  var view = document.getElementById("view");
  var c = historyState.full;
  var data = historyState.data;
  var byDate = {};
  (data.days || []).forEach(function (d) { byDate[d.date] = d; });
  var today = c.today || new Date().toISOString().slice(0, 10);
  var selector = "";
  if (summaries && summaries.length > 1) {
    selector = '<div><label class="field" for="history-challenge">Challenge</label>' +
      '<select class="input" id="history-challenge">' + summaries.map(function (s) {
        return '<option value="' + esc(s.id) + '"' + (s.id === c.id ? " selected" : "") + ">" + esc(s.name) + "</option>";
      }).join("") + "</select></div>";
  }
  var daysPosted = 0;
  (data.days || []).forEach(function (d) {
    if ((d.members || []).some(function (m) { return m.proof && me.user && m.userId === me.user.id; })) daysPosted++;
  });
  var monthDate = new Date(historyState.month + "-15T12:00:00Z");
  var monthName = monthDate.toLocaleDateString("en-GB", { month: "long", year: "numeric", timeZone: "UTC" });
  var first = new Date(Date.UTC(monthDate.getUTCFullYear(), monthDate.getUTCMonth(), 1));
  var startOffset = (first.getUTCDay() + 6) % 7; // Monday first
  var daysInMonth = new Date(Date.UTC(monthDate.getUTCFullYear(), monthDate.getUTCMonth() + 1, 0)).getUTCDate();
  var cells = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map(function (d) {
    return '<div class="cal-dow">' + d + "</div>";
  }).join("");
  for (var i = 0; i < startOffset; i++) cells += '<div class="cal-cell blank" aria-hidden="true"></div>';
  for (var day = 1; day <= daysInMonth; day++) {
    var dateStr = historyState.month + "-" + (day < 10 ? "0" : "") + day;
    var entry = byDate[dateStr];
    var cls = "cal-cell";
    var mark = "";
    var label = niceDate(dateStr);
    if (dateStr < c.startDate || dateStr > c.endDate) { cls += " future"; }
    else if (dateStr > today) { cls += " future"; label += ", upcoming"; }
    else if (entry) {
      var posted = (entry.members || []).filter(function (m) { return m.proof; }).length;
      var approved = (entry.members || []).filter(function (m) { return m.proof && m.proof.status === "approved"; }).length;
      var pending = (entry.members || []).some(function (m) { return m.proof && m.proof.status === "pending"; });
      var total = (entry.members || []).length;
      if (total && approved === total) { cls += " done"; mark = flameSvg(); label += ", streak day, everyone approved"; }
      else if (pending) { cls += " pending"; mark = icon("clock"); label += ", waiting for approval"; }
      else if (posted > 0) { cls += " partial"; mark = icon("clock"); label += ", some posted"; }
      else if (dateStr === today) { label += ", today, nothing posted yet"; }
      else { cls += " missed"; mark = icon("x"); label += ", missed"; }
    } else if (dateStr === today) { label += ", today"; }
    else { cls += " missed"; mark = icon("x"); label += ", missed"; }
    if (dateStr === today) cls += " today";
    var tappable = entry && dateStr >= c.startDate && dateStr <= today;
    cells += tappable
      ? '<button class="' + cls + '" data-day="' + dateStr + '" aria-label="' + esc(label) + '"><span>' + day + "</span>" + mark + "</button>"
      : '<div class="' + cls + '" aria-label="' + esc(label) + '"><span>' + day + "</span>" + mark + "</div>";
  }
  var startMonth = c.startDate.slice(0, 7);
  var endMonth = c.endDate.slice(0, 7);
  var repsTileValue = data.myTotalReps != null ? data.myTotalReps : data.totalReps;
  var repsTileLabel = "Your total " + unitOf(c);
  view.innerHTML = '<div class="stack"><div><h1>History</h1>' +
    '<p class="muted" style="margin-top:6px">' + esc(c.name) + ". Tap a day to watch the proof.</p></div>" +
    selector +
    '<div class="stat-grid" style="grid-template-columns:repeat(3,1fr)">' +
    '<div class="stat-tile"><div class="v">' + fmt(repsTileValue) + '</div><div class="t">' + repsTileLabel + "</div></div>" +
    '<div class="stat-tile"><div class="v">' + flameSvg() + fmt(data.bestStreak != null ? data.bestStreak : c.bestStreak) + '</div><div class="t">Best streak</div></div>' +
    '<div class="stat-tile"><div class="v">' + fmt(daysPosted) + '</div><div class="t">Days you posted</div></div></div>' +
    '<section class="card"><div class="cal-head">' +
    '<button class="icon-btn" id="cal-prev" aria-label="Previous month"' + (historyState.month <= startMonth ? " disabled style=\\"opacity:.35\\"" : "") + ">" + icon("chevL") + "</button>" +
    "<h2>" + esc(monthName) + "</h2>" +
    '<button class="icon-btn" id="cal-next" aria-label="Next month"' + (historyState.month >= endMonth ? " disabled style=\\"opacity:.35\\"" : "") + ">" + icon("chevR") + "</button></div>" +
    '<div class="cal-grid">' + cells + "</div>" +
    '<div class="legend" style="margin-top:16px">' +
    '<span><span class="sw" style="background:linear-gradient(145deg,#FF7A1A,#E8590C)"></span>Streak day</span>' +
    '<span><span class="sw" style="background:#FFF3BF;border:1.5px solid #F1D36B"></span>Waiting for approval</span>' +
    '<span><span class="sw" style="background:#FFF;border:1.5px solid var(--line)"></span>Missed or coming</span></div>' +
    '<p class="faint small" style="margin-top:10px">A day counts when everyone posted and approved each other. Your friend has 24 hours to approve.</p></section></div>';
  view.querySelectorAll(".stat-tile svg").forEach(function (s) {
    if (!s.classList.contains("ic")) { s.style.width = "24px"; s.style.height = "24px"; s.style.fill = "var(--accent)"; }
  });
  var sel = document.getElementById("history-challenge");
  if (sel) sel.onchange = function () { setSelectedChallengeId(sel.value); loadHistory(sel.value); };
  function shiftMonth(delta) {
    var d = new Date(historyState.month + "-15T12:00:00Z");
    d.setUTCMonth(d.getUTCMonth() + delta);
    historyState.month = d.toISOString().slice(0, 7);
    drawHistory();
  }
  var prev = document.getElementById("cal-prev");
  var next = document.getElementById("cal-next");
  if (prev) prev.onclick = function () { shiftMonth(-1); };
  if (next) next.onclick = function () { shiftMonth(1); };
  view.querySelectorAll("[data-day]").forEach(function (btn) {
    btn.onclick = function () { openDaySheet(byDate[btn.getAttribute("data-day")]); };
  });
}
function openDaySheet(day) {
  if (!day) return;
  var c = historyState.full;
  var html = sheetHead("Day " + day.dayNumber + ", " + shortDate(day.date)) +
    '<p class="muted small" style="margin-bottom:16px">' + esc(owedText(day.reps, c)) + " owed that day.</p>" +
    '<div class="stack">' + (day.members || []).map(function (m) {
      if (!m.proof) {
        return '<div class="card flat"><div class="row">' + avatarHtml(m, "sm") +
          '<div class="grow"><strong>' + esc(m.name) + '</strong><div class="small" style="color:var(--bad);font-weight:700">No video that day</div></div></div></div>';
      }
      return proofCardHtml({
        id: m.proof.id, name: m.name, picture: m.picture, isMe: me.user && m.userId === me.user.id,
        activity: activityOf(c), unit: unitOf(c),
        reps: day.reps, note: m.proof.note, kudosCount: m.proof.kudosCount, kudosByMe: m.proof.kudosByMe, status: m.proof.status, canApprove: m.proof.canApprove
      }, {});
    }).join("") + "</div>";
  var sheet = openSheet(html, "Day " + day.dayNumber + " proof");
  wireProofCards(sheet);
}

/* ---------- profile ---------- */
function viewProfile() {
  var view = document.getElementById("view");
  var cached = cacheRead("profile");
  if (cached) {
    summaries = cached.data.summaries || summaries;
    drawProfile(cached.data.profile);
    noteStale(cached);
  } else {
    view.innerHTML = skeletonView("list");
  }
  Promise.all([
    api("/api/profile"),
    api("/api/challenges").catch(function () { return { challenges: summaries || [] }; })
  ]).then(function (results) {
    summaries = results[1].challenges || summaries;
    cacheWrite("profile", { profile: results[0], summaries: summaries });
    if (currentRoute().name !== "profile") return;
    drawProfile(results[0]);
  }).catch(function (err) { if (!cached && currentRoute().name === "profile") errorView(err, viewProfile); });
}
function drawProfile(p) {
  var view = document.getElementById("view");
  var user = p.user || me.user;
  view.innerHTML = '<div class="stack">' +
    '<div class="profile-head">' +
    '<span class="avatar-wrap">' + avatarHtml(user, "lg") +
    '<button class="avatar-edit" id="edit-photo" aria-label="Change profile photo">' + icon("camera") + "</button></span>" +
    '<h1 style="font-size:26px;margin-top:8px">' + esc(user.name) + "</h1>" +
    (user.username ? '<p class="username-line">@' + esc(user.username) + "</p>" : "") +
    (user.bio ? '<p class="bio-line">' + esc(user.bio) + "</p>" : "") +
    '<p class="muted small">' + esc(user.email || "") + "</p>" +
    '<button class="btn" id="edit-profile" style="margin-top:10px">' + icon("edit", "sm") + "Edit profile</button></div>" +
    inviteCardHtml() +
    '<div class="stat-grid">' +
    '<div class="stat-tile"><div class="v">' + fmt(p.totalReps) + '</div><div class="t">' + esc(p.totalLabel || "Total logged") + "</div></div>" +
    '<div class="stat-tile"><div class="v">' + fmt(p.daysPosted) + '</div><div class="t">Days posted</div></div>' +
    '<div class="stat-tile"><div class="v">' + flameSvg() + fmt(p.currentStreak) + '</div><div class="t">Current streak</div></div>' +
    '<div class="stat-tile"><div class="v">' + flameSvg() + fmt(p.bestStreak) + '</div><div class="t">Best streak</div></div></div>' +
    '<div class="section-head"><h2>Your challenges</h2><span class="muted small" style="font-weight:700">' + fmt(p.challengeCount) + (p.challengeCount === 1 ? " challenge" : " challenges") + "</span></div>" +
    ((summaries && summaries.length)
      ? summaries.map(function (s) {
          return '<a class="challenge-row" href="#/challenge/' + encodeURIComponent(s.id) + '">' +
            '<span style="color:var(--accent);display:flex">' + flameSvg() + "</span>" +
            '<span class="grow"><span class="name">' + esc(s.name) + '</span><span class="sub" style="display:block">' + esc(summaryLine(s)) + "</span></span>" +
            '<span class="chev">' + icon("chevR") + "</span></a>";
        }).join("")
      : '<div class="card empty"><p class="muted">No challenges yet.</p>' +
        '<div class="two-actions" style="max-width:440px;margin:18px auto 0">' +
        '<button class="btn primary" data-create>' + icon("plus", "sm") + "Create challenge</button>" +
        '<button class="btn" data-join>Join with code</button></div></div>') +
    '<div class="card flat" style="padding:8px 20px">' +
    '<a href="/privacy" class="row" style="padding:14px 0;color:var(--text);font-weight:700">Privacy<span class="grow"></span><span class="chev" style="color:var(--faint)">' + icon("chevR") + "</span></a>" +
    '<div class="row" style="padding:14px 0;border-top:1px solid var(--line-soft)"><span class="muted" style="font-weight:650">Version</span><span class="grow"></span><span class="muted">One More v6.2</span></div></div>' +
    pushCardHtml() +
    '<div class="card"><h2>Keep the streak going</h2>' +
    '<p class="muted small" style="margin:6px 0 14px">Small things that help on your phone.</p>' +
    '<div class="stack" style="gap:10px">' +
    '<button class="btn block" id="share-streak">' + icon("share", "sm") + "Share my streak card</button>" +
    '<button class="btn block" id="install-app">' + icon("plus", "sm") + "Add One More to home screen</button>" +
    '<div><label class="field" for="reminder-time">Remind me if I have not posted by</label>' +
    '<input class="input" id="reminder-time" type="time" value="' + esc(localStorage.getItem("om_reminder") || "") + '">' +
    '<p class="faint tiny" style="margin-top:6px">Saved on this phone. If you open One More after this time and have not posted, we will nudge you at the top of Home.</p></div>' +
    "</div></div>" +
    '<div class="card"><h2>Something broken?</h2>' +
    '<p class="muted small" style="margin:6px 0 14px">Tell Fawaz what happened and it gets saved for him.</p>' +
    '<button class="btn block" id="report-bug">' + icon("alert", "sm") + "Report a bug</button></div>" +
    '<button class="btn block danger" id="sign-out">' + icon("logout", "sm") + "Sign out</button></div>";
  view.querySelectorAll("svg").forEach(function (svg) {
    if (!svg.classList.contains("ic")) { svg.style.width = "22px"; svg.style.height = "22px"; svg.style.fill = "var(--accent)"; }
  });
  wireCreateJoin(view);
  wireInviteCard(view);
  document.getElementById("sign-out").onclick = function () {
    cacheClearAll();
    currentPushSubscription().then(function (sub) {
      var endpoint = sub ? sub.endpoint : null;
      var jobs = [];
      if (sub) jobs.push(sub.unsubscribe().catch(function () {}));
      return Promise.all(jobs).then(function () {
        return api("/auth/logout", { method: "POST", json: { endpoint: endpoint } });
      });
    }).catch(function () {})
      .then(function () { location.href = "/"; });
  };
  document.getElementById("edit-profile").onclick = function () { openEditProfileSheet(user); };
  document.getElementById("report-bug").onclick = function () { openBugSheet("Profile"); };
  document.getElementById("share-streak").onclick = function () { shareStreakCard(p.currentStreak || 0); };
  document.getElementById("install-app").onclick = installApp;
  document.getElementById("reminder-time").onchange = function (e) {
    if (e.target.value) { localStorage.setItem("om_reminder", e.target.value); toast("Reminder saved on this phone"); }
    else localStorage.removeItem("om_reminder");
  };
  document.getElementById("edit-photo").onclick = function () { openEditProfileSheet(user, true); };
  ensurePushSubscription();
  drawPushCard();
}

function openEditProfileSheet(user, focusPhoto) {
  var sheet = openSheet(
    sheetHead("Edit profile") +
    '<div class="invite-person" style="margin:6px 0 4px">' +
    (user.picture
      ? '<img class="photo-preview" id="photo-preview" src="' + esc(user.picture) + '" alt="Your profile photo">'
      : '<span id="photo-preview">' + avatarHtml(user, "lg") + "</span>") +
    '<div class="row" style="margin-top:14px;flex-wrap:wrap;justify-content:center">' +
    '<button type="button" class="btn primary small-btn" id="photo-pick">' + icon("camera", "sm") + "Change photo</button>" +
    (user.hasUploadedPhoto
      ? '<button type="button" class="btn secondary small-btn" id="photo-remove">Remove photo</button>' : "") +
    "</div>" +
    '<p class="faint tiny" style="margin-top:8px">Pick from your gallery or take one. We crop it square and shrink it for you.</p>' +
    '<div id="photo-error" style="width:100%"></div></div>' +
    '<form id="profile-form" class="form-grid" novalidate>' +
    '<div><label class="field" for="p-name">Display name</label>' +
    '<input class="input" id="p-name" maxlength="60" value="' + esc(user.name) + '"></div>' +
    '<div><label class="field" for="p-username">Username</label>' +
    '<div class="username-wrap"><span class="at">@</span>' +
    '<input class="input" id="p-username" maxlength="24" autocomplete="off" autocapitalize="none" value="' + esc(user.username || "") + '"></div>' +
    '<p class="faint tiny" style="margin-top:6px">Your invite link is ' + esc(location.origin) + '/u/<span id="p-username-echo">' + esc(user.username || "username") + "</span></p>" +
    '<p id="username-status"></p></div>' +
    '<div><label class="field" for="p-bio">Bio</label>' +
    '<textarea class="input" id="p-bio" maxlength="160" rows="3" placeholder="One line about you. Your friends see this.">' + esc(user.bio || "") + "</textarea></div>" +
    '<div id="profile-error"></div>' +
    '<button type="submit" class="btn primary big block" id="profile-save">Save profile</button></form>' +
    '<input type="file" id="photo-input" accept="image/*" hidden>',
    "Edit profile");

  var usernameInput = sheet.querySelector("#p-username");
  var usernameStatus = sheet.querySelector("#username-status");
  var usernameTimer = null;
  function checkUsername() {
    var value = usernameInput.value.trim().toLowerCase();
    sheet.querySelector("#p-username-echo").textContent = value || "username";
    if (!value) { usernameStatus.innerHTML = '<p class="field-err">Pick a username.</p>'; return; }
    if (!/^[a-z0-9][a-z0-9_]*$/.test(value) || value.length < 3 || value.length > 24) {
      usernameStatus.innerHTML = '<p class="field-err">3 to 24 characters. Lowercase letters, numbers and underscores.</p>';
      return;
    }
    usernameStatus.innerHTML = "";
    api("/api/username-available?u=" + encodeURIComponent(value)).then(function (r) {
      if (usernameInput.value.trim().toLowerCase() !== value) return;
      usernameStatus.innerHTML = r.available
        ? '<p class="field-ok">' + (r.yours ? "That is your username." : "@" + esc(value) + " is available.") + "</p>"
        : '<p class="field-err">' + esc(r.error || "That username is taken. Pick another.") + "</p>";
    }).catch(function () {});
  }
  usernameInput.addEventListener("input", function () {
    usernameInput.value = usernameInput.value.toLowerCase().replace(/[^a-z0-9_]/g, "");
    clearTimeout(usernameTimer);
    usernameTimer = setTimeout(checkUsername, 350);
  });

  var photoInput = sheet.querySelector("#photo-input");
  sheet.querySelector("#photo-pick").onclick = function () { photoInput.click(); };
  if (focusPhoto) setTimeout(function () { photoInput.click(); }, 350);
  photoInput.onchange = function () {
    var file = photoInput.files && photoInput.files[0];
    photoInput.value = "";
    if (!file) return;
    var errorBox = sheet.querySelector("#photo-error");
    errorBox.innerHTML = "";
    resizePhoto(file).then(function (blob) {
      var previewUrl = URL.createObjectURL(blob);
      var preview = sheet.querySelector("#photo-preview");
      preview.outerHTML = '<img class="photo-preview" id="photo-preview" src="' + previewUrl + '" alt="Your new profile photo">';
      var form = new FormData();
      form.append("photo", blob, "photo.jpg");
      return api("/api/profile/avatar", { method: "POST", body: form });
    }).then(function (r) {
      me.user = r.user;
      toast("Photo updated");
      // Keep unsaved name, username and bio edits across the reopen.
      var draft = {
        name: sheet.querySelector("#p-name").value,
        username: usernameInput.value,
        bio: sheet.querySelector("#p-bio").value
      };
      renderShell();
      viewProfile();
      openEditProfileSheet(Object.assign({}, r.user, draft));
    }).catch(function (err) {
      errorBox.innerHTML = '<p class="form-err" style="margin-top:10px">' + esc(err.message) + "</p>";
    });
  };
  var removeBtn = sheet.querySelector("#photo-remove");
  if (removeBtn) removeBtn.onclick = function () {
    removeBtn.disabled = true;
    api("/api/profile/avatar", { method: "DELETE" }).then(function (r) {
      me.user = r.user;
      toast("Photo removed");
      var draft = {
        name: sheet.querySelector("#p-name").value,
        username: usernameInput.value,
        bio: sheet.querySelector("#p-bio").value
      };
      renderShell();
      viewProfile();
      openEditProfileSheet(Object.assign({}, r.user, draft));
    }).catch(function (err) {
      removeBtn.disabled = false;
      sheet.querySelector("#photo-error").innerHTML = '<p class="form-err" style="margin-top:10px">' + esc(err.message) + "</p>";
    });
  };

  sheet.querySelector("#profile-form").onsubmit = function (e) {
    e.preventDefault();
    var btn = sheet.querySelector("#profile-save");
    var name = sheet.querySelector("#p-name").value.trim();
    var username = usernameInput.value.trim().toLowerCase();
    var bio = sheet.querySelector("#p-bio").value.trim();
    var errorBox = sheet.querySelector("#profile-error");
    if (!name) { errorBox.innerHTML = '<p class="form-err">Your name cannot be empty.</p>'; return; }
    if (!username) { errorBox.innerHTML = '<p class="form-err">Pick a username.</p>'; return; }
    btn.disabled = true;
    btn.textContent = "Saving...";
    api("/api/profile", { method: "POST", json: { name: name, username: username, bio: bio } })
      .then(function (r) {
        me.user = Object.assign({}, me.user, r.user);
        closeSheet();
        toast("Profile saved");
        renderShell();
        viewProfile();
      })
      .catch(function (err) {
        btn.disabled = false;
        btn.textContent = "Save profile";
        errorBox.innerHTML = '<p class="form-err">' + esc(err.message) + "</p>";
        if (/username/i.test(err.message)) checkUsername();
      });
  };
}

// Centre-crop square and shrink to 512px in the browser, so uploads stay
// small and the server cap is never a surprise.
function resizePhoto(file) {
  return new Promise(function (resolve, reject) {
    if (file.type.indexOf("image/") !== 0) {
      reject(new Error("That file is not a photo. Pick an image."));
      return;
    }
    var url = URL.createObjectURL(file);
    var img = new Image();
    img.onload = function () {
      URL.revokeObjectURL(url);
      var side = Math.min(img.naturalWidth, img.naturalHeight);
      if (!side) { reject(new Error("That photo could not be read. Pick another.")); return; }
      var size = Math.min(512, side);
      var canvas = document.createElement("canvas");
      canvas.width = size;
      canvas.height = size;
      var ctx = canvas.getContext("2d");
      ctx.drawImage(img,
        (img.naturalWidth - side) / 2, (img.naturalHeight - side) / 2, side, side,
        0, 0, size, size);
      canvas.toBlob(function (blob) {
        if (blob) resolve(blob);
        else reject(new Error("That photo could not be prepared. Pick another."));
      }, "image/jpeg", 0.85);
    };
    img.onerror = function () {
      URL.revokeObjectURL(url);
      reject(new Error("That photo could not be read. Pick another."));
    };
    img.src = url;
  });
}

/* ---------- challenge detail ---------- */
function viewChallenge(id) {
  var view = document.getElementById("view");
  view.innerHTML = skeletonView("list");
  api("/api/challenges/" + encodeURIComponent(id)).then(function (c) {
    if (currentRoute().name !== "challenge") return;
    setSelectedChallengeId(c.id);
    primary = c;
    updateStreakPill();
    drawChallenge(c);
  }).catch(function (err) {
    if (currentRoute().name === "challenge") errorView(err, function () { viewChallenge(id); });
  });
}
function drawChallenge(c) {
  var view = document.getElementById("view");
  var phase = phaseOf(c);
  var meMember = (c.members || []).filter(function (m) { return m.isMe; })[0];
  var winner = (c.members || []).filter(function (m) { return m.userId === c.winner; })[0];
  var html = '<div class="stack">' +
    '<div><a href="#/home" class="small" style="font-weight:750">' + "Back to home" + "</a>" +
    '<h1 style="margin-top:8px">' + esc(c.name) + "</h1>" +
    '<p class="muted" style="margin-top:6px">' + esc(c.stake || "Loser buys dinner, winner picks the place") + ".</p>" +
    '<p class="faint small" style="margin-top:4px">' + esc(shortDate(c.startDate)) + " to " + esc(shortDate(c.endDate)) +
    ", " + esc(c.timezone || "Africa/Lagos") + " time. Total owed: " + esc(owedText(c.totalReps, c)) + " each.</p></div>";
  if (c.nudgesForMe && c.nudgesForMe.length) {
    html += c.nudgesForMe.map(function (n) {
      return '<div class="nudge-banner">' + icon("bell") + "<span>" + esc(n.fromName) + " nudged you. Post your video for today.</span></div>";
    }).join("");
    api("/api/challenges/" + encodeURIComponent(c.id) + "/nudges/seen", { method: "POST", json: {} }).catch(function () {});
  }
  html += streakCardHtml(c);
  html += todayCardHtml(c);
  if (phase === "finished" || c.winner) {
    html += '<section class="card winner-card"><div class="trophy">' + icon("trophy") + "</div>" +
      "<h2 style=\\"font-size:26px\\">" + (winner ? esc(winner.name) + " wins" : "It is over") + "</h2>" +
      (c.members || []).filter(function (m) { return m.out; }).map(function (m) {
        return '<p class="muted" style="margin-top:8px">' + esc(m.name) + " missed " + esc(shortDate(m.outDate)) + ". Dinner is owed.</p>";
      }).join("") +
      (c.restaurant ? '<p style="margin-top:12px">Restaurant: <strong>' + esc(c.restaurant) + "</strong></p>" : "") +
      (winner && winner.isMe && !c.restaurant
        ? '<form id="restaurant-form" class="form-grid" style="text-align:left"><div><label class="field" for="restaurant">Pick the place</label>' +
          '<div class="row"><input class="input grow" id="restaurant" maxlength="80" placeholder="Restaurant name">' +
          '<button type="submit" class="btn primary">Save</button></div></div><div id="restaurant-error"></div></form>'
        : "") +
      '<button class="btn primary big block" id="rematch" style="margin-top:20px">Start a rematch</button></section>';
  }
  html += '<div class="section-head"><h2>Members</h2><a class="small" href="#/history" style="font-weight:700">Full history</a></div>';
  html += (c.members || []).map(function (m) {
    var canNudge = !m.isMe && !m.out && phase === "active" && !m.postedToday;
    var proof = "";
    if (m.todayProof) {
      proof = '<div style="margin-top:14px">' + proofCardHtml({
        id: m.todayProof.id, name: m.name, picture: m.picture, isMe: m.isMe,
        activity: activityOf(c), unit: unitOf(c),
        reps: c.repsToday, note: m.todayProof.note, createdAt: m.todayProof.createdAt,
        kudosCount: m.todayProof.kudosCount || 0, kudosByMe: m.todayProof.kudosByMe || false
      }, {}) + "</div>";
    }
    return '<div><div class="member-state" style="padding:14px 16px">' + avatarHtml(m) +
      '<div class="grow" style="min-width:0"><div class="member-name" style="font-weight:800">' + esc(m.name) + (m.isMe ? ' <span class="faint small">(you)</span>' : "") + "</div>" +
      '<div class="faint small">' + esc(owedText(m.repsDone, c)) + " done, " + fmt(m.daysPosted) + (m.daysPosted === 1 ? " day posted" : " days posted") + "</div></div>" +
      (canNudge ? '<button class="btn small-btn" data-nudge-member="' + esc(m.userId) + '">' + icon("bell", "sm") + "Nudge</button>" : "") +
      "</div>" + proof + "</div>";
  }).join("");
  html += '<section class="card"><h2>Send this to one friend</h2>' +
    '<p class="muted small" style="margin:8px 0 4px">Send them this link. They sign in with Google or email and they are in.</p>' +
    '<p class="invite-code-big">' + esc(c.inviteCode) + "</p>" +
    '<div class="copy-row"><input class="input" readonly value="' + esc(c.inviteUrl) + '" aria-label="Invite link" data-invite-input>' +
    '<button class="btn" data-copy-invite>' + icon("copy", "sm") + "Copy link</button>" +
    '<button class="btn" data-copy-code="' + esc(c.inviteCode) + '">Copy code</button></div></section>';
  html += "</div>";
  view.innerHTML = html;
  wireProofCards(view);
  view.querySelectorAll("[data-copy-invite]").forEach(function (btn) {
    btn.onclick = function () { copyText(btn.parentElement.querySelector("[data-invite-input]").value, "Invite link copied"); };
  });
  view.querySelectorAll("[data-copy-code]").forEach(function (btn) {
    btn.onclick = function () { copyText(btn.getAttribute("data-copy-code"), "Code copied"); };
  });
  view.querySelectorAll("[data-nudge-member]").forEach(function (btn) {
    btn.onclick = function () {
      btn.disabled = true;
      api("/api/challenges/" + encodeURIComponent(c.id) + "/nudge",
        { method: "POST", json: { toUserId: btn.getAttribute("data-nudge-member") } })
        .then(function () { btn.innerHTML = icon("check", "sm") + "Nudged"; toast("Nudge sent"); })
        .catch(function (err) { btn.disabled = false; toast(err.message, true); });
    };
  });
  var restForm = document.getElementById("restaurant-form");
  if (restForm) restForm.onsubmit = function (e) {
    e.preventDefault();
    var value = document.getElementById("restaurant").value.trim();
    if (!value) return;
    api("/api/challenges/" + encodeURIComponent(c.id) + "/restaurant", { method: "POST", json: { restaurant: value } })
      .then(function () { toast("Restaurant saved. Dinner is on them."); viewChallenge(c.id); })
      .catch(function (err) {
        document.getElementById("restaurant-error").innerHTML = '<p class="form-err">' + esc(err.message) + "</p>";
      });
  };
  var rematch = document.getElementById("rematch");
  if (rematch) rematch.onclick = function () {
    rematch.disabled = true;
    rematch.textContent = "Starting rematch...";
    api("/api/challenges/" + encodeURIComponent(c.id) + "/rematch", { method: "POST", json: {} })
      .then(function (r) { toast("Rematch created"); location.hash = "#/challenge/" + r.id; })
      .catch(function (err) { rematch.disabled = false; rematch.textContent = "Start a rematch"; toast(err.message, true); });
  };
  if (phase === "active") startCountdown(c.msToMidnight);
}

/* ---------- push notifications ---------- */
function isIosDevice() {
  return /iphone|ipad|ipod/i.test(navigator.userAgent)
    || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
}
function isStandaloneApp() {
  return window.matchMedia("(display-mode: standalone)").matches
    || window.navigator.standalone === true;
}
function pushSupported() {
  return "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
}
// Honest state for the UI: on, off, blocked, ios-install, unsupported,
// or not-configured. Never claims on when it is not.
function pushState() {
  if (!me || !me.push || !me.push.configured) return "not-configured";
  if (isIosDevice() && !isStandaloneApp()) return "ios-install";
  if (!pushSupported()) return "unsupported";
  if (Notification.permission === "denied") return "blocked";
  if (me.push.enabled === false) return "off";
  if (Notification.permission === "granted" && me.push.subscriptions > 0) return "on";
  return "off";
}
function urlBase64ToUint8Array(base64String) {
  var padding = "=".repeat((4 - (base64String.length % 4)) % 4);
  var base64 = (base64String + padding).replace(/-/g, "+").replace(/_/g, "/");
  var raw = window.atob(base64);
  var out = new Uint8Array(raw.length);
  for (var i = 0; i < raw.length; i++) out[i] = raw.charCodeAt(i);
  return out;
}
function currentPushSubscription() {
  if (!pushSupported()) return Promise.resolve(null);
  return navigator.serviceWorker.ready
    .then(function (reg) { return reg.pushManager.getSubscription(); })
    .catch(function () { return null; });
}
function savePushSubscription(sub) {
  return api("/api/push/subscribe", { method: "POST", json: {
    subscription: sub.toJSON(), userAgent: navigator.userAgent
  }}).then(function () {
    if (me.push) { me.push.enabled = true; me.push.subscriptions = Math.max(1, me.push.subscriptions || 0); }
    if (me.user) me.user.pushEnabled = true;
  });
}
// Turn notifications on for this device. Must be called from a tap so
// the browser permission prompt is allowed.
function enablePush() {
  if (isIosDevice() && !isStandaloneApp()) {
    installApp();
    return Promise.reject(new Error("Add One More to your home screen first. On iPhone, notifications only work from the home screen app."));
  }
  if (!pushSupported()) {
    return Promise.reject(new Error("This browser does not support notifications."));
  }
  if (!me.push || !me.push.configured || !me.push.publicKey) {
    return Promise.reject(new Error("Notifications are not set up on the server yet."));
  }
  return Notification.requestPermission().then(function (permission) {
    if (permission !== "granted") {
      throw new Error(permission === "denied"
        ? "Notifications are blocked for One More. Allow them in your browser or phone settings, then try again."
        : "Notifications stayed off. You can turn them on any time in Profile.");
    }
    return navigator.serviceWorker.ready;
  }).then(function (reg) {
    return reg.pushManager.getSubscription().then(function (existing) {
      if (existing) return existing;
      return reg.pushManager.subscribe({
        userVisibleOnly: true,
        applicationServerKey: urlBase64ToUint8Array(me.push.publicKey)
      });
    });
  }).then(savePushSubscription);
}
function disablePush() {
  return currentPushSubscription().then(function (sub) {
    var jobs = [api("/api/push/preferences", { method: "POST", json: { enabled: false } })];
    if (sub) jobs.push(sub.unsubscribe().catch(function () {}));
    return Promise.all(jobs);
  }).then(function () {
    if (me.push) { me.push.enabled = false; me.push.subscriptions = 0; }
    if (me.user) me.user.pushEnabled = false;
  });
}
// Permission already granted on an earlier visit: quietly make sure
// this device is subscribed, no sheet, no prompt.
function ensurePushSubscription() {
  if (!me || !me.user || !me.push || !me.push.configured) return;
  if (me.push.enabled === false) return;
  if (!pushSupported() || Notification.permission !== "granted") return;
  currentPushSubscription().then(function (sub) {
    if (sub) return savePushSubscription(sub).catch(function () {});
    return enablePush().catch(function () {});
  });
}
var pushPromptShown = false;
// Strict prompt right after sign-in or sign-up, and once on boot for
// people who were already signed in when this shipped. Plain reason,
// one tap to allow, not now is respected until the next sign-in.
function maybePushPrompt(fromSignIn) {
  if (pushPromptShown || !me || !me.user) return;
  if (!me.push || !me.push.configured || me.push.enabled === false) return;
  ensurePushSubscription();
  var state = pushState();
  if (state === "on" || state === "blocked" || state === "unsupported" || state === "not-configured") return;
  if (!fromSignIn) {
    try { if (localStorage.getItem("om_push_prompted")) return; } catch (e) { return; }
  }
  pushPromptShown = true;
  try { localStorage.setItem("om_push_prompted", "1"); } catch (e) {}
  var ios = state === "ios-install";
  var sheet = openSheet(
    sheetHead("Turn on notifications") +
    '<div class="celebrate" style="padding-top:6px">' + mascotSvg() + "</div>" +
    '<p style="text-align:center;font-weight:750">So your friend can reach you.</p>' +
    '<p class="muted small" style="text-align:center;margin:8px auto 18px;max-width:360px">' +
    (ios
      ? "On iPhone, notifications only work after you add One More to your home screen. Add it, open it from there, then turn notifications on in Profile."
      : "We will tell you when your friend posts proof, approves you, nudges you or messages you. One evening reminder if your streak is at risk. No spam, and you can turn it off in Profile.") +
    "</p>" +
    '<button class="btn primary big block" id="push-yes">' + icon("bell", "sm") +
    (ios ? "Add to home screen" : "Turn on notifications") + "</button>" +
    '<button class="btn block" id="push-no" style="margin-top:10px">Not now</button>',
    "Turn on notifications");
  sheet.querySelector("#push-yes").onclick = function () {
    var btn = sheet.querySelector("#push-yes");
    btn.disabled = true;
    btn.textContent = ios ? "Opening..." : "Turning on...";
    enablePush().then(function () {
      closeSheet();
      toast("Notifications are on. Your friend can reach you now.");
      if (currentRoute().name === "profile") viewProfile();
      setTimeout(maybeInstallPrompt, 900);
    }).catch(function (err) {
      closeSheet();
      toast(err.message, true);
    });
  };
  sheet.querySelector("#push-no").onclick = function () {
    closeSheet();
    setTimeout(maybeInstallPrompt, 600);
  };
}
function pushCardHtml() {
  return '<div class="card" id="push-card"><div class="row">' +
    '<span style="color:var(--accent-2);display:flex">' + icon("bell", "lg") + "</span>" +
    '<div class="grow"><h2>Notifications</h2>' +
    '<p class="muted small" id="push-state" style="margin-top:3px">Checking this device...</p></div>' +
    '<button class="switch" id="push-toggle" role="switch" aria-checked="false" aria-label="Notifications"></button></div>' +
    '<div id="push-extra"></div></div>';
}
function drawPushCard() {
  var stateEl = document.getElementById("push-state");
  var toggle = document.getElementById("push-toggle");
  var extra = document.getElementById("push-extra");
  if (!stateEl || !toggle || !extra) return;
  var state = pushState();
  var on = state === "on";
  toggle.setAttribute("aria-checked", on ? "true" : "false");
  toggle.disabled = state === "unsupported" || state === "not-configured";
  var text = {
    "on": "On for this device. Your friend can reach you, and we remind you in the evening if your streak is at risk.",
    "off": "Off. Turn them on so your friend can reach you when they post, approve, nudge or message you.",
    "blocked": "Blocked in your browser or phone settings. Allow notifications for One More there, then come back and turn this on.",
    "ios-install": "On iPhone, notifications only work after you add One More to your home screen. Add it, open it from there, then turn this on.",
    "unsupported": "This browser does not support notifications. Try Chrome on Android, or add One More to your home screen on iPhone.",
    "not-configured": "Notifications are not set up on the server yet."
  }[state];
  stateEl.textContent = text;
  extra.innerHTML =
    (state === "ios-install"
      ? '<button class="btn block" id="push-install" style="margin-top:14px">' + icon("plus", "sm") + "Add One More to home screen</button>"
      : "") +
    (on
      ? '<button class="btn block" id="push-test" style="margin-top:14px">' + icon("bell", "sm") + "Send a test notification</button>"
      : "");
  var installBtn = document.getElementById("push-install");
  if (installBtn) installBtn.onclick = installApp;
  var testBtn = document.getElementById("push-test");
  if (testBtn) testBtn.onclick = function () {
    testBtn.disabled = true;
    api("/api/push/test", { method: "POST", json: {} })
      .then(function () { toast("Test sent. Check your notifications."); })
      .catch(function (err) { toast(err.message, true); })
      .then(function () { testBtn.disabled = false; });
  };
  toggle.onclick = function () {
    toggle.disabled = true;
    var job = on ? disablePush() : enablePush();
    job.then(function () {
      toast(on ? "Notifications are off." : "Notifications are on. Your friend can reach you now.");
    }).catch(function (err) {
      toast(err.message, true);
    }).then(function () { drawPushCard(); });
  };
}

/* ---------- bug report, install, share streak, offline ---------- */
var deferredInstall = null;
window.addEventListener("beforeinstallprompt", function (e) {
  e.preventDefault();
  deferredInstall = e;
});
function installApp() {
  if (deferredInstall) {
    deferredInstall.prompt();
    deferredInstall.userChoice.then(function () { deferredInstall = null; });
    return;
  }
  var sheet = openSheet(
    sheetHead("Install One More") +
    '<div class="celebrate" style="padding-top:6px">' + mascotSvg() + "</div>" +
    '<p style="text-align:center;font-weight:750">Put One More on your home screen.</p>' +
    '<p class="muted small" style="text-align:center;margin:8px auto 18px;max-width:340px">' +
    "On iPhone: tap Share, then Add to Home Screen. Notifications on iPhone only work from the home screen app. On Android: tap the browser menu, then Install app or Add to Home Screen.</p>" +
    '<button class="btn primary big block" data-close>Got it</button>',
    "Install One More");
  sheet.querySelector("[data-close]").onclick = closeSheet;
}
var installPromptShown = false;
function maybeInstallPrompt() {
  if (installPromptShown) return;
  installPromptShown = true;
  try {
    if (localStorage.getItem("om_install_dismissed")) return;
    if (window.matchMedia("(display-mode: standalone)").matches) return;
  } catch (e) { return; }
  var sheet = openSheet(
    sheetHead("Install One More") +
    '<div class="celebrate" style="padding-top:6px">' + mascotSvg() + "</div>" +
    '<p style="text-align:center;font-weight:750">One tap from your home screen.</p>' +
    '<p class="muted small" style="text-align:center;margin:8px auto 18px;max-width:340px">' +
    "Install One More so posting your short clip every day is fast. On iPhone, notifications only work after you add it to your home screen.</p>" +
    '<button class="btn primary big block" id="install-yes">Install One More</button>' +
    '<button class="btn block" id="install-no" style="margin-top:10px">Not now</button>',
    "Install One More");
  sheet.querySelector("#install-yes").onclick = function () {
    localStorage.setItem("om_install_dismissed", "1");
    closeSheet();
    setTimeout(installApp, 200);
  };
  sheet.querySelector("#install-no").onclick = function () {
    localStorage.setItem("om_install_dismissed", "1");
    closeSheet();
  };
}
window.addEventListener("offline", function () {
  toast("You are offline. Videos will not upload until you are back.", true);
});
window.addEventListener("online", function () { toast("Back online"); });
function shareStreakCard(streak) {
  var canvas = document.createElement("canvas");
  canvas.width = 1080; canvas.height = 1080;
  var g = canvas.getContext("2d");
  var grad = g.createLinearGradient(0, 0, 1080, 1080);
  grad.addColorStop(0, "#FF7A1A"); grad.addColorStop(1, "#FFC21C");
  g.fillStyle = grad; g.fillRect(0, 0, 1080, 1080);
  g.fillStyle = "#2B1200"; g.textAlign = "center";
  g.font = "800 64px system-ui, sans-serif";
  g.fillText("One More", 540, 180);
  g.font = "900 340px system-ui, sans-serif";
  g.fillText(String(streak), 540, 600);
  g.font = "800 72px system-ui, sans-serif";
  g.fillText(streak === 1 ? "day streak" : "day streak", 540, 720);
  g.font = "600 44px system-ui, sans-serif";
  g.fillText("Short clip every day.", 540, 860);
  canvas.toBlob(function (blob) {
    var file = new File([blob], "one-more-streak.png", { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      navigator.share({ files: [file], title: "One More streak" }).catch(function () {});
    } else {
      var a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = "one-more-streak.png";
      a.click();
      toast("Streak card saved");
    }
  }, "image/png");
}
function openBugSheet(screen) {
  var screens = ["Home", "Friends", "Record", "History", "Profile", "Challenge", "Sign in", "Invite link", "Other"];
  var sheet = openSheet(
    sheetHead("Report a bug") +
    '<p class="muted small" style="margin-bottom:14px">What happened? Fawaz reads these himself.</p>' +
    '<form id="bug-form" class="form-grid" novalidate style="margin-top:0">' +
    '<div><label class="field" for="bug-message">What happened</label>' +
    '<textarea class="input" id="bug-message" rows="4" maxlength="2000" placeholder="I tapped Record and..."></textarea></div>' +
    '<div><label class="field" for="bug-screen">Where were you</label>' +
    '<select class="input" id="bug-screen">' + screens.map(function (s) {
      return '<option' + (s === screen ? " selected" : "") + ">" + s + "</option>";
    }).join("") + "</select></div>" +
    '<div><label class="field" for="bug-email">Contact email (optional)</label>' +
    '<input class="input" id="bug-email" type="email" autocomplete="email" placeholder="Only if you want a reply"></div>' +
    '<div id="bug-error"></div><div id="bug-result"></div>' +
    '<button type="submit" class="btn primary big block" id="bug-submit">Send report</button></form>',
    "Report a bug");
  sheet.querySelector("#bug-form").onsubmit = function (e) {
    e.preventDefault();
    var message = sheet.querySelector("#bug-message").value.trim();
    var where = sheet.querySelector("#bug-screen").value;
    var email = sheet.querySelector("#bug-email").value.trim();
    var errBox = sheet.querySelector("#bug-error");
    var resultBox = sheet.querySelector("#bug-result");
    var btn = sheet.querySelector("#bug-submit");
    errBox.innerHTML = ""; resultBox.innerHTML = "";
    if (message.length < 10) {
      errBox.innerHTML = '<p class="form-err">Tell us a bit more about what happened.</p>';
      return;
    }
    btn.disabled = true; btn.textContent = "Sending...";
    api("/api/bug-report", { method: "POST", json: {
      message: message, screen: where, contactEmail: email || null,
      appVersion: "One More v6.2", page: location.pathname + location.hash,
      userAgent: navigator.userAgent
    }}).then(function (r) {
      var subject = encodeURIComponent("One More bug report: " + where);
      var bodyText = encodeURIComponent(message + "\\n\\nScreen: " + where +
        "\\nPage: " + location.pathname + location.hash + "\\nApp: One More v6.2");
      var mailto = "mailto:fawazsibrahim@gmail.com?subject=" + subject + "&body=" + bodyText;
      resultBox.innerHTML = '<div class="warn-box" style="margin-bottom:12px">' + icon("check") +
        "<span>" + (r.emailed
          ? "Sent to Fawaz. Thank you."
          : "Saved. Tap below to also email it to Fawaz so he sees it fast.") + "</span></div>" +
        '<a class="btn block" href="' + mailto + '">Email it to Fawaz</a>';
      btn.textContent = "Report saved";
      toast(r.emailed ? "Bug report sent" : "Bug report saved");
    }).catch(function (err) {
      btn.disabled = false; btn.textContent = "Send report";
      errBox.innerHTML = '<p class="form-err">' + esc(err.message) + "</p>";
    });
  };
}

/* ---------- forgot password ---------- */
var resetResendTimer = null;
function openForgotSheet(prefillEmail, prefillCode) {
  var email = String(prefillEmail || "").trim();
  var code = String(prefillCode || "").trim();
  if (code && email) { drawResetStep(email, code, ""); return; }
  var sheet = openSheet(
    sheetHead("Forgot your password?") +
    '<p class="muted small" style="margin-bottom:16px">We will email you a code.</p>' +
    '<form id="forgot-form" class="form-grid" novalidate style="margin-top:0">' +
    '<div><label class="field" for="forgot-email">Email</label>' +
    '<input class="input" id="forgot-email" type="email" autocomplete="email" placeholder="you@example.com" value="' + esc(email) + '" aria-describedby="forgot-email-err">' +
    '<p class="field-err" id="forgot-email-err" hidden></p></div>' +
    '<div id="forgot-error"></div>' +
    '<button type="submit" class="btn primary big block" id="forgot-submit">Send code</button>' +
    '<button type="button" class="btn block" data-close>Back to sign in</button></form>',
    "Forgot your password");
  var input = sheet.querySelector("#forgot-email");
  setTimeout(function () { input.focus(); }, 60);
  sheet.querySelector("#forgot-form").onsubmit = function (e) {
    e.preventDefault();
    var value = input.value.trim();
    var err = sheet.querySelector("#forgot-email-err");
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(value)) {
      err.textContent = "That email does not look right.";
      err.hidden = false;
      input.setAttribute("aria-invalid", "true");
      input.focus();
      return;
    }
    var btn = sheet.querySelector("#forgot-submit");
    btn.disabled = true; btn.textContent = "Sending...";
    api("/api/auth/forgot-password", { method: "POST", json: { email: value } })
      .then(function (r) {
        drawResetStep(value, "", r.message || "If that email has an account, we sent a code. Check your inbox.");
      })
      .catch(function (err2) {
        btn.disabled = false; btn.textContent = "Send code";
        sheet.querySelector("#forgot-error").innerHTML =
          '<p class="form-err">' + esc(err2.message) + "</p>";
      });
  };
}
function drawResetStep(email, prefillCode, notice) {
  var sheet = openSheet(
    sheetHead("Set a new password") +
    (notice ? '<div class="warn-box" style="margin-bottom:16px">' + icon("check") +
      "<span>" + esc(notice) + "</span></div>" : "") +
    '<p class="muted small" style="margin-bottom:16px">Enter the 6-digit code we emailed to <strong>' +
    esc(email) + "</strong>. It works for 15 minutes.</p>" +
    '<form id="reset-form" class="form-grid" novalidate style="margin-top:0">' +
    '<div><label class="field" for="reset-code">Code</label>' +
    '<input class="input code-input" id="reset-code" inputmode="numeric" autocomplete="one-time-code" maxlength="6" placeholder="000000" value="' + esc(prefillCode || "") + '" aria-describedby="reset-code-err">' +
    '<p class="field-err" id="reset-code-err" hidden></p></div>' +
    '<div><label class="field" for="reset-password">New password</label>' +
    '<div class="pw-wrap"><input class="input" id="reset-password" type="password" autocomplete="new-password" placeholder="At least 8 characters" aria-describedby="reset-password-hint reset-password-err">' +
    '<p class="muted small" id="reset-password-hint" style="margin-top:6px">At least 8 characters.</p>' +
    '<button type="button" class="pw-toggle" id="reset-pw-toggle" aria-label="Show password">' + icon("eye") + "</button></div>" +
    '<p class="field-err" id="reset-password-err" hidden></p></div>' +
    '<div id="reset-error"></div>' +
    '<button type="submit" class="btn primary big block" id="reset-submit">Set new password</button>' +
    '<button type="button" class="btn block" id="reset-resend">Resend code</button>' +
    '<button type="button" class="btn block" data-close>Back to sign in</button></form>',
    "Set a new password");
  var codeInput = sheet.querySelector("#reset-code");
  var pwInput = sheet.querySelector("#reset-password");
  setTimeout(function () { (prefillCode ? pwInput : codeInput).focus(); }, 60);
  codeInput.oninput = function () {
    codeInput.value = codeInput.value.replace(/[^0-9]/g, "").slice(0, 6);
  };
  var toggle = sheet.querySelector("#reset-pw-toggle");
  toggle.onclick = function () {
    var show = pwInput.type === "password";
    pwInput.type = show ? "text" : "password";
    toggle.innerHTML = icon(show ? "eyeOff" : "eye");
    toggle.setAttribute("aria-label", show ? "Hide password" : "Show password");
    pwInput.focus();
  };
  var resend = sheet.querySelector("#reset-resend");
  function startCooldown() {
    var left = 60;
    resend.disabled = true;
    resend.textContent = "Resend code in " + left + "s";
    if (resetResendTimer) clearInterval(resetResendTimer);
    resetResendTimer = setInterval(function () {
      left--;
      if (left <= 0 || !document.body.contains(resend)) {
        clearInterval(resetResendTimer);
        resetResendTimer = null;
        if (document.body.contains(resend)) {
          resend.disabled = false;
          resend.textContent = "Resend code";
        }
        return;
      }
      resend.textContent = "Resend code in " + left + "s";
    }, 1000);
  }
  if (!prefillCode) startCooldown();
  resend.onclick = function () {
    resend.disabled = true;
    api("/api/auth/forgot-password", { method: "POST", json: { email: email } })
      .then(function (r) {
        toast(r.message || "If that email has an account, we sent a code.");
        startCooldown();
      })
      .catch(function (err) {
        resend.disabled = false;
        toast(err.message, true);
      });
  };
  sheet.querySelector("#reset-form").onsubmit = function (e) {
    e.preventDefault();
    var codeErr = sheet.querySelector("#reset-code-err");
    var pwErr = sheet.querySelector("#reset-password-err");
    codeErr.hidden = true; pwErr.hidden = true;
    sheet.querySelector("#reset-error").innerHTML = "";
    var ok = true;
    if (!/^[0-9]{6}$/.test(codeInput.value.trim())) {
      codeErr.textContent = "Enter the 6-digit code from your email.";
      codeErr.hidden = false; ok = false;
    }
    if (pwInput.value.length < 8) {
      pwErr.textContent = "Use at least 8 characters.";
      pwErr.hidden = false; ok = false;
    }
    if (!ok) { (codeErr.hidden ? pwInput : codeInput).focus(); return; }
    var btn = sheet.querySelector("#reset-submit");
    btn.disabled = true; btn.textContent = "Saving...";
    api("/api/auth/reset-password", { method: "POST", json: {
      email: email, code: codeInput.value.trim(), password: pwInput.value
    }}).then(function () {
      if (resetResendTimer) { clearInterval(resetResendTimer); resetResendTimer = null; }
      closeSheet();
      history.replaceState(null, "", "/#/home");
      toast("Password changed. You are signed in.");
      afterSignIn();
    }).catch(function (err) {
      btn.disabled = false; btn.textContent = "Set new password";
      sheet.querySelector("#reset-error").innerHTML =
        '<p class="form-err">' + esc(err.message) + "</p>";
      codeInput.focus();
      codeInput.select();
    });
  };
}

/* ---------- signed out ---------- */
var authMode = "create";
function renderSignedOut(invite, userInvite) {
  stopCountdown();
  var inviteHtml = "";
  if (invite) {
    inviteHtml = '<div class="invite-banner"><div class="row">' +
      '<span style="color:var(--accent-2);display:flex">' + icon("users", "lg") + "</span>" +
      '<div><strong>' + esc(invite.ownerName) + "</strong> invited you to <strong>" + esc(invite.name) + "</strong>." +
      '<div class="small" style="color:#5C4300;margin-top:3px">Starts ' + esc(shortDate(invite.startDate)) + ". Day 1 is " +
      esc(owedText(invite.startReps || 1, invite)) + ". Create your account below and you are in.</div></div></div></div>";
  }
  var demo = "";
  if (me.demoAllowed) {
    demo = '<div class="divider">or try the demo</div>' +
      '<div class="demo-row"><button class="btn" id="demo-fawaz">Continue as Fawaz</button>' +
      '<button class="btn" id="demo-friend">Continue as Friend</button></div>' +
      '<p class="faint tiny" style="margin-top:10px;text-align:center">Demo login is on for this server.</p>';
  }
  var google = me.googleConfigured
    ? '<div class="google-slot" id="google-signin"></div><div id="google-error"></div><div class="divider">or use email</div>'
    : "";
  app.innerHTML =
    '<div class="landing"><div class="landing-top">' +
    '<a class="logo" href="/">' + logoMark() + "One More</a></div>" +
    inviteHtml +
    '<div class="landing-grid">' + (userInvite ? userInviteHeroHtml(userInvite) : '<section class="hero"><div class="hero-band">' +
    '<div class="hero-mascot">' + mascotSvg() + "</div>") +
    (userInvite ? "" : "<h1>Keep a streak with your friends.</h1>" +
    '<p class="lede">Pick a challenge. Post a short clip every day. Keep the streak.</p>') +
    (userInvite ? "" : '<div class="type-tiles" aria-label="Challenge ideas">' +
      [["dumbbell","Push-ups","push-ups"],["code","Coding","coding"],["book","Reading","reading"],["target","Gym","gym"],["study","Study","studying"],["run","Running","running"],["pen","Writing","writing"],["plus","Anything","custom"]].map(function (t) {
        return '<span class="type-tile" style="' + typeStyle({ activity: t[2] }) + '">' + icon(t[0]) + t[1] + "</span>";
      }).join("") + "</div></div>") +
    (userInvite ? "" : '<div class="how-wrap"><div class="how-diagram" aria-label="How it works">' +
      '<div class="how-step"><span class="how-ic">' + icon("users") + '</span><strong>1. Pick a friend</strong><span>Send this to one friend</span></div>' +
      '<span class="how-arrow" aria-hidden="true">' + icon("chevR") + "</span>" +
      '<div class="how-step"><span class="how-ic">' + icon("camera") + '</span><strong>2. Post proof</strong><span>Short clip. Ten seconds is enough.</span></div>' +
      '<span class="how-arrow" aria-hidden="true">' + icon("chevR") + "</span>" +
      '<div class="how-step"><span class="how-ic">' + flameSvg() + '</span><strong>3. Approve each other</strong><span>Keep the streak alive</span></div></div>' +
      '<p class="muted small" style="margin-top:12px;text-align:center">Post any time today. Your friend has 24 hours to approve it. Miss a day and you lose.</p></div>') +
    (userInvite ? "" : "</section>") +
    '<section class="card auth-card" aria-label="Create account or sign in">' +
    '<h2 id="auth-title">' + (userInvite ? "Join " + esc(firstName(userInvite.user.name)) + " on One More" : "Create your account") + "</h2>" +
    '<p class="muted small" id="auth-sub" style="margin-bottom:20px">' +
    (userInvite
      ? "Create your account and you become friends with " + esc(firstName(userInvite.user.name)) + " straight away."
      : "One account, then send it to one friend and challenge them.") + "</p>" +
    google +
    '<div class="seg" role="group" aria-label="Create account or sign in" style="margin-bottom:18px">' +
    '<button type="button" id="tab-create" aria-pressed="true">Create account</button>' +
    '<button type="button" id="tab-signin" aria-pressed="false">Sign in</button></div>' +
    '<form id="auth-form" novalidate><div class="form-grid" style="margin-top:0">' +
    '<div id="name-field"><label class="field" for="auth-name">Your name</label>' +
    '<input class="input" id="auth-name" autocomplete="name" maxlength="60" placeholder="What your friend calls you" aria-describedby="name-err">' +
    '<p class="field-err" id="name-err" hidden></p></div>' +
    '<div><label class="field" for="auth-email">Email</label>' +
    '<input class="input" id="auth-email" type="email" autocomplete="email" placeholder="you@example.com" aria-describedby="email-err">' +
    '<p class="field-err" id="email-err" hidden></p></div>' +
    '<div><label class="field" for="auth-password">Password</label>' +
    '<div class="pw-wrap"><input class="input" id="auth-password" type="password" autocomplete="new-password" placeholder="At least 8 characters" aria-describedby="password-hint password-err">' +
    '<p class="muted small" id="password-hint" style="margin-top:6px">At least 8 characters.</p>' +
    '<button type="button" class="pw-toggle" id="pw-toggle" aria-label="Show password">' + icon("eye") + "</button></div>" +
    '<p class="field-err" id="password-err" hidden></p></div>' +
    '<div id="auth-error"></div>' +
    '<button type="submit" class="btn primary big block" id="auth-submit">Create account</button>' +
    "</div></form>" +
    '<p style="margin-top:10px"><button type="button" class="forgot-link" id="forgot-link">Forgot your password?</button></p>' +
    demo +
    '<p class="faint tiny" style="margin-top:20px;text-align:center">Only your challenge friends see your videos.</p>' +
    "</section></div>" +
    '<footer class="landing-footer"><a href="/privacy">Privacy</a>' +
    '<a href="mailto:fawazsibrahim@gmail.com">Contact</a>' +
    '<a href="#" id="report-bug-link">Report a problem</a></footer></div>';
  var heroFlame = app.querySelector(".hero-flame svg");
  if (heroFlame) { heroFlame.style.width = "54px"; heroFlame.style.height = "54px"; }
  app.querySelectorAll(".invite-stat svg").forEach(function (svg) {
    svg.style.width = "21px"; svg.style.height = "21px"; svg.style.fill = "var(--accent)";
  });
  wireAuthForm();
  var bugLink = document.getElementById("report-bug-link");
  if (bugLink) bugLink.onclick = function (e) { e.preventDefault(); openBugSheet("Sign in"); };
  ["fawaz", "friend"].forEach(function (who) {
    var b = document.getElementById("demo-" + who);
    if (b) b.onclick = function () {
      b.disabled = true;
      api("/auth/demo", { method: "POST", json: { who: who, inviteUsername: pendingInviteUsername } })
        .then(afterSignIn)
        .catch(function (err) { b.disabled = false; showAuthError(err.message); });
    };
  });
  initGoogleSignIn();
}
function showAuthError(msg) {
  var box = document.getElementById("auth-error");
  if (box) box.innerHTML = '<p class="form-err">' + esc(msg) + "</p>";
}
function setAuthMode(mode) {
  authMode = mode;
  var create = mode === "create";
  document.getElementById("tab-signin").setAttribute("aria-pressed", create ? "false" : "true");
  document.getElementById("tab-create").setAttribute("aria-pressed", create ? "true" : "false");
  document.getElementById("name-field").hidden = !create;
  document.getElementById("auth-title").textContent = create ? "Create your account" : "Welcome back";
  document.getElementById("auth-sub").textContent = pendingInviteUsername
    ? "Create your account and you become friends straight away."
    : create
      ? "One account, then start or join a challenge."
      : "Sign in to see today and your streak.";
  document.getElementById("auth-submit").textContent = create ? "Create account" : "Sign in";
  document.getElementById("auth-password").setAttribute("autocomplete", create ? "new-password" : "current-password");
  document.getElementById("auth-password").placeholder = create ? "At least 8 characters" : "Your password";
  document.getElementById("auth-error").innerHTML = "";
}
function fieldError(id, msg) {
  var el = document.getElementById(id);
  if (!el) return;
  el.textContent = msg || "";
  el.hidden = !msg;
  var input = document.querySelector('[aria-describedby~="' + id + '"]');
  if (input) {
    if (msg) input.setAttribute("aria-invalid", "true");
    else input.removeAttribute("aria-invalid");
  }
}
function wireAuthForm() {
  var forgot = document.getElementById("forgot-link");
  if (forgot) forgot.onclick = function () {
    openForgotSheet(document.getElementById("auth-email").value.trim(), "");
  };
  document.getElementById("tab-signin").onclick = function () { setAuthMode("signin"); };
  document.getElementById("tab-create").onclick = function () { setAuthMode("create"); };
  var pw = document.getElementById("auth-password");
  var toggle = document.getElementById("pw-toggle");
  toggle.onclick = function () {
    var show = pw.type === "password";
    pw.type = show ? "text" : "password";
    toggle.innerHTML = icon(show ? "eyeOff" : "eye");
    toggle.setAttribute("aria-label", show ? "Hide password" : "Show password");
    pw.focus();
  };
  document.getElementById("auth-form").onsubmit = function (e) {
    e.preventDefault();
    var name = document.getElementById("auth-name").value.trim();
    var email = document.getElementById("auth-email").value.trim();
    var password = pw.value;
    var ok = true;
    fieldError("name-err", "");
    fieldError("email-err", "");
    fieldError("password-err", "");
    document.getElementById("auth-error").innerHTML = "";
    if (authMode === "create" && !name) { fieldError("name-err", "Tell us your name so your friend knows it is you."); ok = false; }
    if (!/^[^\\s@]+@[^\\s@]+\\.[^\\s@]+$/.test(email)) { fieldError("email-err", "That email does not look right."); ok = false; }
    if (!password) { fieldError("password-err", "Type your password."); ok = false; }
    else if (authMode === "create" && password.length < 8) { fieldError("password-err", "Use at least 8 characters."); ok = false; }
    if (!ok) {
      var firstBad = document.querySelector('#auth-form [aria-invalid="true"]');
      if (firstBad) firstBad.focus();
      return;
    }
    var btn = document.getElementById("auth-submit");
    btn.disabled = true;
    btn.textContent = authMode === "create" ? "Creating account..." : "Signing in...";
    var request = authMode === "create"
      ? api("/auth/register", { method: "POST", json: { name: name, email: email, password: password, inviteUsername: pendingInviteUsername } })
      : api("/auth/login", { method: "POST", json: { email: email, password: password, inviteUsername: pendingInviteUsername } });
    request.then(afterSignIn).catch(function (err) {
      btn.disabled = false;
      btn.textContent = authMode === "create" ? "Create account" : "Sign in";
      if (err.status === 409) {
        showAuthError(err.message || "That email already has an account. Sign in instead.");
        setAuthMode("signin");
        document.getElementById("auth-email").value = email;
        showAuthError(err.message || "That email already has an account. Sign in instead.");
      } else if (err.status === 401) {
        showAuthError(err.message || "That email and password do not match an account.");
      } else if (err.status === 429) {
        showAuthError(err.message || "Too many tries. Wait a bit and try again.");
      } else {
        showAuthError(err.message);
      }
    });
  };
}
function afterSignIn() {
  return api("/api/me").then(function (data) {
    me = data;
    if (!me.user) { renderSignedOut(null); return; }
    var join = pendingJoinCode;
    pendingJoinCode = null;
    var invitedBy = pendingInviteUsername;
    pendingInviteUsername = null;
    function enter() {
      if (location.pathname.indexOf("/join/") === 0 || location.pathname.indexOf("/u/") === 0) {
        history.replaceState(null, "", invitedBy ? "/#/friends" : "/#/home");
      }
      renderShell();
      route();
      setTimeout(function () { maybePushPrompt(true); }, 700);
      if (invitedBy) {
        toast("You are friends now. Challenge them from the Friends tab.");
      }
    }
    if (join) {
      return api("/api/challenges/join", { method: "POST", json: { code: join } })
        .then(function (r) {
          setSelectedChallengeId(r.id);
          history.replaceState(null, "", "/#/challenge/" + r.id);
          renderShell();
          route();
          toast("You are in. Short clip every day.");
          setTimeout(function () { maybePushPrompt(true); }, 700);
        })
        .catch(function (err) {
          enter();
          toast(err.message, true);
        });
    }
    enter();
  });
}

/* Google Identity Services: Google hands the browser an ID token, we
   post it to the server, the server checks it and starts the session. */
var googleScriptPending = false;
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
        api("/auth/google", { method: "POST", json: { credential: response.credential, inviteUsername: pendingInviteUsername } })
          .then(afterSignIn)
          .catch(function (err) { showAuthError(err.message); });
      }
    });
    google.accounts.id.renderButton(holder, {
      theme: "outline",
      size: "large",
      text: "continue_with",
      shape: "pill",
      width: Math.min(380, holder.clientWidth || 320)
    });
  }
  if (window.google && google.accounts && google.accounts.id) { render(); return; }
  if (googleScriptPending) return;
  googleScriptPending = true;
  var script = document.createElement("script");
  script.src = "https://accounts.google.com/gsi/client";
  script.async = true;
  script.defer = true;
  script.onload = render;
  script.onerror = function () {
    showAuthError("Google sign-in could not load. Use email below, or check your connection and reload.");
  };
  document.head.appendChild(script);
}


/* ---------- personal invite link /u/username ---------- */
function userInviteHeroHtml(data) {
  var u = data.user;
  var first = firstName(u.name);
  return '<section class="card" style="padding:30px 24px"><div class="invite-person">' +
    avatarHtml(u, "lg") +
    '<h1 style="font-size:30px;margin-top:10px">' + esc(first) + " wants to challenge you</h1>" +
    '<p class="username-line">' + esc(u.name) + " &middot; @" + esc(u.username) + "</p>" +
    (u.bio ? '<p class="bio-line">' + esc(u.bio) + "</p>" : "") +
    '<div class="invite-stats">' +
    '<div class="invite-stat"><div class="v">' + flameSvg() + fmt(data.streak || 0) + '</div><div class="t">Day streak</div></div>' +
    '<div class="invite-stat"><div class="v">' + fmt(data.challengeCount || 0) + '</div><div class="t">' +
    (data.challengeCount === 1 ? "Challenge" : "Challenges") + "</div></div></div>" +
    '<p class="muted" style="max-width:440px;margin-top:12px">Pick a challenge together. ' +
    "Post a short clip every day. Ten seconds is enough. Miss a day and you lose.</p>" +
    "</div></section>";
}
function renderUserInvite(username) {
  pendingInviteUsername = username;
  app.innerHTML = '<div class="landing"><div class="landing-top">' +
    '<a class="logo" href="/">' + logoMark() + "One More</a></div>" +
    skeletonView("list") + "</div>";
  api("/api/users/" + encodeURIComponent(username)).then(function (data) {
    if (!me.user) {
      renderSignedOut(null, data);
      setAuthMode("create");
      return;
    }
    pendingInviteUsername = null;
    renderShell();
    drawUserInvite(data);
  }).catch(function (err) {
    pendingInviteUsername = null;
    if (!me.user) {
      renderSignedOut(null);
      showAuthError("That invite link does not work. Ask your friend to send it again.");
      return;
    }
    renderShell();
    errorView(err, function () { renderUserInvite(username); });
  });
}
function drawUserInvite(data) {
  var view = document.getElementById("view");
  var u = data.user;
  var first = firstName(u.name);
  var actions = "";
  if (data.isMe) {
    actions = '<p class="muted" style="text-align:center">This is your own invite link. Send this to one friend.</p>' +
      '<div style="margin-top:16px">' + inviteCardHtml() + "</div>";
  } else {
    actions = '<div class="two-actions" style="max-width:460px;margin:0 auto">' +
      (data.isFriend
        ? '<button class="btn" disabled>' + icon("check", "sm") + "Already friends</button>"
        : '<button class="btn" id="invite-add-friend">' + icon("userPlus", "sm") + "Add friend</button>") +
      '<button class="btn primary" id="invite-challenge">' + icon("target", "sm") + "Challenge " + esc(first) + "</button></div>";
  }
  var open = (data.openChallenges || []).filter(function (c) { return !c.viewerIsMember; });
  var openHtml = "";
  if (!data.isMe && open.length) {
    openHtml = '<div class="section-head"><h2>Join one of ' + esc(first) + "'s challenges</h2></div>" +
      open.map(function (c) {
        return '<div class="card"><div class="row"><div class="grow" style="min-width:0">' +
          '<h3>' + esc(c.name) + "</h3>" +
          '<p class="muted small" style="margin-top:3px">' +
          (c.phase === "before"
            ? "Starts " + esc(shortDate(c.startDate)) + ". Day 1 is " + esc(owedText(c.repsToday, c)) + "."
            : "Day " + c.dayNumber + " of " + c.durationDays + ". Today: " + esc(owedText(c.repsToday, c)) + ".") +
          " " + fmt(c.memberCount) + (c.memberCount === 1 ? " person" : " people") + " in.</p></div>" +
          (c.inviteCode
            ? '<button class="btn primary small-btn" data-join-open="' + esc(c.inviteCode) + '">Join</button>'
            : '<span class="faint small" style="font-weight:700">Add ' + esc(first) + ' as a friend to join</span>') +
          "</div></div>";
      }).join("");
  }
  view.innerHTML = '<div class="stack">' + userInviteHeroHtml(data) + actions + openHtml +
    '<p style="text-align:center"><a href="#/friends" class="small" style="font-weight:700">Go to Friends</a></p></div>';
  view.querySelectorAll(".invite-stat svg").forEach(function (svg) {
    svg.style.width = "21px"; svg.style.height = "21px"; svg.style.fill = "var(--accent)";
  });
  wireInviteCard(view);
  var addBtn = document.getElementById("invite-add-friend");
  if (addBtn) addBtn.onclick = function () {
    addBtn.disabled = true;
    api("/api/friends/add", { method: "POST", json: { username: u.username } })
      .then(function () {
        toast("You and " + first + " are friends now.");
        renderUserInvite(u.username);
      })
      .catch(function (err) { addBtn.disabled = false; toast(err.message, true); });
  };
  var challengeBtn = document.getElementById("invite-challenge");
  if (challengeBtn) challengeBtn.onclick = function () {
    if (!data.isFriend) {
      api("/api/friends/add", { method: "POST", json: { username: u.username } })
        .then(function () { openCreateSheet({ userId: u.id, name: u.name }); })
        .catch(function (err) { toast(err.message, true); });
    } else {
      openCreateSheet({ userId: u.id, name: u.name });
    }
  };
  view.querySelectorAll("[data-join-open]").forEach(function (btn) {
    btn.onclick = function () {
      btn.disabled = true;
      btn.textContent = "Joining...";
      api("/api/challenges/join", { method: "POST", json: { code: btn.getAttribute("data-join-open") } })
        .then(function (r) {
          toast("You are in. Short clip every day.");
          setSelectedChallengeId(r.id);
          history.replaceState(null, "", "/#/challenge/" + r.id);
          route();
        })
        .catch(function (err) { btn.disabled = false; btn.textContent = "Join"; toast(err.message, true); });
    };
  });
}

/* ---------- challenge invite link ---------- */
function renderJoin(code) {
  pendingJoinCode = code;
  app.innerHTML = '<div class="landing"><div class="landing-top">' +
    '<a class="logo" href="/">' + logoMark() + "One More</a></div>" +
    skeletonView("list") + "</div>";
  api("/api/invite/" + encodeURIComponent(code)).then(function (invite) {
    if (!me.user) { renderSignedOut(invite); return; }
    if (invite.alreadyMember) {
      pendingJoinCode = null;
      history.replaceState(null, "", "/#/challenge/" + invite.challengeId);
      renderShell();
      route();
      return;
    }
    renderShell();
    var view = document.getElementById("view");
    view.innerHTML = '<div class="stack"><div class="card" style="padding:28px 24px">' +
      '<div class="empty-ic" style="width:64px;height:64px;border-radius:20px;background:var(--accent-soft);border:1px solid rgba(255,107,44,.35);display:flex;align-items:center;justify-content:center;color:var(--accent-2);margin-bottom:18px">' + icon("users", "lg") + "</div>" +
      "<h1>" + esc(invite.name) + "</h1>" +
      '<p style="margin-top:12px"><strong>' + esc(invite.ownerName) + "</strong> invited you. " + fmt(invite.memberCount) +
      (invite.memberCount === 1 ? " person is" : " people are") + " in so far.</p>" +
      '<p class="muted" style="margin-top:10px">Starts ' + esc(niceDate(invite.startDate)) + ". Day 1 is " + esc(owedText(invite.startReps || 1, invite)) +
      ", then " + (invite.dailyIncrease == null ? 1 : invite.dailyIncrease) + " more " + esc(unitOf(invite)) +
      " every day for " + fmt(invite.durationDays || 365) + " days. A short clip every day. Ten seconds is enough.</p>" +
      '<p class="muted" style="margin-top:10px">' + esc(invite.stake || "Loser buys dinner, winner picks the place") + ".</p>" +
      '<div id="join-page-error" style="margin-top:16px"></div>' +
      '<button class="btn primary big block" id="join-page-btn" style="margin-top:20px">Join this challenge</button>' +
      '<a class="btn block" href="#/home" style="margin-top:10px">Not now</a></div></div>';
    document.getElementById("join-page-btn").onclick = function () {
      var btn = this;
      btn.disabled = true;
      btn.textContent = "Joining...";
      api("/api/challenges/join", { method: "POST", json: { code: code } })
        .then(function (r) {
          pendingJoinCode = null;
          setSelectedChallengeId(r.id);
          history.replaceState(null, "", "/#/challenge/" + r.id);
          route();
          toast("You are in. Short clip every day.");
        })
        .catch(function (err) {
          btn.disabled = false;
          btn.textContent = "Join this challenge";
          document.getElementById("join-page-error").innerHTML = '<p class="form-err">' + esc(err.message) + "</p>";
        });
    };
  }).catch(function (err) {
    pendingJoinCode = null;
    if (!me.user) {
      renderSignedOut(null);
      showAuthError("That invite link does not work. Ask your friend to send it again.");
      return;
    }
    renderShell();
    errorView(err, function () { renderJoin(code); });
  });
}

/* ---------- router ---------- */
function route() {
  if (!me || !me.user) return;
  if (currentRoute().name !== "chat") stopChatPoll();
  // A signed-in user never sees the landing or create-account form.
  // If the shell is not on screen (invite or join page), rebuild it.
  if (!document.getElementById("view")) renderShell();
  stopCountdown();
  closeSheet();
  var r = currentRoute();
  markNav();
  window.scrollTo(0, 0);
  var viewEl = document.getElementById("view");
  if (viewEl) {
    viewEl.classList.remove("view-enter");
    void viewEl.offsetWidth;
    viewEl.classList.add("view-enter");
  }
  if (r.name === "chat" && r.arg) viewChat(r.arg);
  else if (r.name === "friends") viewFriends();
  else if (r.name === "record") viewRecord();
  else if (r.name === "history") viewHistory();
  else if (r.name === "profile") viewProfile();
  else if (r.name === "challenge" && r.arg) viewChallenge(r.arg);
  else viewHome();
}
function boot() {
  // Reset link: take the code out of the address bar straight away so
  // it does not sit in history, then open the reset sheet prefilled.
  var resetParams = null;
  if (location.pathname === "/reset") {
    var q = new URLSearchParams(location.search);
    resetParams = { email: q.get("email") || "", code: q.get("code") || "" };
    history.replaceState(null, "", "/");
  }
  app.innerHTML = '<div class="landing"><div class="landing-top">' +
    '<a class="logo" href="/">' + logoMark() + "One More</a></div>" + skeletonView("list") + "</div>";
  api("/api/me").then(function (data) {
    me = data;
    var path = location.pathname;
    var joinMatch = path.match(/^\\/join\\/([A-Za-z0-9]+)$/);
    var challengeMatch = path.match(/^\\/c\\/([A-Za-z0-9-]+)$/);
    var userMatch = path.match(/^\\/u\\/([A-Za-z0-9_]+)$/);
    if (resetParams) {
      renderSignedOut(null);
      setAuthMode("signin");
      openForgotSheet(resetParams.email, resetParams.code);
      return;
    }
    if (joinMatch) { renderJoin(joinMatch[1].toUpperCase()); return; }
    if (userMatch) { renderUserInvite(userMatch[1].toLowerCase()); return; }
    if (!me.user) { renderSignedOut(null); return; }
    if (challengeMatch) history.replaceState(null, "", "/#/challenge/" + challengeMatch[1]);
    else if (path === "/new") history.replaceState(null, "", "/#/home");
    else if (!location.hash) history.replaceState(null, "", "/#/home");
    renderShell();
    route();
    refreshChallenges().catch(function () {});
    setTimeout(function () { maybePushPrompt(false); }, 900);
  }).catch(function () {
    app.innerHTML = '<div class="landing"><div class="card error-box" style="margin-top:60px">' +
      "<h2>One More could not reach the server</h2>" +
      '<p class="muted" style="margin:10px 0 20px">Check your connection and try again.</p>' +
      '<button class="btn primary" id="boot-retry">Try again</button></div></div>';
    document.getElementById("boot-retry").onclick = function () { location.reload(); };
  });
}
window.addEventListener("hashchange", function () {
  if (me && me.user) route();
});
boot();
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(function () {});
</script>
</body>
</html>`;

export const PRIVACY_HTML = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>Privacy - One More</title>
<meta name="description" content="What One More stores, who can see your videos, and how to ask for your data to be deleted.">
<meta property="og:type" content="website">
<meta property="og:site_name" content="One More">
<meta property="og:title" content="Privacy - One More">
<meta property="og:description" content="What One More stores, who can see your videos, and how to ask for your data to be deleted.">
<meta property="og:url" content="https://one-more.fawazsibrahim.workers.dev/privacy">
<meta property="og:image" content="https://one-more.fawazsibrahim.workers.dev/og.png?v=20261230-1">
<meta property="og:image:type" content="image/png">
<meta property="og:image:width" content="1200">
<meta property="og:image:height" content="630">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:image" content="https://one-more.fawazsibrahim.workers.dev/og.png?v=20261230-1">
<meta name="theme-color" content="#FF8A1E">
<link rel="icon" href="/icon.svg" type="image/svg+xml">
<style>
  body{background:#FFF6E9;color:#2B1A0E;font-family:-apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,Helvetica,Arial,sans-serif;font-size:16px;line-height:1.55;margin:0}
  main{max-width:640px;margin:0 auto;padding:26px 20px 70px}
  h1{font-size:32px;margin:0 0 8px;font-weight:850}
  h2{font-size:19px;margin:30px 0 8px}
  p,li{margin:0 0 10px}
  .muted{color:#6B4A33}
  a{color:#A84302}
  .logo{display:inline-flex;align-items:center;gap:9px;font-weight:850;font-size:19px;color:#2B1A0E;text-decoration:none;margin-bottom:30px}
  .logo-mark{width:40px;height:40px;border-radius:12px;overflow:hidden;display:flex;align-items:center;justify-content:center}
  .logo-mark svg{width:100%;height:100%}
  .card{background:#FFFFFF;border:1.5px solid #F3E2C8;border-radius:24px;padding:22px 24px;box-shadow:0 5px 16px rgba(146,64,14,.10)}
</style>
</head>
<body>
<main>
<a class="logo" href="/"><span class="logo-mark"><svg viewBox="0 0 512 512" aria-hidden="true"><rect width="512" height="512" rx="118" fill="#FF9E1B"/><path d="M256 18c26 44 64 62 64 104 0 30-28 52-64 52s-64-22-64-52c0-20 10-34 22-48 4 16 12 26 24 32-6-34 2-64 18-88z" fill="#E8590C"/><ellipse cx="168" cy="252" rx="40" ry="58" fill="#2B1A0E"/><path d="M402 196 312 262l92 8" fill="none" stroke="#2B1A0E" stroke-width="42" stroke-linecap="round" stroke-linejoin="round"/><path d="M128 356c44 58 112 88 184 76 58-10 104-46 128-96" fill="none" stroke="#2B1A0E" stroke-width="44" stroke-linecap="round"/></svg></span>One More</a>
<h1>Privacy</h1>
<p class="muted">Last updated 28 December 2026.</p>
<p>One More is a small challenge app for you and your friend. You sign in with Google or with an email and password, start a challenge together for push-ups, coding, reading or anything else, and post a short video every day as proof. This page says what the app stores and who can see it.</p>

<div class="card" style="margin-top:24px">
<h2 style="margin-top:0">What we store</h2>
<ul>
<li>If you sign in with Google: your name, email address, and profile photo. We do not get your Google password.</li>
<li>If you create an account with email: your name, email address, and your password stored hashed, never as plain text. The hash cannot be turned back into your password.</li>
<li>Your profile: your username, short bio, and profile photo if you upload one. Your username, name, bio and photo are visible to anyone who opens your invite link, because that is how friends find you.</li>
<li>Your friends list: who you added, and who added you through an invite link.</li>
<li>Your challenges: the name, activity, unit, start date, stake, timezone, and who joined.</li>
<li>Your daily proof videos, plus any note you write with them.</li>
<li>Kudos and nudges you send or receive inside a challenge.</li>
<li>A session cookie so you stay signed in. It is only used for sign-in.</li>
<li>If you turn on notifications: a push subscription for this device, so we can tell you when your friend posts, approves, nudges or messages you, and remind you in the evening if your streak is at risk. Turn it off in Profile and the subscription is deleted.</li>
</ul>
</div>

<h2>Who can see your videos</h2>
<p>Only people in the same challenge can watch your proof videos. Someone who is not in the challenge cannot open them, even with a direct link. Your name, username, bio and profile photo are shown to your friends, to people in your challenges, and to anyone who opens your personal invite link.</p>

<h2>What we do not do</h2>
<p>There are no ads. We do not sell your data. We do not use your videos for anything except showing them to your challenge members as proof.</p>

<h2>Where the data lives</h2>
<p>The app runs on Cloudflare. Account and challenge records are stored in a Cloudflare database, and videos are stored in Cloudflare storage.</p>

<h2>Deleting your data</h2>
<p>Email <a href="mailto:fawazsibrahim@gmail.com">fawazsibrahim@gmail.com</a> from the address you signed in with and ask for your account and videos to be deleted. We will delete them and confirm by reply.</p>

<h2>Questions</h2>
<p>For anything about this page or your data, email <a href="mailto:fawazsibrahim@gmail.com">fawazsibrahim@gmail.com</a>.</p>
<p class="muted" style="margin-top:34px">One More v6.2</p>
</main>
</body>
</html>`;
