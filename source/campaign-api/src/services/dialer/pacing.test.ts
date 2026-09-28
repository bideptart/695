/**
 * Run with:  npx ts-node --transpile-only src/services/dialer/pacing.test.ts
 * Plain node:assert so no test runner is needed in this repo.
 */
import assert from "node:assert/strict";
import {
    classifyHealth,
    classifyOutcome,
    computeCallsPerAgent,
    computeLinesToOpen,
    computeRates,
    DEFAULT_CONNECT_RATE,
    emptyCounters,
    INITIAL_ADJUSTMENT,
    operatingWindow,
    settingsFromDialerSetting,
} from "./pacing";

let passed = 0;
const test = (name: string, fn: () => void) => {
    try {
        fn();
        passed += 1;
        console.log(`ok   ${name}`);
    } catch (error) {
        console.log(`FAIL ${name}`);
        throw error;
    }
};

const settings = settingsFromDialerSetting({});

test("preview never opens lines", () => {
    assert.equal(
        computeLinesToOpen({ mode: "PREVIEW", idleAgents: 5, outstandingUnbridged: 0, linesInUse: 0, leadsAvailable: 100, callsPerAgent: 1, settings }),
        0,
    );
});

test("progressive dials one contact per idle agent, minus calls already on the way", () => {
    assert.equal(
        computeLinesToOpen({ mode: "PROGRESSIVE", idleAgents: 4, outstandingUnbridged: 1, linesInUse: 1, leadsAvailable: 100, callsPerAgent: 1, settings }),
        3,
    );
});

test("progressive with nobody idle dials nothing", () => {
    assert.equal(
        computeLinesToOpen({ mode: "PROGRESSIVE", idleAgents: 0, outstandingUnbridged: 0, linesInUse: 0, leadsAvailable: 100, callsPerAgent: 1, settings }),
        0,
    );
});

test("predictive over-dials by the calls-per-agent ratio", () => {
    assert.equal(
        computeLinesToOpen({ mode: "PREDICTIVE", idleAgents: 2, outstandingUnbridged: 0, linesInUse: 0, leadsAvailable: 100, callsPerAgent: 2.3, settings }),
        5,
    );
});

test("a line ceiling caps the open count", () => {
    const capped = settingsFromDialerSetting({ max_lines: 4 });
    assert.equal(
        computeLinesToOpen({ mode: "PREDICTIVE", idleAgents: 5, outstandingUnbridged: 0, linesInUse: 3, leadsAvailable: 100, callsPerAgent: 3, settings: capped }),
        1,
    );
});

test("never more than the leads that are due, and never more than the per-tick cap", () => {
    assert.equal(
        computeLinesToOpen({ mode: "PROGRESSIVE", idleAgents: 9, outstandingUnbridged: 0, linesInUse: 0, leadsAvailable: 2, callsPerAgent: 1, settings }),
        2,
    );
    assert.equal(
        computeLinesToOpen({ mode: "PROGRESSIVE", idleAgents: 9, outstandingUnbridged: 0, linesInUse: 0, leadsAvailable: 100, callsPerAgent: 1, settings }),
        settings.perTickCap,
    );
});

test("calls per agent starts from the default connect rate until there is a sample", () => {
    const { callsPerAgent, connectRateUsed } = computeCallsPerAgent(emptyCounters(), settings);
    assert.equal(connectRateUsed, DEFAULT_CONNECT_RATE);
    assert.equal(callsPerAgent, Number((INITIAL_ADJUSTMENT / DEFAULT_CONNECT_RATE).toFixed(2)));
});

test("a low measured connect rate raises calls per agent, bounded by the ceiling", () => {
    const counters = { ...emptyCounters(), dialed: 40, answeredLive: 4, bridged: 4 };
    const { callsPerAgent } = computeCallsPerAgent(counters, settings);
    assert.equal(callsPerAgent, settings.maxCallsPerAgent);
});

test("breaching the abandon cap pulls the multiplier down; staying well under lets it recover", () => {
    const hot = { ...emptyCounters(), dialed: 50, answeredLive: 20, bridged: 15, abandoned: 5 };
    const down = computeCallsPerAgent(hot, settings, 0.8);
    assert.equal(down.adjustment, 0.7);
    const calm = { ...emptyCounters(), dialed: 50, answeredLive: 20, bridged: 20, abandoned: 0 };
    const up = computeCallsPerAgent(calm, settings, 0.7);
    assert.equal(Number(up.adjustment.toFixed(2)), 0.75);
});

test("the multiplier never drops below its floor or above one", () => {
    const hot = { ...emptyCounters(), dialed: 50, answeredLive: 20, abandoned: 20 };
    assert.equal(computeCallsPerAgent(hot, settings, 0.3).adjustment, 0.3);
    const calm = { ...emptyCounters(), dialed: 50, answeredLive: 20 };
    assert.equal(computeCallsPerAgent(calm, settings, 1.0).adjustment, 1.0);
});

