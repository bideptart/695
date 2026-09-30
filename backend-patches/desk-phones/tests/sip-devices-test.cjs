// default-api: the desk-phone rules, run against the compiled lib/sipDeviceLogic.js.
//   BUILD_DIR=<dist>/lib node --test backend-patches/desk-phones/tests/
const test = require("node:test");
const assert = require("node:assert/strict");
const m = require(`${process.env.BUILD_DIR}/sipDeviceLogic.js`);

test("MAC addresses: every common spelling lands on 12 bare hex digits", () => {
  assert.equal(m.normaliseMac("80:5E:C0:A1:B2:C3"), "805ec0a1b2c3");
  assert.equal(m.normaliseMac("80-5e-c0-a1-b2-c3"), "805ec0a1b2c3");
  assert.equal(m.normaliseMac("805e.c0a1.b2c3"), "805ec0a1b2c3");
  assert.equal(m.normaliseMac(" 805EC0A1B2C3 "), "805ec0a1b2c3");
  assert.equal(m.normaliseMac("805EC0A1B2C"), null, "11 digits is not a MAC");
  assert.equal(m.normaliseMac("805EC0A1B2CG"), null, "G is not hex");
  assert.equal(m.normaliseMac(""), null);
  assert.equal(m.normaliseMac(null), null);
  assert.equal(m.displayMac("805ec0a1b2c3"), "80:5E:C0:A1:B2:C3");
});

test("vendors: the names people type map to the two supported vendors", () => {
  assert.equal(m.normaliseVendor("Yealink"), "yealink");
  assert.equal(m.normaliseVendor("POLYCOM"), "poly");
  assert.equal(m.normaliseVendor("HP Poly"), "poly");
  assert.equal(m.normaliseVendor("Cisco"), "cisco");
  assert.equal(m.normaliseVendor("Linksys"), "cisco", "the SPA line is Cisco now");
  assert.equal(m.normaliseVendor("Grandstream"), "grandstream");
  assert.equal(m.normaliseVendor("GS"), "grandstream");
  assert.equal(m.normaliseVendor("Poly OBi Edition"), "poly-obi");
  assert.equal(m.normaliseVendor("obihai"), "poly-obi");
  assert.equal(m.normaliseVendor("poly-obi"), "poly-obi");
  assert.equal(m.isKnownModel("poly-obi", "VVX 450"), true);
  assert.equal(m.normaliseVendor("snom"), null, "not integrated");
  assert.equal(m.normaliseVendor(""), null);
});

test("models: spelling is normalised and known models are recognised", () => {
  assert.equal(m.normaliseModel("SIP-T46U"), "T46U");
  assert.equal(m.normaliseModel("Edge E350"), "EDGEE350");
  assert.equal(m.normaliseModel("vvx 450"), "VVX450");
  assert.equal(m.isKnownModel("yealink", "t46u"), true);
  assert.equal(m.isKnownModel("poly", "Edge E350"), true);
  assert.equal(m.isKnownModel("yealink", "T99Z"), false);
  assert.equal(m.normaliseModel("CP-7841-3PCC"), "CP7841", "firmware suffix dropped");
  assert.equal(m.isKnownModel("cisco", "SPA-504G"), true);
  assert.equal(m.isKnownModel("grandstream", "grp 2613"), true);
});

test("grandstream needs a serial number, the others do not", () => {
  const gs = m.validateDeviceRow({ mac_address: "000b82123456", vendor: "grandstream", model: "GRP2613" }, 2);
  assert.equal(gs.ok, false);
  assert.deepEqual(gs.problems.map((p) => p.field), ["serial_number"]);
  const gsOk = m.validateDeviceRow({ mac_address: "000b82123456", vendor: "grandstream", model: "GRP2613", serial_number: "GS2K3A5001" }, 2);
  assert.equal(gsOk.ok, true);
  const cisco = m.validateDeviceRow({ mac_address: "0011223344aa", vendor: "linksys", model: "SPA504G" }, 3);
  assert.equal(cisco.ok, true);
  assert.equal(cisco.value.vendor, "cisco");
});

test("secrets: right length, safe alphabet, never repeat", () => {
  const a = m.generateSipPassword();
  const b = m.generateSipPassword();
  assert.equal(a.length, m.SIP_PASSWORD_LENGTH);
  assert.match(a, /^[A-Za-z2-9]+$/);
  assert.doesNotMatch(a, /[0O1lI]/, "no look-alike characters");
  assert.notEqual(a, b);
  assert.equal(m.generateProvisioningSecret().length, m.PROVISIONING_SECRET_LENGTH);
});

test("one row: a good row comes back clean, a bad row names every problem", () => {
  const good = m.validateDeviceRow({ mac_address: "80:5E:C0:A1:B2:C3", vendor: "Yealink", model: "T46U", owner: " alice@x.com ", label: "" }, 3);
  assert.equal(good.ok, true);
  assert.deepEqual(good.value, {
    mac_address: "805ec0a1b2c3", vendor: "yealink", model: "T46U", model_known: true,
    serial_number: null, owner: "alice@x.com", label: null, site: null, room_extension: null,
  });
  const bad = m.validateDeviceRow({ mac_address: "nope", vendor: "snom", model: "" }, 7);
  assert.equal(bad.ok, false);
  assert.deepEqual(bad.problems.map((p) => [p.row, p.field]), [[7, "mac_address"], [7, "vendor"], [7, "model"]]);
});

