import { test } from "node:test";
import assert from "node:assert/strict";
import { HTML, MANIFEST, ICON_SVG } from "../src/ui.js";

test("create account is preselected signed out, sign in second", () => {
  assert.match(HTML, /var authMode = "create"/);
  const createTab = HTML.indexOf('id="tab-create" aria-pressed="true"');
  const signinTab = HTML.indexOf('id="tab-signin" aria-pressed="false"');
  assert.ok(createTab > -1 && signinTab > createTab);
  assert.match(HTML, /id="auth-submit">Create account</);
});

test("landing headline is about friends and streaks, not push-ups only", () => {
  assert.match(HTML, /Keep a streak with your friends/);
  assert.doesNotMatch(HTML, /One push-up today/);
  assert.doesNotMatch(HTML, /365 on the last day/);
  assert.match(HTML, /Pick a challenge\. Post a short clip every day/);
});

test("smiley flame logo is present in page, icon and manifest", () => {
  assert.match(HTML, /function logoSvg/);
  assert.match(HTML, /function mascotSvg/);
  assert.match(ICON_SVG, /#FFC21C/);
  assert.match(ICON_SVG, /ellipse cx="168"/);
  const manifest = JSON.parse(MANIFEST);
  assert.equal(manifest.theme_color, "#FF8A1E");
  assert.ok(manifest.icons.some((i) => i.src === "/icon-192.png"));
  assert.ok(manifest.icons.some((i) => i.src === "/icon-512.png"));
  assert.match(HTML, /rel="icon" href="\/icon\.svg"/);
});

test("copy rules and accessibility basics hold", () => {
  assert.doesNotMatch(HTML, /—/);
  assert.doesNotMatch(HTML.toLowerCase(), /seamless/);
  assert.doesNotMatch(HTML, /Loading challenges/);
  assert.match(HTML, /aria-current/);
  assert.match(HTML, /prefers-reduced-motion/);
  assert.match(HTML, /aria-describedby="password-hint password-err"/);
});