test("rates are fractions of the right denominators", () => {
    const rates = computeRates({ ...emptyCounters(), dialed: 10, answeredLive: 4, abandoned: 1, complianceAbandoned: 1 });
    assert.equal(rates.connectRate, 0.4);
    assert.equal(rates.abandonRate, 0.25);
    assert.equal(rates.complianceAbandonRate, 0.5);
});

test("settings are read with clamps and defaults", () => {
    const parsed = settingsFromDialerSetting({ max_lines: "12", max_calls_per_agent: 40, target_abandon_rate: 0, compliance_abandon_seconds: -3 });
    assert.equal(parsed.maxLines, 12);
    assert.equal(parsed.maxCallsPerAgent, 15);
    assert.equal(parsed.targetAbandonRate, 0.1);
    assert.equal(parsed.complianceAbandonSeconds, 0);
});

test("health picks the most important blocker first", () => {
    const base = { campaignStatus: "PROCESSING", mode: "PREDICTIVE" as const, windowOpen: true, idleAgents: 1, totalAgents: 2, leadsAvailable: 5, linesInUse: 0, maxLines: 0, outstanding: 0 };
    assert.equal(classifyHealth(base).state, "running");
    assert.equal(classifyHealth({ ...base, campaignStatus: "PAUSE", outstanding: 2 }).state, "stopping");
    assert.equal(classifyHealth({ ...base, campaignStatus: "PAUSE" }).state, "paused");
    assert.equal(classifyHealth({ ...base, windowOpen: false }).state, "outside_hours");
    assert.equal(classifyHealth({ ...base, leadsAvailable: 0 }).state, "waiting_for_contacts");
    assert.equal(classifyHealth({ ...base, idleAgents: 0 }).state, "waiting_for_agents");
    assert.equal(classifyHealth({ ...base, maxLines: 2, linesInUse: 2 }).state, "line_limit");
    assert.equal(classifyHealth({ ...base, mode: "PREVIEW" }).state, "agent_driven");
    assert.equal(classifyHealth({ ...base, campaignStatus: "COMPLETED" }).state, "completed");
});

test("operating window honours dates, holidays, weekday hours and the campaign's own timezone", () => {
    const tz = "America/New_York";
    const campaign = {
        timezone: tz,
        startDate: new Date("2026-01-01T00:00:00Z"),
        endDate: new Date("2026-12-31T00:00:00Z"),
        settings: {
            operational_hours: {
                holidays: ["2026-07-04"],
                value: {
                    monday: { open: true, start: "09:00", end: "17:00" },
                    sunday: { open: false, start: "09:00", end: "17:00" },
                },
            },
        },
    };
    // Monday 2026-06-01 14:00 UTC = 10:00 New York -> open
    assert.equal(operatingWindow(campaign, new Date("2026-06-01T14:00:00Z")).open, true);
    // Monday 2026-06-01 23:00 UTC = 19:00 New York -> closed
    assert.equal(operatingWindow(campaign, new Date("2026-06-01T23:00:00Z")).open, false);
    // Sunday closed
    assert.equal(operatingWindow(campaign, new Date("2026-06-07T14:00:00Z")).open, false);
    // Holiday (Saturday 4 July, config has no saturday but holiday wins first)
    assert.equal(operatingWindow(campaign, new Date("2026-07-04T14:00:00Z")).open, false);
    // Before start date
    assert.equal(operatingWindow(campaign, new Date("2025-12-31T14:00:00Z")).open, false);
    // No hours configured at all -> always open
    assert.equal(operatingWindow({ timezone: tz }, new Date("2026-06-07T03:00:00Z")).open, true);
});

test("call outcomes come from what the switch saw", () => {
    assert.equal(classifyOutcome({ bridgedAt: 1, answeredAt: 1, hangupCause: "NORMAL_CLEARING" }), "ANSWERED");
    assert.equal(classifyOutcome({ answeredAt: 1, hangupCause: "NORMAL_CLEARING" }), "ABANDONED");
    assert.equal(classifyOutcome({ hangupCause: "USER_BUSY" }), "BUSY");
    assert.equal(classifyOutcome({ hangupCause: "NO_ANSWER" }), "NO_ANSWER");
    assert.equal(classifyOutcome({ hangupCause: "NORMAL_CLEARING" }), "NO_ANSWER");
    assert.equal(classifyOutcome({ hangupCause: "UNALLOCATED_NUMBER" }), "FAILED");
    assert.equal(classifyOutcome({ cancelledByEngine: true }), "CANCEL");
});

console.log(`\n${passed} pacing checks passed`);
