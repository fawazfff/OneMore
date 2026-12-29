# Security in One More

What is in place, in plain words.

## Headers

Every response, including errors, videos and range replies, carries:

- Content-Security-Policy: only this site's own code and styles, Google
  sign-in script and frame, Google profile photos, and same-origin or
  blob video. No framing by other sites, no plugins.
- X-Content-Type-Options: nosniff
- X-Frame-Options: DENY
- Referrer-Policy: strict-origin-when-cross-origin
- Permissions-Policy: camera and microphone for this site only, no
  geolocation, payment or USB.
- Strict-Transport-Security on HTTPS.
- Cross-Origin-Opener-Policy and Cross-Origin-Resource-Policy.

## Sessions and CSRF

- Session cookie is HttpOnly, Secure on HTTPS, SameSite=Lax, 30 days.
- Only a SHA-256 hash of the session token, mixed with SESSION_SECRET,
  is stored. The secret lives in Cloudflare, never in this repo.
- Signing in rotates the session: the old session row is deleted.
- Signing out deletes the server session and clears both cookies.
- Every state-changing route needs the CSRF token header, compared in
  constant time, and an Origin or Referer from this site when the
  browser sends one. Logout included.

## Accounts

- Passwords are PBKDF2-SHA256, 100,000 iterations, per-user salt,
  constant-time compare.
- Wrong password, unknown email and Google-only email all return the
  same message and run the same hashing work, so timing and wording do
  not reveal which emails have accounts.
- Registering with an existing email returns one generic message.
- Failed logins, registrations and Google attempts are rate limited per
  email and IP. Username availability checks are rate limited too.
- Google ID tokens are verified on the server: signature against
  Google's keys, issuer, audience, expiry. No client secret is used.
- Demo login refuses unless ALLOW_DEMO_LOGIN is exactly "1", which is
  only set for local testing.
- Forgot password always answers the same generic message, known email
  or not, rate limited or not, Brevo up or down. The 6-digit code is
  stored only as a hash, expires in 15 minutes, allows 5 tries, works
  once, and a new request kills the old code. Requests are rate limited
  per email and per IP. The reset link carries the code, so that page
  is no-store, sends no referrer, is never cached by the service
  worker, and the app strips the code from the address bar on open.
  A successful reset revokes every session, then signs in fresh.
  Google-only accounts can set a password by reset.

## Who can see what

- Challenge pages, history, proof videos, kudos, nudges, restaurant and
  rematch all check membership. Non-members get 404, same as a
  challenge that does not exist.
- Challenge invites can only be accepted or declined by the person they
  were sent to.
- Profile edit and avatar routes only ever touch your own account.
- The public profile endpoint returns name, username, bio, photo, streak
  and challenge summaries. No email. Challenge invite codes are only
  included for the owner, a friend, or an existing member.
- Adding a friend by raw user id only works for people already in a
  challenge with you. Everyone else uses a username or invite link.
- Nudges have a one-hour cooldown per sender, person and challenge.

## Uploads and input

- Videos: 20MB cap, declared type checked against the file header
  (ftyp box for MP4/MOV, EBML for WebM, start code for MPEG).
- Photos: 2MB cap, JPEG/PNG/WebP magic bytes checked.
- Uploads are served inline with a fixed filename, a safe content type
  and nosniff, so a stored file cannot run as a page or script.
- Range requests are bounded; impossible ranges return 416.
- JSON bodies are capped at 64KB. Field lengths, numbers, dates,
  timezones and invite code formats are validated on the server.
- All SQL is parameterised. All user text is escaped where it renders.
- Error responses are plain messages. No stack traces or internals.

## Honest limits

- Password reset depends on Brevo email delivery. If Brevo is down the
  answer stays generic and no code arrives; Google sign-in still works.
- Push notifications use Web Push with VAPID. The private key is only
  a Cloudflare secret, never in this repo. Subscription endpoints are
  accepted only for known push services (Google, Mozilla, Apple,
  Microsoft), so the Worker cannot be pointed at arbitrary addresses.
  Payloads are encrypted (RFC 8291) and minimal: a first name and a
  screen to open, never chat text, notes or emails. Sends are deduped
  and capped in the database, quiet hours are respected, dead
  endpoints are deleted, turning notifications off deletes the
  subscriptions, and signing out deletes that device. On iPhone,
  notifications only work from the installed home screen app.
- Videos live in Cloudflare KV: 20MB per video, 1GB total on the free
  tier. Two people posting daily will outgrow that during a year. The
  fix is enabling R2, which needs a payment method, and swapping the
  storage adapter in src/storage.js.
- Your name, username, bio and photo are public to anyone who opens
  your invite link. That is how friends find you.
- Changing your username breaks old invite links.
