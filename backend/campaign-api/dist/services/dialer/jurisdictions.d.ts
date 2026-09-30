import "moment-timezone";
/** 0 = Sunday … 6 = Saturday, matching Date.getDay() and moment().day(). */
export type Weekday = 0 | 1 | 2 | 3 | 4 | 5 | 6;
export interface CallingHours {
    /** Local to the person being called, 24h clock. */
    startHour: number;
    endHour: number;
    /** Days calling is allowed at all, in the callee's local week. */
    days: Weekday[];
    /** False means this is the placeholder, not a checked legal value. */
    confirmed: boolean;
}
export interface AbandonRule {
    capPercent: number;
    /** The window the rate is measured over. US is a 30-day roll; Ofcom is 24h. */
    windowHours: number;
    confirmed: boolean;
}
/**
 * Days on which calling is closed regardless of the hour. Dates are
 * "YYYY-MM-DD" for a fixed date or "MM-DD" for one that recurs every year.
 * Unconfirmed lists are carried for reference and NOT applied, exactly like
 * unconfirmed hours: a holiday we have not sourced must not be enforced as law.
 */
export interface HolidayRule {
    dates: string[];
    confirmed: boolean;
    note?: string;
}
export interface Jurisdiction {
    country: string;
    calling: CallingHours;
    abandon: AbandonRule;
    note: string;
    holidays?: HolidayRule;
}
/**
 * A US state that is stricter than the federal rule. When a number's area code
 * maps to a state with a CONFIRMED entry here, the tighter of the two windows
 * is applied and the state's holidays are added. Nothing is enforced from an
 * unconfirmed entry. The table starts empty on purpose: every row in it must
 * come with a cited source, the same standard as the country table.
 *
 * Shape of a row, for whoever adds the first one:
 *   NY: { state: "NY", calling: { startHour: 9, endHour: 20, days: WEEKDAYS,
 *         confirmed: true }, holidays: { dates: ["01-01", "07-04"], confirmed: true },
 *         note: "<statute and section>" }
 */
export interface StateRule {
    state: string;
    calling: CallingHours;
    holidays?: HolidayRule;
    note: string;
}
export declare const US_STATE_RULES: Record<string, StateRule>;
/** NANP area code -> two-letter US state. Populated alongside US_STATE_RULES. */
export declare const AREA_CODE_STATE: Record<string, string>;
export declare function stateForNumber(phone: unknown): string | null;
/**
 * Applied to any country with no confirmed rule of its own.
 *
 * Deliberately tighter than the US rule so that an unreviewed market is
 * conservative rather than permissive: weekdays only, 09:00-20:00 local, and
 * the stricter of the two abandon regimes we have actually sourced. Change it
 * in this one place; every unconfirmed market follows.
 */
export declare const CONSERVATIVE_DEFAULT: Omit<Jurisdiction, "country">;
/**
 * Confirmed rules, and the markets we intend to sell into.
 *
 * `confirmed: true` means the value came from a cited source, recorded in
 * docs/campaign-feature-reference. Everything else inherits
 * CONSERVATIVE_DEFAULT and is listed only so the market is visible.
 */
export declare const JURISDICTIONS: Record<string, Jurisdiction>;
/**
 * Is this a country we can actually act on?
 *
 * Two letters is not enough. The value has to name a country moment-timezone
 * knows, because without a zone we cannot tell what time it is for the person
 * and the calling window becomes meaningless. Validating on capability rather
 * than on format also keeps junk out of libphonenumber's region hint.
 */
export declare function isSupportedCountry(country: unknown): boolean;
/**
 * The single place a country coming off the wire is cleaned up before it is
 * stored. Anything we do not recognise becomes null, and null is read
 * everywhere as "no country chosen, use the conservative default" — so a bad
 * value can never widen a campaign's calling hours.
 */
export declare function normaliseCountry(country: unknown): string | null;
/**
 * The rules for a country, said in the words a screen can show. The website
 * must never keep its own copy of these numbers: if it did, the hours shown to
 * the person setting up a campaign could drift away from the hours the dialer
 * actually enforces, which is the worst kind of compliance bug -- one where the
 * screen tells you that you are safe.
 */
export interface CallingRulesSummary {
    country: string;
    resolved: boolean;
    hoursConfirmed: boolean;
    startHour: number;
    endHour: number;
    days: Weekday[];
    daysLabel: string;
    hoursLabel: string;
    abandonCapPercent: number;
    abandonWindowHours: number;
    abandonLabel: string;
    abandonConfirmed: boolean;
    timezoneCount: number;
    note: string;
    /** Weekend day names the rule allows, lower case, always in the order saturday, sunday. */
    weekendDays: string[];
    /** The rule's note when its hours are confirmed; "" for a placeholder. */
    complianceNote: string;
}
export declare function describeCallingRules(country: unknown): CallingRulesSummary;
export declare function jurisdictionFor(country: string | null | undefined): Jurisdiction;
/**
 * The country a number belongs to.
 *
 * `hintCountry` is the campaign's own country and matters more than it looks:
 * a London landline stored as "2071234567" is indistinguishable from a Maine
 * number without it, and guessing wrong is how you ring somebody at 11pm.
 */
export declare function regionForNumber(phone: unknown, hintCountry?: string | null): string | null;
/** Every IANA zone a country uses. Curated where the raw data is wrong. */
export declare function zonesForCountry(country: string | null | undefined): string[];
export interface LeadJurisdictionWindow {
    open: boolean;
    /** The country the number resolved to, or the campaign's if it did not. */
    country: string;
    /** Zone used for the decision. Several when the country spans more than one. */
    timezone: string;
    localHour: number;
    nextOpenAt: Date | null;
    reason: string;
    /** False when the number could not be parsed and the campaign's country was assumed. */
    resolved: boolean;
    /** False when the hours applied are the placeholder, not a checked legal value. */
    confirmed: boolean;
}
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
export declare function leadCallingWindow(phone: unknown, campaignCountry: string | null | undefined, nowUtc?: Date): LeadJurisdictionWindow;
