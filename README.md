# One More

Keep a streak with your friends. Any challenge for 2027, a short clip every day, miss a day and you lose. Ten seconds is enough.

Live: https://one-more.fawazsibrahim.workers.dev

Day 1 (January 1): one push-up. Every day after that, one more. Day 365 is 365 push-ups, which is 66,795 push-ups each in one year. Every day you post a short clip of you doing them. Ten seconds is enough. Miss a day and you lose. Loser buys dinner, winner picks the place.

That push-up challenge is the default, not the limit. A challenge can be anything you type: coding for 30 minutes plus 5 a day, reading 10 pages, running 2 km, writing 200 words. Pick a preset (Push-ups, Coding, Reading, Gym, Study, Running, Writing) or Custom and type the activity, the unit, the day 1 amount, the daily increase (0 for the same every day), the start date and the number of days. Proof is still a short clip every day. Ten seconds is enough.

The app has five screens on a bottom nav: Home (today's amount, who has posted, the team streak flame, time left until midnight), Friends (your friends, your personal invite link, challenge invites), Record (record or pick a video and post it), History (past days and videos), and Profile (photo, username, bio, stats, your invite link). Your friend can watch your video and leave kudos. Videos are capped at 20MB and the app says so before you upload.

Every user has a personal invite link, like `/u/fawaz`. Send this to one friend: they see your photo, name, streak and challenges, make an account, and you become friends straight away. Then either of you can challenge the other; the other person gets an invite in the app to accept or decline. Challenge invite links (`/join/CODE`) still work too and put someone straight into that challenge.

## Stack

Everything runs on Cloudflare, in one place:

- One Cloudflare Worker serves the app and the API (`src/index.js`, `src/ui.js`)
- D1 for users, friendships, challenges, members, proofs, nudges, kudos reactions and challenge invites (`migrations/0001_init.sql` to `migrations/0007_push_notifications.sql`)
- Workers KV for the video files and profile photos (photos are cropped square and shrunk to about 512px in the browser before upload), behind a small adapter in `src/storage.js` so R2 can replace it later. KV is used because it works on the free plan with no payment method on the account. R2 needs a payment method.
- Sign-in with Google or with email and password. Google uses Identity Services ID tokens (public client ID only, no client secret). Email accounts store only a salted, hashed password (PBKDF2), never the password itself. Forgot password emails a 6-digit code (and a reset link with the same code) through Brevo; the code works for 15 minutes, once, and resetting signs out every other session. Google-only accounts can set a password the same way. Either way the Worker sets an httpOnly session cookie.
- No build step and no frontend framework. Vanilla JS.

## Run it locally

```sh
npm install
cp .dev.vars.example .dev.vars
npm run db:migrate:local
npm run dev
```

Open http://127.0.0.1:8787. The local `.dev.vars` turns on demo login, so you can sign in as Fawaz in one browser and as Friend in a private window, create a challenge that starts today, join with the invite link, and post videos. Demo login only works while `ALLOW_DEMO_LOGIN=1` and it is off in production.

Tests:

```sh
npm test          # unit tests for reps, streaks, timezone day boundaries and Google token checking
npm run test:e2e  # needs the dev server running; exercises login, create, join, upload, streak, history, permissions
```

## Deploy to Cloudflare

You need a free Cloudflare account. No card is needed for Workers, D1 or KV on the free plan.

```sh
npx wrangler login

# 1. Create the database. Copy the database_id it prints into wrangler.toml.
npx wrangler d1 create one-more-db

# 2. Create the KV namespace for videos. Copy the id it prints into wrangler.toml
#    as the VIDEOS binding id.
npx wrangler kv namespace create VIDEOS

# 3. Create the tables in the live database.
npm run db:migrate:remote

# 4. Set the session secret (any long random string).
npx wrangler secret put SESSION_SECRET

# 5. Deploy. This prints your live URL, like https://one-more.<your-subdomain>.workers.dev
npm run deploy
```

Demo login is already off in production (`ALLOW_DEMO_LOGIN = "0"` in `wrangler.toml`). Leave it off once the app is live.

## Turn on Google sign-in

Sign-in uses Google Identity Services ID tokens, so there is no client secret to store or pass around. The client ID is public. Google only needs to know which website is allowed to ask, so deploy once to get the live URL, then:

1. Go to https://console.cloud.google.com and create a project, for example "One More".
2. Open "APIs and Services", then "OAuth consent screen". Pick External, fill in the app name "One More" and your email, and save. Add yourself and your friend as test users, or publish the app.
3. Open "Credentials", then "Create credentials", then "OAuth client ID". Pick "Web application".
4. Under "Authorized JavaScript origins" add your live origin, with no path after it:
   `https://one-more.fawazsibrahim.workers.dev`
   If you test Google sign-in locally too, also add `http://127.0.0.1:8787` and `http://localhost:8787`.
   You do not need any redirect URI for this flow. Leave that section empty.
5. Copy the client ID it gives you (it ends in `.apps.googleusercontent.com`) and put it in `wrangler.toml` as the `GOOGLE_CLIENT_ID` var, then deploy:

```sh
npm run deploy
```

Open the live URL and sign in with Google. Create the real challenge starting 2027-01-01 and send your friend the invite link. Once Google sign-in works, make sure `ALLOW_DEMO_LOGIN` is `"0"` in `wrangler.toml` so the demo buttons are gone.

## How the rules work in the app

- The deadline is midnight in the challenge timezone (Africa/Lagos by default). The today screen counts down to it, with an hourglass warning in the last 4 hours if someone has not posted.
- The flame is the team streak: consecutive days where everyone in the challenge posted. At 100 it becomes the hundred symbol.
- One video per person per day. You can replace today's video any time before midnight.
- Miss a full day after the start and you are out. The last person standing wins, picks the restaurant in the app, and dinner is owed. If everyone goes out, whoever lasted longest wins.
- A rematch button on a finished challenge starts a fresh one the next day with a new invite link.
- Push notifications (Web Push with VAPID, no third party service): the app asks right after sign-in, and Profile has an on/off switch with honest state (on, off, blocked, or add to home screen first on iPhone, where notifications only work from the installed app). Your friend posting proof, approving you, nudging you, challenging you or messaging you sends a push. A Cron Trigger every 30 minutes sends one evening reminder if you have not posted by 7pm challenge time, and one reminder when a proof has waited 4 hours for approval. Never in quiet hours (10pm to 8am), deduped in the database, daily cap, chat pushes cooled down and never carry the message text. Turning notifications off deletes the device subscriptions, and signing out deletes that device too. The VAPID private key is only a Cloudflare secret (`VAPID_PRIVATE_KEY`, with `VAPID_PUBLIC_KEY` and `VAPID_SUBJECT` alongside it).

## Limits worth knowing

- Videos are capped at 20MB. A one minute phone video at normal quality is usually fine. Long or 4K videos will need a shorter take or lower camera quality.
- KV storage on the free plan is 1GB total, and each video read counts against daily limits. Two people posting daily for a year will outgrow the free tier at some point. When that happens, enable R2 (needs a payment method, then it is cheap) and swap the adapter in `src/storage.js`. The rest of the app does not change.
- Only members of a challenge can watch its videos. Every video request checks membership on the server.

## Files

- `src/index.js` the Worker: pages, API, sessions, uploads
- `src/google-auth.js` Google ID token checking: signature, issuer, audience, expiry
- `src/password.js` password hashing and checking (PBKDF2)
- `src/reset.js` forgot-password code, expiry and email wording
- `src/push.js` Web Push: VAPID signing, RFC 8291 payload encryption, notification wording, reminder selection
- `src/ui.js` the whole frontend (HTML, CSS, vanilla JS), PWA manifest and icons
- `src/logic.js` pure challenge maths: reps, totals, streaks, timezone boundaries
- `src/storage.js` video storage adapter (KV now, R2 later)
- `migrations/` database schema, applied in order
- `test/*.test.js` unit tests (including `test/reset.test.js` with a stubbed Brevo), `test/e2e.mjs` end to end checks. For the e2e reset and push checks, set the test Brevo and push stub vars from `.dev.vars.example` in `.dev.vars` so no real email or push is sent
- `wrangler.toml` Cloudflare config. Fill in the D1 and KV ids before deploying.
