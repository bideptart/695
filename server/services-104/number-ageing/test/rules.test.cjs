/* The rules of number ageing (../numberAgeing.js), with no database and no
 * network: how long a number ages, whether a released number is the
 * provider's own stock, whether it has aged, and what is written about it.
 *
 *   node --test test/rules.test.cjs
 *   NUMBER_AGEING_HELPER=/path/to/dist/helpers/numberAgeing.js EXPOSURE_HELPER=/path/to/dist/helpers/exposure.js node --test test/rules.test.cjs
 *
 * The second form runs the same tests on the files as they are installed.
 * Every number below is made up.
 */
const test = require("node:test");
const assert = require("node:assert/strict");
const path = require("node:path");

const rules = require(process.env.NUMBER_AGEING_HELPER || path.join(__dirname, "..", "numberAgeing.js"));
const exposure = require(process.env.EXPOSURE_HELPER || path.join(__dirname, "..", "..", "numbers-round-3", "exposure.js"));

const US = "+12125551627";
const UK = "+442079460000";
const DAY = 24 * 60 * 60 * 1000;
const at = (iso) => new Date(iso);

/* =============================================================================
 * How long a number ages
 * ========================================================================== */

const days = (setting, number) => { const rule = rules.ageingDays(setting, number); return [rule.days, rule.raised, rule.unreadable]; };

test("the ageing time is NUMBER_AGEING_DAYS, and 45 days when it is not set", () => {
    for (const unset of [undefined, null, "", "   "]) {
        assert.deepEqual(rules.ageingDays(unset, US), { days: 45, raised: null, unreadable: null });
        assert.deepEqual(rules.ageingDays(unset, UK), { days: 45, raised: null, unreadable: null });
    }
    assert.deepEqual(days("60", US), [60, null, null]);
    assert.deepEqual(days(" 90 ", UK), [90, null, null]);
    assert.deepEqual(days("45", US), [45, null, null]);
    assert.deepEqual(days("365", US), [365, null, null]);
});

test("NEGATIVE CONTROL: a +1 number never ages less than 45 days, whatever the setting says - and the raise is said", () => {
    for (const small of ["10", "0", "30", "44"]) {
        assert.deepEqual(days(small, US), [45, { from: Number(small), to: 45, why: "nanp" }, null], small);
    }
    /* every stored form of a +1 number is one */
    for (const form of ["12125551627", "+1 (212) 555-1627", "1-212-555-1627"]) assert.equal(rules.ageingDays("10", form).days, 45, form);
    assert.match(rules.daysRaisedLine(rules.ageingDays("10", US).raised), /^NUMBER_AGEING_DAYS_RAISED setting=10 used=45 - NUMBER_AGEING_DAYS is not used as it is written: a \+1 number may not be given to another customer before 45 days after its release\.$/);
});

test("NEGATIVE CONTROL: no number ages less than the 30 days in which it can be brought back", () => {
    assert.deepEqual(days("10", UK), [30, { from: 10, to: 30, why: "undo" }, null]);
    assert.deepEqual(days("29", UK), [30, { from: 29, to: 30, why: "undo" }, null]);
    /* 30 and more is the setting's to say, outside +1 */
    assert.deepEqual(days("30", UK), [30, null, null]);
    assert.deepEqual(days("35", UK), [35, null, null]);
    assert.match(rules.daysRaisedLine(rules.ageingDays("10", UK).raised), /setting=10 used=30 .* a number does not age for less than the 30 days in which it can be brought back\.$/);
    assert.equal(rules.UNDO_WINDOW_DAYS, 30);
    assert.ok(rules.NANP_MINIMUM_DAYS >= rules.UNDO_WINDOW_DAYS && rules.DEFAULT_AGEING_DAYS >= rules.NANP_MINIMUM_DAYS, "the default is never under either floor");
});