test("spreadsheet text: header recognised, aliases honoured, blanks skipped", () => {
  const parsed = m.parseBulkText(
    "﻿MAC Address,Brand,Model,Serial,Email,Name\n" +
    "80:5E:C0:A1:B2:C3,yealink,T46U,,alice@x.com,Alice\n" +
    "\n" +
    "# a comment\n" +
    "0004f2aa11bb;poly;VVX450;SN1;1042;Reception\n",
  );
  assert.equal(parsed.hadHeader, true);
  assert.equal(parsed.rows.length, 2);
  assert.deepEqual(parsed.lines, [2, 5]);
  assert.equal(parsed.rows[0].mac_address, "80:5E:C0:A1:B2:C3");
  assert.equal(parsed.rows[0].vendor, "yealink");
  assert.equal(parsed.rows[0].owner, "alice@x.com");
  assert.equal(parsed.rows[0].label, "Alice");
  assert.equal(parsed.rows[1].serial_number, "SN1");
  assert.equal(parsed.rows[1].owner, "1042");
});

test("spreadsheet text without a header takes columns in the template order", () => {
  const parsed = m.parseBulkText("805ec0a1b2c3,yealink,T46U,,alice@x.com\n");
  assert.equal(parsed.hadHeader, false);
  assert.equal(parsed.rows[0].owner, "alice@x.com");
});

test("the template itself parses to three clean rows: two desks and a room", () => {
  const checks = m.checkBulkRows(m.parseBulkText(m.BULK_TEMPLATE_CSV));
  assert.equal(checks.length, 3);
  assert.ok(checks.every((c) => c.ok));
  assert.deepEqual(checks.map((c) => c.value.room_extension), [null, null, "2001"]);
  assert.deepEqual(checks.map((c) => Boolean(c.value.owner)), [true, true, false]);
});

/* A spreadsheet of reception phones used to arrive with no extension and no
   column to give them one: they landed in the list unable to ring. */
test("bulk: a room phone carries its own extension, under any of its header names", () => {
  for (const header of ["room_extension", "room", "room ext", "Room Extension"]) {
    const checks = m.checkBulkRows(m.parseBulkText(
      `mac,vendor,model,label,${header}\n64167f001122,poly,VVX450,Reception,2001\n`,
    ));
    assert.equal(checks.length, 1, header);
    assert.equal(checks[0].ok, true, header);
    assert.equal(checks[0].value.room_extension, "2001", header);
    assert.equal(checks[0].value.owner, null, header);
  }
});

test("bulk: an owner and a room extension together is refused, not silently resolved", () => {
  const checks = m.checkBulkRows(m.parseBulkText(
    "mac,vendor,model,owner,room_extension\n64167f001122,poly,VVX450,1000,2001\n",
  ));
  assert.equal(checks[0].ok, false);
  assert.equal(checks[0].problems[0].field, "room_extension");
  assert.match(checks[0].problems[0].message, /not both/);
});

test("bulk: a room extension that is not 3 to 6 digits is refused", () => {
  for (const bad of ["lobby", "20", "1234567", "20a1"]) {
    const checks = m.checkBulkRows(m.parseBulkText(
      `mac,vendor,model,room_extension\n64167f001122,poly,VVX450,${bad}\n`,
    ));
    assert.equal(checks[0].ok, false, bad);
    assert.equal(checks[0].problems[0].field, "room_extension", bad);
  }
});

test("bulk: a room extension repeated in one file names the earlier line", () => {
  const checks = m.checkBulkRows(m.parseBulkText(
    "mac,vendor,model,label,room\n64167f001122,poly,VVX450,Reception,2001\n0004f2aa11bb,poly,VVX350,Lobby,2001\n",
  ));
  assert.equal(checks[0].ok, true);
  assert.equal(checks[1].ok, false);
  assert.equal(checks[1].problems[0].field, "room_extension");
  assert.match(checks[1].problems[0].message, /line 2/);
});

test("bulk: a sheet with no room column behaves exactly as before", () => {
  const checks = m.checkBulkRows(m.parseBulkText(
    "mac_address,vendor,model,serial_number,owner,label\n805ec0a1b2c3,yealink,T46U,,1000,Alice desk\n",
  ));
  assert.equal(checks[0].ok, true);
  assert.equal(checks[0].value.room_extension, null);
  assert.equal(checks[0].value.owner, "1000");
});

test("a MAC repeated inside the file is rejected on its second line", () => {
  const checks = m.checkBulkRows(m.parseBulkText(
    "mac_address,vendor,model\n805ec0a1b2c3,yealink,T46U\n80-5E-C0-A1-B2-C3,yealink,T46U\n",
  ));
  assert.equal(checks[0].ok, true);
  assert.equal(checks[1].ok, false);
  assert.match(checks[1].problems[0].message, /line 2/);
});

