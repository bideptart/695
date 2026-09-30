"use strict";
/* Website side: which row is "This device", the wording per row, and the
   language list the Profile page may honestly offer. */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const W = require(path.join(process.env.BUILD_DIR, "trusted-devices-logic.js"));
const Lang = require(path.join(process.env.BUILD_DIR, "interface-languages.js"));

const NOW = new Date("2026-09-03T12:00:00.000Z");
const iso = (daysFromNow) => new Date(NOW.getTime() + daysFromNow * 86_400_000).toISOString();

const row = (over = {}) => ({
  id: "dev-a",
  device_id: "dev-a",
  session_uuid: "s-1",
  label: "Chrome on Windows",
  device_type: "W",
  ip_address: null,
  user_agent: null,
  app_version: null,
  first_seen: iso(-10),
  last_seen: iso(-1),
  signed_in: true,
  trusted: false,
  trusted_since: null,
  trusted_until: null,
  is_current: false,
  ...over,
});

test("This device: matched by the browser's device id, by the session uuid, or by the server's flag", () => {
  assert.equal(W.isThisDevice(row(), { localDeviceId: "dev-a" }), true);
  assert.equal(W.isThisDevice(row(), { sessionUuid: "s-1" }), true);
  assert.equal(W.isThisDevice(row({ is_current: true }), {}), true);
  assert.equal(W.isThisDevice(row(), { localDeviceId: "dev-b", sessionUuid: "s-9" }), false);
  /* An empty local id must never match a row with an empty device id. */
  assert.equal(W.isThisDevice(row({ device_id: null, session_uuid: null }), { localDeviceId: "", sessionUuid: "" }), false);
});

test("sortDevices puts this device first, then newest last_seen", () => {
  const rows = [
    row({ id: "old", device_id: "old", session_uuid: "s-old", last_seen: iso(-9) }),
    row({ id: "new", device_id: "new", session_uuid: "s-new", last_seen: iso(-0.5) }),
    row({ id: "me", device_id: "me", session_uuid: "s-me", last_seen: iso(-30) }),
  ];
  assert.deepEqual(W.sortDevices(rows, { localDeviceId: "me" }).map((r) => r.id), ["me", "new", "old"]);
});

/* Rewritten 15 Sep 2026: the old lines ("Trusted for 13 more days: skips the
   code at sign-in") were never true once Require MFA refused the 30-day
   skip, and are untrue in the other direction now that the code is opt-in. */
test("describeTrust says what the next sign-in will do, with no status assumed enforced", () => {
  assert.equal(W.describeTrust(row(), NOW), "Asks for a code at sign-in.");
  assert.equal(
    W.describeTrust(row({ trusted: true, trusted_until: iso(12.2) }), NOW),
    "Passed a code recently (13 days of trust left), but your company asks for a code at every sign-in, so this device is asked too.",
  );
  assert.match(W.describeTrust(row({ trusted: true, trusted_until: iso(0.4) }), NOW), /\(1 day of trust left\)/);
  assert.match(W.describeTrust(row({ trusted: true, trusted_until: iso(-1) }), NOW), /\(trust has run out\)/);
  assert.equal(
    W.describeTrust(row({ trusted: true, trusted_until: null }), NOW),
    "Passed a code recently, but your company asks for a code at every sign-in, so this device is asked too.",
  );
});

test("daysLeft rounds up and never goes negative", () => {
  assert.equal(W.daysLeft(iso(2.1), NOW), 3);
  assert.equal(W.daysLeft(iso(-5), NOW), 0);
  assert.equal(W.daysLeft(null, NOW), null);
  assert.equal(W.daysLeft("junk", NOW), null);
});

test("twoStepLabel is Active only when the server says enforced", () => {
  assert.equal(W.twoStepLabel({ enforced: true }), "Active");
  assert.equal(W.twoStepLabel({ enforced: false }), "Off");
  assert.equal(W.twoStepLabel(null), "Off");
  /* On-but-exempt is still Off for this person: no code is asked of them. */
  assert.equal(W.twoStepLabel({ enforced: false, exempt: true }), "Off");
});

test("normaliseDeviceList unwraps the API envelope and never yields a non-array", () => {
  const body = { data: { data: { message: "Success", result: { two_step: { enforced: true }, current_session_uuid: "s-1", devices: [row()] } } } };
  const list = W.normaliseDeviceList(body);
  assert.equal(list.devices.length, 1);
  assert.equal(list.current_session_uuid, "s-1");
  assert.equal(list.two_step.enforced, true);
  assert.deepEqual(W.normaliseDeviceList({}).devices, []);
  assert.deepEqual(W.normaliseDeviceList(null).devices, []);
  assert.equal(W.normaliseDeviceList({ result: { devices: "nope" } }).devices.length, 0);
});

test("countOtherDevices leaves this device out", () => {
  const rows = [row({ id: "a", device_id: "a" }), row({ id: "b", device_id: "b" }), row({ id: "c", device_id: "c" })];
  assert.equal(W.countOtherDevices(rows, { localDeviceId: "b" }), 2);
  assert.equal(W.countOtherDevices([], { localDeviceId: "b" }), 0);
});