test("a +1 number ages 365 days at most: a larger setting is brought down to it, and said - any other number's is the setting's to say", () => {
    assert.deepEqual(days("365", US), [365, null, null]);
    for (const large of ["366", "4500", "99999"]) assert.deepEqual(days(large, US), [365, { from: Number(large), to: 365, why: "cap" }, null], large);
    assert.equal(rules.daysRaisedLine(rules.ageingDays("4500", US).raised), "NUMBER_AGEING_DAYS_CAPPED setting=4500 used=365 - NUMBER_AGEING_DAYS is not used as it is written: a +1 number ages 365 days at most.");
    assert.deepEqual(days("4500", UK), [4500, null, null]);
    assert.equal(rules.NANP_MAXIMUM_DAYS, 365);
});

test("NEGATIVE CONTROL: a setting that is there and cannot be read is NOT replaced by the default - no figure is guessed, and nothing may be put back on sale", () => {
    for (const odd of ["90d", "90 days", "60.0", "123456", "abc", "4.5", "-5", "1e3", "0x2d", "45,0", "+60", "forty-five"]) {
        const rule = rules.ageingDays(odd, US);
        assert.equal(rule.days, null, `${odd}: no figure - not 45, not anything`);
        assert.equal(rule.raised, null, odd);
        assert.equal(typeof rule.unreadable, "string", odd);
        assert.equal(rules.ageingDays(odd, UK).days, null, odd);
    }
    assert.equal(rules.daysUnreadableLine(rules.ageingDays("90d", US).unreadable),
        "NUMBER_AGEING_DAYS_UNREADABLE setting=90d - NUMBER_AGEING_DAYS is set in .env and is not a whole number of days (write it as digits only, such as 60)."
        + " No figure was guessed: NOTHING was put back on sale tonight, and nothing will be until it is corrected and default-api restarted.");
    /* the setting is written into a line: it is cut, and cannot begin a second one */
    const long = rules.ageingDays(`x\nFORGED LINE ${"y".repeat(300)}`, US);
    assert.ok(long.unreadable.length <= 20 && !long.unreadable.includes("\n"));
    const line = rules.daysUnreadableLine(long.unreadable);
    assert.equal(line.split("\n").length, 1);
    assert.ok(line.length < 320);
    /* what the installer prints of the setting: what WILL be used - never "as set" for a value that cannot be read */
    assert.equal(rules.ageingSettingInWords(undefined), "45 days for a +1 number, and for any other - the default");
    assert.equal(rules.ageingSettingInWords("60"), "60 days for a +1 number, and for any other");
    assert.equal(rules.ageingSettingInWords("10"), "45 days for a +1 number (the setting, 10, is raised to it); 30 days for any other (the setting, 10, is raised to it)");
    assert.equal(rules.ageingSettingInWords("4500"), "365 days for a +1 number (the setting, 4500, is brought down to it); 4500 days for any other");
    for (const odd of ["90d", "90 days", "60.0", "123456"]) {
        assert.equal(rules.ageingSettingInWords(odd), `UNREADABLE ("${odd}"): it is not a whole number of days. NOTHING will be put back on sale until it is corrected`);
    }
});

test("NUMBER_RELIST_MODE: only the word `relist` lets the job put a number back on sale", () => {
    for (const on of ["relist", "RELIST", " Relist "]) assert.equal(rules.relistMode(on), "relist", on);
    for (const off of [undefined, null, "", "report", "release", "true", "1", "yes", "re-list", "relist!"]) assert.equal(rules.relistMode(off), "report", String(off));
});

/* =============================================================================
 * Is a released call number the provider's own stock?
 * ========================================================================== */

test("a released call number that has a stock row is the provider's own - whatever the row says - and one with none is not", () => {
    for (const row of [
        { status: "sold", company_uuid: "c-1" }, { status: "released", company_uuid: "c-1" }, { status: "released", company_uuid: null },
        { status: "failed", company_uuid: "c-1" }, { status: "sold", company_uuid: "c-2" }, { status: "free", company_uuid: null }, { status: "" }, { status: null },
    ]) {
        assert.equal(rules.agesInStock([row]), true, JSON.stringify(row));
        assert.equal(rules.agesInStock(row), true, "one row, not in a list");
    }
    /* NEGATIVE CONTROL: no stock row - a number ordered straight from the carrier */
    for (const none of [[], null, undefined, [null], [undefined]]) assert.equal(rules.agesInStock(none), false, JSON.stringify(none));
    /* an answer that holds no row - whatever shape a driver hands back for "nothing" - is not a stock row */
    for (const none of [[[], 0], [[]], [0], [""], [{}], {}, "sold", 1]) assert.equal(rules.agesInStock(none), false, JSON.stringify(none));
});

