{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.leadCallingWindow = exports.zonesForCountry = exports.regionForNumber = exports.jurisdictionFor = exports.describeCallingRules = exports.normaliseCountry = exports.isSupportedCountry = exports.JURISDICTIONS = exports.CONSERVATIVE_DEFAULT = exports.stateForNumber = exports.AREA_CODE_STATE = exports.US_STATE_RULES = void 0;
/**
 * Where a person is, and what the law lets you do about it.
 *
 * Two different questions live here and they must not be confused:
 *
 *   1. WHAT TIME IS IT for the person being called? Software can answer this
 *      exactly, anywhere on earth, and this module does — from the number
 *      itself, not from the campaign's own clock.
 *
 *   2. WHAT HOURS IS CALLING ALLOWED in their country? Software cannot derive
 *      this. It is a legal value per jurisdiction, and the table below carries
 *      a `confirmed` flag on every one so nobody mistakes a placeholder for a
 *      checked fact.
 *
 * Scope matters too, and it differs by rule:
 *   calling hours   PER LEAD      — depends where the person is
 *   abandon rate    PER CAMPAIGN  — it is an aggregate; there can only be one
 * So this module answers the per-lead question. The campaign's own jurisdiction
 * governs its abandon rule.
 *
 * Nothing here is legal advice. CONSERVATIVE_DEFAULT is a business-risk choice
 * and wants sign-off from counsel, not from engineering.
 */
const moment_1 = __importDefault(__webpack_require__(/*! moment */ "moment"));
__webpack_require__(/*! moment-timezone */ "moment-timezone");
const areaCodeTimezone_1 = __webpack_require__(/*! ./areaCodeTimezone */ "./src/services/dialer/areaCodeTimezone.ts");
const PhoneNumberUtil = (__webpack_require__(/*! google-libphonenumber */ "google-libphonenumber").PhoneNumberUtil);
const phoneUtil = PhoneNumberUtil.getInstance();
const EVERY_DAY = [0, 1, 2, 3, 4, 5, 6];
const WEEKDAYS = [1, 2, 3, 4, 5];
/* Sunday to Thursday. The working week across much of the Gulf and in Israel,
   where the weekend is Friday and Saturday. A Monday-to-Friday default is not
   neutral in those markets — it would permit calling on a rest day and block a
   working one, so it is wrong in both directions rather than merely cautious. */
const SUN_THU = [0, 1, 2, 3, 4];
exports.US_STATE_RULES = {};
/** NANP area code -> two-letter US state. Populated alongside US_STATE_RULES. */
exports.AREA_CODE_STATE = {};
function stateForNumber(phone) {
    const digits = String(phone ?? "").replace(/\D/g, "");
    const national = digits.length === 11 && digits.startsWith("1") ? digits.slice(1) : digits;
    if (national.length !== 10)
        return null;
    return exports.AREA_CODE_STATE[national.slice(0, 3)] || null;
}
exports.stateForNumber = stateForNumber;
const isHoliday = (local, rule) => {
    if (!rule || !rule.confirmed || !Array.isArray(rule.dates))
        return false;
    const full = local.format("YYYY-MM-DD");
    const recurring = local.format("MM-DD");
    return rule.dates.includes(full) || rule.dates.includes(recurring);
};
/** The stricter of two windows: later start, earlier end, only days both allow. */
const tighter = (a, b) => ({
    startHour: Math.max(a.startHour, b.startHour),
    endHour: Math.min(a.endHour, b.endHour),
    days: a.days.filter((d) => b.days.includes(d)),
    confirmed: a.confirmed && b.confirmed,
});
const mergeHolidays = (a, b) => {
    const parts = [a, b].filter((r) => Boolean(r && r.confirmed));
    if (!parts.length)
        return null;
    return { dates: Array.from(new Set(parts.flatMap((r) => r.dates))), confirmed: true };
};
/**
 * Applied to any country with no confirmed rule of its own.
 *
 * Deliberately tighter than the US rule so that an unreviewed market is
 * conservative rather than permissive: weekdays only, 09:00-20:00 local, and
 * the stricter of the two abandon regimes we have actually sourced. Change it
 * in this one place; every unconfirmed market follows.
 */
exports.CONSERVATIVE_DEFAULT = {
    /* 09:00-19:00 on weekdays, in the lead's own local time. Deliberately one
       hour tighter than the widest window we could defend: the evening hours
       after 19:00 are where most national rules bite, and this value is the
       fallback for countries nobody has checked yet, so it is the one place in
       the system that should err small. It matches the only worked example a
       competitor publishes for a calling window (9:00 AM-7:00 PM Mon-Fri).
       A campaign that names its country gets that country's real rule instead. */
    calling: { startHour: 9, endHour: 19, days: WEEKDAYS, confirmed: false },
    abandon: { capPercent: 3, windowHours: 24, confirmed: false },
    note: "Placeholder. No confirmed rule for this country — awaiting legal sign-off.",
};
/**
 * Confirmed rules, and the markets we intend to sell into.
 *
 * `confirmed: true` means the value came from a cited source, recorded in
 * docs/campaign-feature-reference. Everything else inherits
 * CONSERVATIVE_DEFAULT and is listed only so the market is visible.
 */
exports.JURISDICTIONS = {
    US: {
        country: "US",
        calling: {
            startHour: areaCodeTimezone_1.CALLING_WINDOW_START_HOUR,
            endHour: areaCodeTimezone_1.CALLING_WINDOW_END_HOUR,
            days: EVERY_DAY,
            confirmed: true,
        },
        abandon: { capPercent: 3, windowHours: 24 * 30, confirmed: true },
        note: "8am-9pm in the called party's local time (TCPA). Abandon 3% or less over " +
            "30-day periods (FCC/FTC), per Five9 Campaign Administrator's Guide p.78. " +
            "State-level rules are NOT modelled here — several states are stricter.",
    },
    CA: {
        country: "CA",
        calling: { ...exports.CONSERVATIVE_DEFAULT.calling },
        abandon: { ...exports.CONSERVATIVE_DEFAULT.abandon },
        note: "NANP, so the local time is exact via the area-code table. CRTC hours and abandon rule still to be confirmed.",
    },
    GB: {
        country: "GB",
        calling: { ...exports.CONSERVATIVE_DEFAULT.calling },
        /* Ofcom's window is the one real divergence we have sourced: the same 3%
           measured over the last 24 hours midnight-to-midnight, not a 30-day roll. */
        abandon: { capPercent: 3, windowHours: 24, confirmed: true },
        note: "Abandon 3% over the last 24 hours, midnight to midnight (Ofcom), per Five9 " +
            "Campaign Administrator's Guide p.78. Calling hours not yet confirmed.",
    },
    IN: {
        country: "IN",
        /* A daily window, not a working week: promotional calls are allowed
           09:00-21:00 local time on every day including Saturday and Sunday.
           The national Do Not Disturb register (NCPR) blocks a NUMBER on any
           day; that is a list check, not a calling window, so it is not
           modelled here. India has one zone (Asia/Kolkata). */
        calling: { startHour: 7, endHour: 22, days: EVERY_DAY, confirmed: false },
        abandon: { ...exports.CONSERVATIVE_DEFAULT.abandon },
        note: "07:00-22:00 in the called party's local time on any day of the week, including Saturday and Sunday. OWNER TEST-PERIOD DECISION 14 Sep 2026, not a cited rule: TRAI permits promotional calls 09:00-21:00 only, so this is wider than the regulation on both ends and is unconfirmed for that reason. " +
            "(TRAI Telecom Commercial Communications Customer Preference Regulations, 2018: no promotional " +
            "commercial communication between 21:00 and 09:00). Numbers on the national Do Not Disturb register " +
            "(NCPR) must not receive promotional calls on any day; abandon rule not yet confirmed.",
    },
};
/**
 * Markets named for sale. Hours and abandon rules are the placeholder until
 * counsel confirms them; only the WORKING WEEK is set per market, because
 * assuming Monday-to-Friday everywhere is a positive error rather than a
 * cautious one — see SUN_THU.
 */
const DECLARED_MARKETS = {
    IE: WEEKDAYS, DE: WEEKDAYS, FR: WEEKDAYS, NL: WEEKDAYS, ES: WEEKDAYS,
    IT: WEEKDAYS, PL: WEEKDAYS, PT: WEEKDAYS, BE: WEEKDAYS, SE: WEEKDAYS,
    TR: WEEKDAYS, ZA: WEEKDAYS, NG: WEEKDAYS, KE: WEEKDAYS, GH: WEEKDAYS,
    MA: WEEKDAYS, PH: WEEKDAYS,
    /* Friday-Saturday weekend. */
    SA: SUN_THU, QA: SUN_THU, KW: SUN_THU, IL: SUN_THU, EG: SUN_THU,
    /* The UAE moved its weekend to Saturday-Sunday in 2022. */
    AE: WEEKDAYS,
};
for (const [cc, days] of Object.entries(DECLARED_MARKETS)) {
    if (!exports.JURISDICTIONS[cc]) {
        exports.JURISDICTIONS[cc] = {
            country: cc,
            calling: { ...exports.CONSERVATIVE_DEFAULT.calling, days },
            abandon: { ...exports.CONSERVATIVE_DEFAULT.abandon },
            note: days === SUN_THU
                ? "Placeholder hours. Working week set to Sunday-Thursday (Friday-Saturday weekend); hours and abandon rule await legal sign-off."
                : exports.CONSERVATIVE_DEFAULT.note,
        };
    }
}
/**
 * Is this a country we can actually act on?
 *
 * Two letters is not enough. The value has to name a country moment-timezone
 * knows, because without a zone we cannot tell what time it is for the person
 * and the calling window becomes meaningless. Validating on capability rather
 * than on format also keeps junk out of libphonenumber's region hint.
 */
function isSupportedCountry(country) {
    const cc = String(country ?? "").trim().toUpperCase();
    if (!/^[A-Z]{2}$/.test(cc))
        return false;
    return zonesForCountry(cc).length > 0;
}
exports.isSupportedCountry = isSupportedCountry;
/**
 * The single place a country coming off the wire is cleaned up before it is
 * stored. Anything we do not recognise becomes null, and null is read
 * everywhere as "no country chosen, use the conservative default" — so a bad
 * value can never widen a campaign's calling hours.
 */
function normaliseCountry(country) {
    const cc = String(country ?? "").trim().toUpperCase();
    return isSupportedCountry(cc) ? cc : null;
}
exports.normaliseCountry = normaliseCountry;
const DAY_NAMES = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];
function clock(hour) {
    const h = ((hour + 11) % 12) + 1;
    return `${h}${hour < 12 || hour === 24 ? "am" : "pm"}`;
}
function describeDays(days) {
    if (days.length === 7)
        return "Every day";
    const sorted = [...days].sort((a, b) => a - b);
    const isRun = sorted.every((d, i) => i === 0 || d === sorted[i - 1] + 1);
    if (isRun && sorted.length > 1) {
        return `${DAY_NAMES[sorted[0]]} to ${DAY_NAMES[sorted[sorted.length - 1]]}`;
    }
    return sorted.map((d) => DAY_NAMES[d]).join(", ");
}
function describeAbandon(rule) {
    const days = Math.round(rule.windowHours / 24);
    const period = rule.windowHours === 24
        ? "over each day"
        : days >= 2 ? `over the last ${days} days` : `over ${rule.windowHours} hours`;
    return `No more than ${rule.capPercent}% of answered calls may be abandoned, measured ${period}.`;
}
function describeCallingRules(country) {
    const cc = normaliseCountry(country);
    const resolved = Boolean(cc);
    const rules = cc
        ? jurisdictionFor(cc)
        : { country: "", ...exports.CONSERVATIVE_DEFAULT };
    const hours = rules.calling;
    return {
        country: cc || "",
        resolved,
        hoursConfirmed: hours.confirmed,
        startHour: hours.startHour,
        endHour: hours.endHour,
        days: hours.days,
        daysLabel: describeDays(hours.days),
        hoursLabel: `${clock(hours.startHour)} to ${clock(hours.endHour)}`,
        abandonCapPercent: rules.abandon.capPercent,
        abandonWindowHours: rules.abandon.windowHours,
        abandonLabel: describeAbandon(rules.abandon),
        abandonConfirmed: rules.abandon.confirmed,
        timezoneCount: cc ? zonesForCountry(cc).length : 0,
        note: rules.note || "",
        /* The weekend days this rule allows, so a screen can say "calls on
           Saturday" without re-deriving it from the day numbers. */
        weekendDays: [6, 0].filter((d) => hours.days.includes(d)).map((d) => DAY_NAMES[d].toLowerCase()),
        /* Only a checked rule's note is the law; a placeholder's note is our
           caution and must not be shown as compliance text. */
        complianceNote: hours.confirmed ? rules.note || "" : "",
    };
}
exports.describeCallingRules = describeCallingRules;
function jurisdictionFor(country) {
    const cc = String(country || "").toUpperCase();
    if (cc && exports.JURISDICTIONS[cc])
        return exports.JURISDICTIONS[cc];
    return { country: cc || "??", ...exports.CONSERVATIVE_DEFAULT };
}
exports.jurisdictionFor = jurisdictionFor;
/**
 * The country a number belongs to.
 *
 * `hintCountry` is the campaign's own country and matters more than it looks:
 * a London landline stored as "2071234567" is indistinguishable from a Maine
 * number without it, and guessing wrong is how you ring somebody at 11pm.
 */