test("the language list offers only what the console can show: English, no translations yet", () => {
  assert.deepEqual(Lang.INTERFACE_LANGUAGES, [{ value: "en", label: "English" }]);
  assert.equal(Lang.HAS_TRANSLATIONS, false);
  assert.equal(Lang.DEFAULT_INTERFACE_LANGUAGE, "en");
  assert.equal(Lang.isSupportedLanguage("en"), true);
  assert.equal(Lang.isSupportedLanguage("fr"), false);
  assert.deepEqual(Lang.languageOption("fr"), { value: "en", label: "English" });
  assert.deepEqual(Lang.languageOption(null), { value: "en", label: "English" });
});

test("pronouns are cleaned to the column's 40 characters and the placeholder shows the suggestions", () => {
  assert.equal(Lang.PRONOUNS_MAX, 40);
  assert.equal(Lang.cleanPronouns("  they /   them "), "they / them");
  assert.equal(Lang.cleanPronouns("x".repeat(50)).length, 40);
  assert.equal(Lang.cleanPronouns(null), "");
  assert.equal(Lang.PRONOUNS_PLACEHOLDER, "e.g. she/her, he/him, they/them");
});

/* 15 Sep 2026: two-step is opt-in per company, and while it is on the server
   refuses the 30-day skip, so no row may claim it skips the code. */
test("describeTrust with two-step off says nobody is asked, trusted or not", () => {
  const off = { enforced: false };
  assert.equal(
    W.describeTrust(row({ trusted: true, trusted_until: iso(12) }), NOW, off),
    "Passed a code recently. You are not asked for one at sign-in, so this makes no difference.",
  );
  assert.equal(W.describeTrust(row(), NOW, off), "Not asked for a code at sign-in.");
  /* Exempt is the same for the person: no code. */
  assert.equal(W.describeTrust(row(), NOW, { enforced: false, exempt: true }), "Not asked for a code at sign-in.");
});

test("describeTrust with two-step on never says a device skips the code", () => {
  const on = { enforced: true };
  assert.equal(W.describeTrust(row(), NOW, on), "Asks for a code at sign-in.");
  assert.equal(
    W.describeTrust(row({ trusted: true, trusted_until: iso(12) }), NOW, on),
    "Passed a code recently (12 days of trust left), but your company asks for a code at every sign-in, so this device is asked too.",
  );
  assert.match(W.describeTrust(row({ trusted: true, trusted_until: iso(1) }), NOW, on), /1 day of trust left/);
  assert.match(W.describeTrust(row({ trusted: true, trusted_until: iso(-1) }), NOW, on), /trust has run out/);
  assert.match(W.describeTrust(row({ trusted: true, trusted_until: null }), NOW, on), /^Passed a code recently, but/);
  /* No status (older server) fails towards asking, like sign-in. */
  assert.equal(W.describeTrust(row(), NOW), "Asks for a code at sign-in.");
  assert.equal(W.describeTrust(row(), NOW, null), "Asks for a code at sign-in.");
  for (const s of [{ enforced: true }, { enforced: false }, { enforced: false, exempt: true }, undefined]) {
    assert.doesNotMatch(W.describeTrust(row({ trusted: true, trusted_until: iso(5) }), NOW, s), /skips the code/);
  }
});

test("describeTrustedDevicesIntro has one sentence per state and never promises a skip", () => {
  assert.match(W.describeTrustedDevicesIntro({ enforced: true }), /asks for the code at every sign-in, so they are still asked/);
  assert.match(W.describeTrustedDevicesIntro(null), /still asked/);
  assert.match(W.describeTrustedDevicesIntro({ enforced: false }), /^Two-step sign-in is off, so no device is asked for a code/);
  assert.match(W.describeTrustedDevicesIntro({ enforced: false }), /Revoke still signs any other device out/);
  assert.match(W.describeTrustedDevicesIntro({ enforced: false, exempt: true }), /exception list/);
  for (const s of [{ enforced: true }, { enforced: false }, { enforced: false, exempt: true }, null]) {
    assert.doesNotMatch(W.describeTrustedDevicesIntro(s), /skip/);
  }
});

test("describeRevoke promises a code only while two-step is on", () => {
  assert.equal(W.describeRevoke(true, { enforced: true }), "You stay signed in here, but the next sign-in from this device asks for a code.");
  assert.equal(W.describeRevoke(false, { enforced: true }), "Signs this device out and asks it for a code next time.");
  assert.equal(W.describeRevoke(true, { enforced: false }), "Removes this device's trust. You stay signed in here.");
  assert.equal(W.describeRevoke(false, { enforced: false }), "Signs this device out.");
  assert.equal(W.describeRevoke(false, { enforced: false, exempt: true }), "Signs this device out.");
  assert.match(W.describeRevoke(false, undefined), /asks it for a code/);
});