test("ageing replaces the two steps in which the carrier still holds the number, and no other", () => {
    assert.deepEqual(["terminate", "keep", "absent", "already", "", undefined].map(rules.agesAtStep), [true, true, false, false, false, false]);
});

/* =============================================================================
 * Has it aged?
 * ========================================================================== */

const RELEASED = "2026-09-18T11:10:26Z";
const state = (now, extra = {}) => rules.releaseState(Object.assign({ numbers: [], archived: [{ deleted_at: at(RELEASED) }], now: at(now), days: 45 }, extra));

test("a number has aged when 45 days of 24 hours have passed since its release - not a second before", () => {
    assert.equal(state("2026-11-02T02:30:00Z").state, "ageing", "the 02:30 run of 2 November: 44 days and 15 hours");
    assert.equal(state("2026-11-01T11:10:26Z").state, "ageing", "44 days to the second");
    assert.equal(state("2026-11-02T11:10:25Z").state, "ageing", "one second short of 45 days");
    assert.deepEqual(state("2026-11-02T11:10:26Z"), { state: "due", releasedAt: at(RELEASED), agedDays: 45 }, "45 days to the second");
    assert.deepEqual(state("2026-11-03T02:30:00Z"), { state: "due", releasedAt: at(RELEASED), agedDays: 45 }, "the 02:30 run of 3 November");
    const waiting = state("2026-11-02T02:30:00Z");
    assert.deepEqual([waiting.agedDays, waiting.dueAt.toISOString(), waiting.releasedAt.toISOString()], [44, "2026-11-02T11:10:26.000Z", "2026-09-18T11:10:26.000Z"]);
});

test("the age is counted from the LATEST release, in either table", () => {
    const later = at("2026-10-01T00:00:00Z");
    assert.equal(state("2026-11-03T02:30:00Z", { archived: [{ deleted_at: at(RELEASED) }, { deleted_at: later }] }).state, "ageing");
    assert.equal(state("2026-11-03T02:30:00Z", { numbers: [{ deleted_at: later }] }).state, "ageing", "a later release still among the number rows");
    assert.deepEqual(state("2026-11-15T00:00:00Z", { numbers: [{ deleted_at: later }] }), { state: "due", releasedAt: later, agedDays: 45 });
    /* a release that is only among the number rows, past its Undo time, dates the number too */
    assert.equal(rules.releaseState({ numbers: [{ deleted_at: at(RELEASED) }], archived: [], now: at("2026-11-03T02:30:00Z"), days: 45 }).state, "due");
});

test("NEGATIVE CONTROL: a number that is on an account, or still inside its Undo time, is not looked at further", () => {
    assert.deepEqual(state("2027-01-01T00:00:00Z", { numbers: [{ deleted_at: null }] }), { state: "in-use" });
    assert.deepEqual(state("2027-01-01T00:00:00Z", { numbers: [{ deleted_at: at("2026-12-20T00:00:00Z") }, { deleted_at: null }] }), { state: "in-use" }, "whatever order the rows come in");
    assert.deepEqual(state("2027-01-01T00:00:00Z", { numbers: [{ deleted_at: at("2026-12-20T00:00:00Z") }] }), { state: "undo" });
    assert.deepEqual(rules.releaseState({ numbers: [{ deleted_at: at("2026-12-02T00:00:01Z") }], archived: [], now: at("2027-01-01T00:00:00Z"), days: 20 }), { state: "undo" }, "30 days less a second - even if the ageing were shorter");
});

test("NEGATIVE CONTROL: with no dated release the age cannot be established - the number is not due", () => {
    assert.deepEqual(rules.releaseState({ numbers: [], archived: [], now: at("2027-01-01T00:00:00Z"), days: 45 }), { state: "undated" }, "no release recorded at all");
    assert.deepEqual(state("2027-01-01T00:00:00Z", { archived: [{ deleted_at: null }] }), { state: "undated" }, "an archive row with no date");
    assert.deepEqual(state("2027-01-01T00:00:00Z", { archived: [{ deleted_at: at(RELEASED) }, { deleted_at: null }] }), { state: "undated" }, "one dated release does not excuse an undated one: it could be the later");
    assert.deepEqual(state("2027-01-01T00:00:00Z", { archived: [{ deleted_at: "not a date" }] }), { state: "undated" });
    assert.deepEqual(rules.releaseState(), { state: "undated" });
});