function regionForNumber(phone, hintCountry) {
    const raw = String(phone ?? "").trim();
    if (!raw)
        return null;
    const hint = String(hintCountry || "").toUpperCase() || undefined;
    try {
        const parsed = phoneUtil.parseAndKeepRawInput(raw, hint);
        if (!phoneUtil.isValidNumber(parsed))
            return null;
        return phoneUtil.getRegionCodeForNumber(parsed) || null;
    }
    catch {
        return null;
    }
}
exports.regionForNumber = regionForNumber;
/** Every IANA zone a country uses. Curated where the raw data is wrong. */
function zonesForCountry(country) {
    const cc = String(country || "").toUpperCase();
    if (!cc)
        return [];
    const override = ZONE_OVERRIDES[cc];
    if (override)
        return override;
    try {
        return (moment_1.default.tz.zonesForCountry(cc) || []);
    }
    catch {
        return [];
    }
}
exports.zonesForCountry = zonesForCountry;
/**
 * moment-timezone's country data carries a few oddities (it lists Asia/Tokyo
 * under Australia). Only override a country once someone has checked it.
 */
const ZONE_OVERRIDES = {
    AU: ["Australia/Perth", "Australia/Darwin", "Australia/Brisbane", "Australia/Adelaide", "Australia/Sydney"],
    /* Kosovo is offered in the country picker but has no zone of its own in the
       timezone database, because XK is a user-assigned code rather than an
       official ISO 3166-1 one. Without this it is a country a person can choose
       and then cannot save. It keeps the same time as Belgrade. */
    XK: ["Europe/Belgrade"],
};
const inWindow = (local, hours, holidays) => {
    if (isHoliday(local, holidays))
        return false;
    if (!hours.days.includes(local.day()))
        return false;
    const h = local.hour() + local.minute() / 60;
    return h >= hours.startHour && h < hours.endHour;
};
/** First instant from `fromUtc` at which this zone is inside the window. */
const nextOpenForZone = (fromUtc, zone, hours, holidays) => {
    const cur = moment_1.default.utc(fromUtc).tz(zone);
    /* Up to 14 days so a holiday next to a weekend still finds an opening. */
    for (let day = 0; day <= 14; day++) {
        const candidate = cur.clone().add(day, "day").hour(hours.startHour).minute(0).second(0).millisecond(0);
        if (!hours.days.includes(candidate.day()))
            continue;
        if (isHoliday(candidate, holidays))
            continue;
        if (candidate.toDate() > fromUtc)
            return candidate.toDate();
        /* Today's opening has already passed — if we are still before close it is
           open now, otherwise roll on to the next allowed day. */
        if (inWindow(cur, hours, holidays))
            return fromUtc;
    }
    return null;
};
/**
 * May this number be rung right now, in the callee's own country and clock?
 *
 * Resolution order, and it fails STRICT at every step — an unknown number gets
 * the conservative rule, never the campaign's convenience:
 *   1. the number's own country, via libphonenumber
 *   2. for NANP, the precise area-code zone; elsewhere the country's zones
 *   3. a country spanning zones must be inside the window in ALL of them
 *   4. unparseable -> the campaign's country under the conservative default
 */