test("what the phone is told: proxy host and realm follow the login rule", () => {
  assert.equal(m.proxyHostFromWss("wss://sip2.mycountrymobile.com:8080"), "sip2.mycountrymobile.com");
  assert.equal(m.proxyHostFromWss("sip2.mycountrymobile.com:8080"), "sip2.mycountrymobile.com");
  assert.equal(m.realmFromDbName("mcm_1787814329776", "@mycountrymobile.com"), "1787814329776.mycountrymobile.com");
  assert.equal(m.realmFromDbName("", "@mycountrymobile.com"), "");
});

test("owner text: digits are an extension, anything else an email, blank is nobody", () => {
  assert.deepEqual(m.classifyOwner("1042"), { kind: "extension", value: "1042" });
  assert.deepEqual(m.classifyOwner("Alice@X.com"), { kind: "email", value: "alice@x.com" });
  assert.deepEqual(m.classifyOwner("  "), { kind: "none" });
});

test("state: the switch decides, and when it cannot be asked we say so", () => {
  const now = new Date("2026-09-07T12:00:00Z");
  assert.equal(m.deviceState({ user_uuid: null }, now), "unassigned");

  /* The switch answered. This is the only way a phone is ever Registered. */
  assert.equal(m.deviceState({ user_uuid: "u", last_seen_at: "2026-09-07T11:59:00Z" }, now, true), "registered");
  assert.equal(m.deviceState({ user_uuid: "u", last_seen_at: "2026-09-07T11:59:00Z" }, now, false), "offline");
  /* Unplugged one minute ago is Offline, not "probably fine". */
  assert.equal(m.deviceState({ user_uuid: "u", provisioned_at: "2026-09-01T09:00:00Z", last_seen_at: null }, now, false), "offline");
  /* Never once in touch, and the switch agrees: still just waiting. */
  assert.equal(m.deviceState({ user_uuid: "u", last_seen_at: null }, now, false), "ready");

  /* The switch could NOT be asked. It used to answer "registered" for
     anything seen in the last two hours, so a phone that had been unplugged
     went on looking healthy for exactly the two hours somebody needed to
     know. Admitting we cannot tell beats being confidently wrong: the two
     cases need different actions, chase the phone or chase the switch. */
  assert.equal(m.deviceState({ user_uuid: "u", last_seen_at: "2026-09-07T11:30:00Z" }, now), "unknown");
  assert.equal(m.deviceState({ user_uuid: "u", last_seen_at: "2026-09-07T08:00:00Z" }, now), "unknown");
  assert.equal(m.deviceState({ user_uuid: "u", provisioned_at: "2026-09-01T09:00:00Z" }, now), "unknown");
  /* except a phone that has never been in touch at all, which is honestly
     still just waiting to be plugged in. */
  assert.equal(m.deviceState({ user_uuid: "u", last_seen_at: null }, now), "ready");
});

test("how long a phone has been out of touch, in words", () => {
  const now = new Date("2026-09-11T12:00:00Z");
  const away = (t) => m.awayFor(t, now);
  assert.equal(away("2026-09-11T11:59:10Z"), "moments");
  assert.equal(away("2026-09-11T11:52:00Z"), "8 minutes");
  assert.equal(away("2026-09-11T11:59:00Z"), "moments", "under two minutes is not worth a number");
  assert.equal(away("2026-09-11T10:59:00Z"), "1 hour", "singular, not 1 hours");
  assert.equal(away("2026-09-10T18:00:00Z"), "18 hours");
  assert.equal(away("2026-09-08T12:00:00Z"), "3 days");

  /* Nothing to say rather than something wrong. */
  assert.equal(away(null), "");
  assert.equal(away(undefined), "");
  assert.equal(away("not a date"), "");
  assert.equal(away("2026-09-11T12:05:00Z"), "", "a clock ahead of ours is not an outage");
});

test("room extension: 3 to 6 digits, blank is none, anything else is invalid", () => {
  assert.equal(m.normaliseRoomExtension(" 2001 "), "2001");
  assert.equal(m.normaliseRoomExtension("123456"), "123456");
  assert.equal(m.normaliseRoomExtension(""), null);
  assert.equal(m.normaliseRoomExtension("12"), "invalid");
  assert.equal(m.normaliseRoomExtension("12a4"), "invalid");
  assert.equal(m.normaliseRoomExtension("1234567"), "invalid");
});

test("kind and state: a room phone with an extension is ready, without one unassigned", () => {
  assert.equal(m.deviceKind({ user_uuid: "u" }), "user");
  assert.equal(m.deviceKind({ user_uuid: null }), "room");
  assert.equal(m.deviceState({ user_uuid: null, sip_username: "2001" }), "ready");
  assert.equal(m.deviceState({ user_uuid: null, sip_username: null }), "unassigned");
});