test("a date is read as the database writes it (UTC), as a Date, or as ISO text", () => {
    assert.equal(rules.timeOf("2026-09-18 11:10:26"), Date.parse(RELEASED));
    assert.equal(rules.timeOf("2026-09-18T11:10:26"), Date.parse(RELEASED), "no zone written: UTC, as the database's own clock");
    assert.equal(rules.timeOf("2026-09-18T11:10:26.000Z"), Date.parse(RELEASED));
    assert.equal(rules.timeOf(at(RELEASED)), Date.parse(RELEASED));
    for (const none of [null, undefined, "", "soon"]) assert.ok(Number.isNaN(rules.timeOf(none)), String(none));
    assert.equal(state("2026-11-03T02:30:00Z", { archived: [{ deleted_at: "2026-09-18 11:10:26" }] }).state, "due");
});

test("the two moments the statement is given: 30 days back, and the ageing time back", () => {
    const { undo, aged } = rules.cutoffs(at("2026-11-03T02:30:00Z"), 45);
    assert.deepEqual([undo.toISOString(), aged.toISOString()], ["2026-10-04T02:30:00.000Z", "2026-09-19T02:30:00.000Z"]);
    assert.ok(aged.getTime() <= undo.getTime(), "a number that has aged is past its Undo time");
});

test("the carrier's answer: only a number it holds under the id the stock row recorded can be sold", () => {
    assert.equal(rules.stockHolding({ listed: true, id: "d-1", terminated: false }, "d-1"), "held");
    assert.equal(rules.stockHolding({ listed: true, id: "d-1", terminated: true }, "d-1"), "terminated", "terminated: it lapses when its period ends");
    assert.equal(rules.stockHolding({ listed: false }, "d-1"), "absent");
    for (const odd of [null, undefined, {}, { listed: "yes", id: "d-1" }]) assert.equal(rules.stockHolding(odd, "d-1"), "absent", JSON.stringify(odd));
    /* NEGATIVE CONTROL: held, but under another id - the number was let go and taken again, by another order or by the deployment that shares the carrier account */
    assert.equal(rules.stockHolding({ listed: true, id: "d-2", terminated: false }, "d-1"), "other");
    /* NEGATIVE CONTROL: held, and the stock row has no id to hold the answer against: not confirmed, never "held" */
    for (const none of [null, undefined, "", "  "]) assert.equal(rules.stockHolding({ listed: true, id: "d-1", terminated: false }, none), "unconfirmed", JSON.stringify(none));
    /* (a number that did not come from the stock has no recorded id: the carrier holds it, or does not) */
    assert.deepEqual([{ listed: true, id: "d-1", terminated: false }, { listed: true, id: "d-1", terminated: true }, { listed: false }, null].map(rules.carrierHolds), [true, false, false, false]);
});