function leadCallingWindow(phone, campaignCountry, nowUtc = new Date()) {
    const region = regionForNumber(phone, campaignCountry);
    const resolved = Boolean(region);
    const country = (region || String(campaignCountry || "").toUpperCase() || "??");
    /* If the number would not parse we do NOT know it is in the campaign's
       country — we are only assuming it. Assuming must not buy the campaign a
       wider window than an unreviewed market would get, so an unresolved number
       always takes the conservative rule even when the campaign sits in a
       jurisdiction whose own hours are confirmed and looser. */
    /* The campaign says which country it calls, and this number is not a valid
       number there. We therefore do not know what country the person is in, and
       a rule we cannot pick is a rule we cannot follow. Falling back to the
       campaign's own zones would be a guess wearing the costume of a safe
       default: a UK number sitting in a US campaign would be called at half ten
       at night UK time, well inside US hours. Hold it and say why instead. */
    if (!resolved && String(campaignCountry || "").trim()) {
        return {
            open: false,
            country: String(campaignCountry).toUpperCase(),
            timezone: "UTC",
            localHour: moment_1.default.utc(nowUtc).hour(),
            nextOpenAt: null,
            reason: `This number is not a valid ${String(campaignCountry).toUpperCase()} number, ` +
                "so we cannot tell which country's calling hours apply to it.",
            resolved: false,
            confirmed: false,
        };
    }
    const rules = resolved
        ? jurisdictionFor(country)
        : { country, ...exports.CONSERVATIVE_DEFAULT };
    let hours = rules.calling;
    let holidays = rules.holidays && rules.holidays.confirmed ? rules.holidays : null;
    /* A US state with a confirmed stricter rule tightens the federal window. */
    const state = country === "US" ? stateForNumber(phone) : null;
    const stateRule = state ? exports.US_STATE_RULES[state] : null;
    if (stateRule && stateRule.calling.confirmed) {
        hours = tighter(hours, stateRule.calling);
        holidays = mergeHolidays(holidays, stateRule.holidays);
    }
    /* NANP keeps the area-code table: it pins the actual zone, which is far
       better than "somewhere in the United States". */
    const nanp = region === "US" || region === "CA" ? (0, areaCodeTimezone_1.zoneForNumber)(phone) : null;
    const zones = nanp ? [nanp.tz] : zonesForCountry(country);
    if (!zones.length) {
        return {
            open: false,
            country,
            timezone: "UTC",
            localHour: moment_1.default.utc(nowUtc).hour(),
            nextOpenAt: null,
            reason: `No timezone is known for ${country}, so this number is not callable.`,
            resolved,
            confirmed: false,
        };
    }
    /* A split area code loses an hour at each end, as before. */
    const margin = nanp?.split ? 1 : 0;
    const applied = {
        ...hours,
        startHour: hours.startHour + margin,
        endHour: hours.endHour - margin,
    };
    const locals = zones.map((z) => ({ zone: z, local: moment_1.default.utc(nowUtc).tz(z) }));
    const shut = locals.filter((entry) => !inWindow(entry.local, applied, holidays));
    const shown = shut[0] || locals[0];
    if (!shut.length) {
        return {
            open: true,
            country,
            timezone: zones.length === 1 ? zones[0] : `${country} (${zones.length} zones)`,
            localHour: locals[0].local.hour(),
            nextOpenAt: null,
            reason: "",
            resolved,
            confirmed: hours.confirmed,
        };
    }
    /* Closed somewhere in the country, so closed everywhere: take the latest of
       the per-zone openings, which is the first instant all of them are inside. */
    const opens = zones
        .map((z) => nextOpenForZone(nowUtc, z, applied, holidays))
        .filter((d) => Boolean(d));
    const nextOpenAt = opens.length ? new Date(Math.max(...opens.map((d) => d.getTime()))) : null;
    const holidayClosed = isHoliday(shown.local, holidays);
    const dayClosed = !applied.days.includes(shown.local.day());
    /* Only a checked country may be described as allowing or forbidding
       anything. Everywhere else this window is OUR caution, not their law, and
       saying otherwise would put words in a regulator's mouth and mislead the
       person reading it into thinking the question is settled. */
    const where = stateRule && stateRule.calling.confirmed ? `${country}-${state}` : country;
    const reason = holidayClosed
        ? `${shown.local.format("D MMMM")} is a public holiday in ${where}, so calling is closed.`
        : hours.confirmed
            ? (dayClosed
                ? `Calling is not allowed on ${shown.local.format("dddd")}s in ${where}.`
                : `It is ${shown.local.format("h:mm a")} for this number (${shown.zone}); `
                    + `${where} allows calls ${applied.startHour}:00-${applied.endHour}:00.`)
            : (dayClosed
                ? `We do not call on ${shown.local.format("dddd")}s by default. `
                    + `${country}'s own rules have not been checked yet.`
                : `It is ${shown.local.format("h:mm a")} for this number (${shown.zone}); `
                    + `our default window is ${applied.startHour}:00-${applied.endHour}:00 `
                    + `until ${country}'s own rules are checked.`);
    return {
        open: false,
        country,
        timezone: shown.zone,
        localHour: shown.local.hour(),
        nextOpenAt,
        reason,
        resolved,
        confirmed: hours.confirmed,
    };
}
exports.leadCallingWindow = leadCallingWindow;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/services/dialer/jurisdictions.ts?
}