test("NEGATIVE CONTROL: one answer from the carrier is not final - absent the first night, gone only when absent again on a LATER night, and the first date is kept", () => {
    const first = at("2026-11-03T02:30:00Z");
    const fresh = rules.notHeldStep("ageing since 2026-10-19: released 2026-09-18", "absent", first);
    assert.deepEqual(fresh, { step: "note", note: "absent at the carrier since 2026-11-03: it is no longer on the carrier's account; one night is not taken as final - asked again each night" });
    assert.deepEqual(rules.sighting(fresh.note), { state: "absent", since: "2026-11-03" });
    /* a second run the same night: nothing more - a night is a night, not a run */
    assert.deepEqual(rules.notHeldStep(fresh.note, "absent", at("2026-11-03T23:59:59Z")), { step: "wait" });
    /* the next night, absent again: gone - and the note keeps the first night */
    const second = rules.notHeldStep(fresh.note, "absent", at("2026-11-04T02:30:00Z"));
    assert.deepEqual(second, { step: "gone", since: "2026-11-03", note: "gone at the carrier since 2026-11-03, and still on 2026-11-04: it is no longer on the carrier's account, so it is not put back on sale; asked again each night" });
    assert.deepEqual(rules.sighting(second.note), { state: "gone", since: "2026-11-03" });
    /* a later night still, or a week later: said already - nothing more is written */
    assert.deepEqual(rules.notHeldStep(second.note, "absent", at("2026-11-05T02:30:00Z")), { step: "still" });
    assert.deepEqual(rules.notHeldStep(fresh.note, "terminated", at("2026-11-10T02:30:00Z")).since, "2026-11-03", "nights the carrier could not be asked do not start the count again");
    /* why it is not there is said as it was found: terminated, or held for somebody else */
    assert.match(rules.notHeldStep(null, "terminated", first).note, /^absent at the carrier since 2026-11-03: it is down as terminated there; /);
    assert.match(rules.notHeldStep(undefined, "other", first).note, /^absent at the carrier since 2026-11-03: the carrier holds the number under another id than this row's - it is somebody else's now; /);
    /* every other note says nothing about the carrier */
    for (const other of [rules.ageingNote({ releasedAt: at("2026-09-18T11:10:26Z"), days: 45, when: first }), rules.relistedNote({}), null, "", "given back to the carrier 2026-10-01, after its 30 days released", "no longer on the carrier's account 2026-10-19, after its 30 days released", "absent at the carrier since yesterday"]) {
        assert.equal(rules.sighting(other), null, String(other));
    }
    for (const note of [fresh.note, second.note, rules.absentNote({ how: "other", when: first }), rules.goneNote({ how: "other", since: "2026-11-03", when: at("2026-11-04T02:30:00Z") })]) assert.ok(note.length <= 255, note);
});

test("NEGATIVE CONTROL: a night on which EVERY number asked about came back as not there is not believed", () => {
    assert.equal(rules.carrierSuspect(["absent"]), true, "one number asked, and it is not there: that alone does not tell a gone number from a wrong key");
    assert.equal(rules.carrierSuspect(["absent", "absent", "absent"]), true);
    /* one number that IS there - or that the carrier says something particular about - and its answers are its own */
    for (const believed of [["absent", "held"], ["held"], ["absent", "terminated"], ["absent", "other"], ["absent", "unconfirmed"], ["terminated"], ["other"]]) assert.equal(rules.carrierSuspect(believed), false, believed.join());
    /* nothing asked: nothing to doubt */
    for (const none of [[], null, undefined, [null, undefined]]) assert.equal(rules.carrierSuspect(none), false);
    assert.equal(rules.carrierSuspectLine({ asked: 10 }), "NUMBER_RELIST_CARRIER_SUSPECT asked=10 - every number the carrier was asked about tonight came back as not on its account."
        + " That is what a wrong key or another account answers, so nothing was written about any of them: no row was noted absent or gone, and all are asked about again tomorrow.");
});

/* =============================================================================
 * A row that can be archived
 * ========================================================================== */

test("a number row with no country is archived with one: a +1 number's is what +1 rows carry, any other's is none", () => {
    assert.deepEqual(rules.archiveCountry({ did_number: US, did_country: null }), { country: "US", defaulted: true });
    assert.deepEqual(rules.archiveCountry({ did_number: "12125551627", did_country: "" }), { country: "US", defaulted: true });
    assert.deepEqual(rules.archiveCountry({ did_number: US, did_country: "   " }), { country: "US", defaulted: true });
    assert.deepEqual(rules.archiveCountry({ did_number: UK, did_country: null }), { country: "", defaulted: true });
    /* a row that has its own keeps it, whatever it says */
    for (const own of ["US", "United States", "CA", "GB"]) assert.deepEqual(rules.archiveCountry({ did_number: US, did_country: own }), { country: own, defaulted: false });
    /* (something that is not a row of the table - the column is not there at all - is not supplied for) */
    assert.deepEqual(rules.archiveCountry({ did_number: US }), { country: undefined, defaulted: false });
    assert.equal(rules.countryDefaultedLine({ didNumber: US, country: "US" }), "NUMBER_ARCHIVE_COUNTRY_DEFAULTED number=1627 country=US - the number row had no country, which the archive requires: it was archived with this one. The number row was not changed.");
    assert.match(rules.countryDefaultedLine({ didNumber: UK, country: "" }), /^NUMBER_ARCHIVE_COUNTRY_DEFAULTED number=0000 country=\(none\) - /);
});

test("NEGATIVE CONTROL: a row the archive cannot take says what it lacks - and an empty country is a country, nothing else may be empty", () => {
    const whole = { company_uuid: "c-1", created_by: "u-1", did_number: US, did_country: "US", monthly_cost: 0 };
    assert.deepEqual(rules.archiveMissing(whole), []);
    assert.deepEqual(rules.archiveMissing(Object.assign({}, whole, { did_country: "" })), []);
    assert.deepEqual(rules.archiveMissing(Object.assign({}, whole, { monthly_cost: "0.000" })), []);
    assert.deepEqual(rules.archiveMissing(Object.assign({}, whole, { did_country: null })), ["did_country"]);
    assert.deepEqual(rules.archiveMissing(Object.assign({}, whole, { created_by: null, monthly_cost: null })), ["created_by", "monthly_cost"]);
    assert.deepEqual(rules.archiveMissing(Object.assign({}, whole, { created_by: " " })), ["created_by"]);
    assert.deepEqual(rules.ARCHIVE_REQUIRES, ["company_uuid", "created_by", "did_number", "did_country", "monthly_cost"]);
    const message = rules.notArchivableMessage(["created_by", "monthly_cost"]);
    assert.equal(message, "NUMBER_NOT_ARCHIVABLE reason=the archive of released numbers requires created_by, monthly_cost, which this row does not have"
        + " - nothing was asked of the carrier, its routing was not touched, and the row is kept as it is until a person completes it");
});

/* =============================================================================
 * What is written
 * ========================================================================== */

test("the notes say when the number was released, fit the column, and a row the carrier no longer has is known by its note", () => {
    const when = at("2026-10-19T02:30:00Z");
    assert.equal(rules.ageingNote({ releasedAt: at(RELEASED), days: 45, when }),
        "ageing since 2026-10-19: released 2026-09-18, not given back to the carrier; the nightly job puts it back on sale once it has aged 45 days (not before 2026-11-02)");
    /* (the setting could not be read the night its ageing began: no figure is written that nobody set) */
    assert.equal(rules.ageingNote({ releasedAt: at(RELEASED), days: null, when }),
        "ageing since 2026-10-19: released 2026-09-18, not given back to the carrier; the nightly job puts it back on sale once it has aged (NUMBER_AGEING_DAYS)");
    assert.equal(rules.relistedNote({ releasedAt: at(RELEASED), agedDays: 45, when: at("2026-11-03T02:30:00Z") }), "back on sale 2026-11-03: released 2026-09-18, aged 45 days");
    assert.ok(rules.relistedNote({}).startsWith(rules.RELISTED_NOTE_PREFIX) && rules.RELISTED_NOTE_PREFIX === "back on sale ", "the one-off stock script knows a re-listed row by this");
    for (const note of [rules.ageingNote({ releasedAt: at(RELEASED), days: 99999, when }), rules.relistedNote({ releasedAt: at(RELEASED), agedDays: 99999, when }), rules.goneNote({ how: "other", since: "2026-10-18", when }), rules.absentNote({ how: "other", when }), rules.ageingNote()]) {
        assert.ok(note.length <= 255, note);
    }
});

test("every line names the number by its last four digits, on one line", () => {
    const made = [
        rules.ageingStartedLine({ didNumber: US, releasedAt: at(RELEASED), days: 45 }),
        rules.relistedLine({ didNumber: US, releasedAt: at(RELEASED), agedDays: 45 }),
        rules.relistReportLine({ didNumber: US, releasedAt: at(RELEASED), agedDays: 45 }),
        rules.relistUndatedLine({ didNumber: US }),
        rules.relistGoneLine({ didNumber: US, how: "terminated", since: "2026-11-03" }),
        rules.relistAbsentLine({ didNumber: US, how: "absent", noted: false }),
        rules.relistAbsentLine({ didNumber: US, how: "other", noted: true }),
        rules.relistUnconfirmedLine({ didNumber: US }),
        rules.relistUnaskedLine({ didNumber: US, error: new Error("connect ECONNREFUSED\nsecond line") }),
        rules.relistLeftLine({ didNumber: US }),
        rules.relistFailedLine({ didNumber: US, error: new Error("Lock wait timeout exceeded") }),
    ];
    for (const line of made) {
        assert.match(line, /^NUMBER_[A-Z_]+ number=1627 /, line);
        assert.equal(line.includes("2125551627"), false, line);
        assert.equal(line.split("\n").length, 1, line);
    }
    assert.match(made[1], /^NUMBER_RELISTED number=1627 released=2026-09-18 aged=45 - /);
    assert.match(made[2], /^NUMBER_RELIST_REPORT number=1627 released=2026-09-18 aged=45 - .* NUMBER_RELIST_MODE is not `relist`, so nothing was changed\.$/);
    assert.match(made[0], /^NUMBER_AGEING_STARTED number=1627 released=2026-09-18 ageing_days=45 - .* NOT given back to the carrier\. .* \(not before 2026-11-02\)\.$/);
    assert.match(made[4], /^NUMBER_RELIST_GONE number=1627 since=2026-11-03 - it has aged, and it is down as terminated there - on an earlier night and again tonight: it is not put back on sale\. Its stock row says so\. It is still asked about each night/);
    assert.match(made[5], /^NUMBER_RELIST_ABSENT number=1627 - it has aged, but it is no longer on the carrier's account tonight: it is not put back on sale\. One night is not taken as final.* its stock row was left as it is\.$/);
    assert.match(made[6], /the carrier holds the number under another id than this row's - it is somebody else's now tonight: it is not put back on sale\..* Its stock row says since when\.$/);
    assert.match(made[7], /^NUMBER_RELIST_UNCONFIRMED number=1627 - .* It was NOT put back on sale; a person has to look at it\.$/);
    assert.match(rules.relistedLine({}), /^NUMBER_RELISTED number=none released=unknown aged=0 /);
    assert.match(rules.relistNotRunLine({ error: new Error("ER_NO_SUCH_TABLE") }), /^NUMBER_RELIST_NOT_RUN reason=ER_NO_SUCH_TABLE - /);
});

test("the run's one line: what was done, what waits, and what a person has to look at", () => {
    const count = rules.newCount("report");
    assert.equal(rules.needsAPerson(count), false);
    Object.assign(count, { released: 12, wouldRelist: 10, ageing: 1, goneBefore: 1, carrierOrigin: 3 });
    assert.equal(rules.relistSummaryLine(count, { days: 45, otherDays: 45 }),
        "NUMBER_RELIST_SUMMARY mode=report ageing_days=45 released_rows=12 relisted=0 would_relist=10 still_ageing=1 on_an_account=0 undated=0 unconfirmed=0 absent=0 gone=0 gone_before=1 carrier_not_asked=0 left=0 failed=0"
        + " carrier_origin_past_ageing=3 - NUMBER_RELIST_MODE is not `relist`: nothing was put back on sale and no stock row was changed.");
    const live = Object.assign(rules.newCount("relist"), { released: 2, relisted: 2, carrierOrigin: 0 });
    assert.equal(rules.relistSummaryLine(live, { days: 60, otherDays: 30 }),
        "NUMBER_RELIST_SUMMARY mode=relist ageing_days=60 ageing_days_outside_plus1=30 released_rows=2 relisted=2 would_relist=0 still_ageing=0 on_an_account=0 undated=0 unconfirmed=0 absent=0 gone=0 gone_before=0 carrier_not_asked=0 left=0 failed=0 carrier_origin_past_ageing=0");
    /* a night the carrier was not believed, and a night the setting could not be read: both are said in the line, and both want a person */
    const doubted = Object.assign(rules.newCount("relist"), { released: 3, absent: 3, suspect: true, carrierOrigin: 0 });
    assert.match(rules.relistSummaryLine(doubted, { days: 45, otherDays: 45 }), / absent=3 gone=0 gone_before=0 carrier_suspect=yes carrier_not_asked=0 /);
    const unread = Object.assign(rules.newCount("relist"), { released: 10, unreadable: "90d" });
    assert.equal(rules.relistSummaryLine(unread, { days: null, otherDays: null }),
        "NUMBER_RELIST_SUMMARY mode=relist ageing_days=unreadable released_rows=10 relisted=0 would_relist=0 still_ageing=0 on_an_account=0 undated=0 unconfirmed=0 absent=0 gone=0 gone_before=0 carrier_not_asked=0 left=0 failed=0"
        + " carrier_origin_past_ageing=unknown - NUMBER_AGEING_DAYS could not be read: nothing was put back on sale, and no number's age was worked out.");
    assert.equal(rules.needsAPerson(doubted), true);
    assert.equal(rules.needsAPerson(unread), true);
    /* a count that could not be made is said to be unknown, not zero */
    assert.match(rules.relistSummaryLine(rules.newCount("relist"), { days: 45, otherDays: 45 }), / carrier_origin_past_ageing=unknown$/);
    assert.match(rules.relistSummaryLine(Object.assign(rules.newCount("relist"), { carrierOrigin: 2, carrierOriginUnasked: 1 }), { days: 45 }), / carrier_origin_past_ageing=2 carrier_origin_not_asked=1$/);
    for (const key of ["undated", "unconfirmed", "unasked", "failed", "left"]) assert.equal(rules.needsAPerson(Object.assign(rules.newCount("relist"), { [key]: 1 })), true, key);
    assert.equal(rules.needsAPerson(Object.assign(rules.newCount("relist"), { notRun: true })), true);
    for (const key of ["relisted", "wouldRelist", "ageing", "inUse", "absent", "gone", "goneBefore"]) assert.equal(rules.needsAPerson(Object.assign(rules.newCount("relist"), { [key]: 5 })), false, key);
});

/* =============================================================================
 * The line written for an ignored number callback (the third round's helper,
 * brought up to date by this patch)
 * ========================================================================== */

test("an ignored number callback's order id cannot begin a second log line", () => {
    const forged = "abc\nNUMBER_RELISTED number=1627 released=2026-09-18 aged=45\r\n\u001b[2Jx\u0085y\u2028";
    const line = exposure.callbackIgnoredLine({ orderId: forged, why: "no order of ours has this id" });
    assert.equal(line.split(/[\r\n\u0085]/).length, 1, "one line");
    // eslint-disable-next-line no-control-regex
    assert.equal(/[\u0000-\u001f\u007f-\u009f]/.test(line), false, "no control character at all");
    assert.match(line, /^NUMBER_CALLBACK_IGNORED order=abcNUMBER_RELISTED number=1627 released=2026-09-18 aged=45\[2Jxy\u2028? reason=no order of ours has this id - nothing was changed and nothing was kept\.$/);
    /* an ordinary id is written as it is, and a long one is cut */
    assert.match(exposure.callbackIgnoredLine({ orderId: "9f1c2d3e-0000-4000-8000-00000000c0de", why: "x" }), /^NUMBER_CALLBACK_IGNORED order=9f1c2d3e-0000-4000-8000-00000000c0de reason=x - /);
    assert.match(exposure.callbackIgnoredLine({ orderId: "a".repeat(200), why: "x" }), /^NUMBER_CALLBACK_IGNORED order=a{64} reason=x - /);
    /* the 64 are counted after the control characters are gone, so a run of them cannot push the id out and leave the cut mid-way */
    assert.match(exposure.callbackIgnoredLine({ orderId: "\n".repeat(80) + "id-1", why: "x" }), /^NUMBER_CALLBACK_IGNORED order=id-1 reason=x - /);
    for (const none of [undefined, null, "", "\n\r\t", {}.missing]) assert.match(exposure.callbackIgnoredLine({ orderId: none, why: "x" }), /^NUMBER_CALLBACK_IGNORED order=none reason=x - /);
    /* the same pattern as the identity callback's line */
    assert.equal(exposure.verificationIgnoredLine({ id: forged, why: "x", status: "y" }).split(/[\r\n\u0085]/).length, 1);
});
