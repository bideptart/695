/* Who may save the agent-workday company sections, and what campaign_timers
   may hold - the gateway's half, without a login.
   Run: npx ts-node -r tsconfig-paths/register --transpile-only tests/companySettingsSectionGuard.test.ts */
import { test } from "node:test";
import assert from "node:assert/strict";
import {
    RequireCompanySectionPermission,
    SECTION_PERMISSION_KEYS,
    campaignTimersProblem,
} from "../src/middlewares/CompanySettingsSectionGuard";
import { resolveWorkdayPermission, WorkdayKey } from "../src/constants/workdayPermissions";

interface Outcome { status: number | null; body: any; next: boolean }

const run = (mw: any, req: any): Outcome => {
    const out: Outcome = { status: null, body: null, next: false };
    const res: any = {
        status(code: number) { out.status = code; return res; },
        json(body: any) { out.body = body; return res; },
    };
    mw(req, res, () => { out.next = true; });
    return out;
};

/* The real WorkdayPermissionGuard reads the role tree and the company lock
   over the database; here it is replaced by the same decision on the role
   string alone (no tree box, no lock), which is exactly what it falls back
   to when the tree cannot be read. */
const roleOnlyGuard = (key: WorkdayKey) => (req: any, res: any, next: any) => {
    const decision = resolveWorkdayPermission({ role: req.auth?.role, key });
    if (decision.ok === false) return res.status(403).json({ success: false, message: decision.message, permission: key });
    return next();
};

const guard = RequireCompanySectionPermission({ workdayGuard: roleOnlyGuard });
const req = (role: string, section: string, settings: any = {}) => ({ auth: { uuid: "u", company_uuid: "c", role }, body: { section, settings } });

const timers = { schema_version: 1, preview_time: 45, wrapup_time: 30, wrapup_mode: "MANDATORY_TIMEOUT", wait_after_call: 7, contact_retry: 15 };

test("the three agent-workday sections map to their Roles keys", () => {
    assert.deepEqual(SECTION_PERMISSION_KEYS, {
        campaign_timers: "campaign.timers.manage",
        break_reasons: "breaks.reasons.manage",
        duty_policy: "duty.lock",
    });
});

test("ADMIN saves campaign_timers, break_reasons and duty_policy", () => {
    assert.equal(run(guard, req("ADMIN", "campaign_timers", timers)).next, true);
    assert.equal(run(guard, req("ADMIN", "break_reasons", { reasons: [] })).next, true);
    assert.equal(run(guard, req("ADMIN", "duty_policy", { lock_own_status: true })).next, true);
    assert.equal(run(guard, req("SUPER-ADMIN", "campaign_timers", timers)).next, true);
});

test("MANAGER and SUB-ADMIN (the supervisor's part) get 403 on all three, with the key named", () => {
    for (const role of ["MANAGER", "SUB-ADMIN"]) {
        for (const [section, key] of Object.entries(SECTION_PERMISSION_KEYS)) {
            const out = run(guard, req(role, section, section === "campaign_timers" ? timers : {}));
            assert.equal(out.next, false, `${role} ${section}`);
            assert.equal(out.status, 403, `${role} ${section}`);
            assert.equal(out.body.permission, key);
            assert.equal(out.body.message, "Your role does not allow this.");
        }
    }
});

test("AGENT and an unknown role get 403 on all three", () => {
    for (const role of ["AGENT", "VIEWER", ""]) {
        for (const section of Object.keys(SECTION_PERMISSION_KEYS)) {
            const out = run(guard, req(role, section, section === "campaign_timers" ? timers : {}));
            assert.equal(out.status, 403, `${role || "(blank)"} ${section}`);
        }
    }
});

test("any other section is left to the phone-system rule (passes through)", () => {
    assert.equal(run(guard, req("MANAGER", "desk_phones", { x: 1 })).next, true);
    assert.equal(run(guard, req("AGENT", "", {})).next, true);
    assert.equal(run(guard, { auth: { role: "AGENT" }, body: undefined }).next, true);
});

test("campaign_timers: 4, 9999 and 'abc' are refused with 422 before the permission is even asked", () => {
    const refused = (settings: any, expect: RegExp) => {
        const out = run(guard, req("ADMIN", "campaign_timers", settings));
        assert.equal(out.status, 422, JSON.stringify(settings));
        assert.match(out.body.message, expect, JSON.stringify(settings));
        assert.equal(out.body.section, "campaign_timers");
    };
    refused({ ...timers, preview_time: 4 }, /Preview time must be at least 10/);
    refused({ ...timers, preview_time: 9999 }, /Preview time can be at most 300/);
    refused({ ...timers, preview_time: "abc" }, /Preview time must be a number/);
    refused({ ...timers, wrapup_time: 4 }, /Wrap-up time must be at least 10/);
    refused({ ...timers, wrapup_time: 9999 }, /Wrap-up time can be at most 1200/);
    refused({ ...timers, wrapup_time: "abc" }, /Wrap-up time must be a number/);
    refused({ ...timers, wait_after_call: -1 }, /Wait after a call must be at least 0/);
    refused({ ...timers, wait_after_call: 9999 }, /Wait after a call can be at most 60/);
    refused({ ...timers, wait_after_call: "abc" }, /Wait after a call must be a number/);
    refused({ ...timers, contact_retry: 4 }, /Check for leads every must be at least 5/);
    refused({ ...timers, contact_retry: 9999 }, /Check for leads every can be at most 120/);
    refused({ ...timers, contact_retry: "abc" }, /Check for leads every must be a number/);
    refused({ ...timers, wrapup_time: 30.5 }, /whole seconds/);
    refused({ ...timers, preview_time: true }, /must be a number/);
    refused({ ...timers, wrapup_mode: "abc" }, /Wrap-up rule must be one of/);
    refused({ ...timers, wrapup_mode: 9 }, /Wrap-up rule must be one of/);
    refused([1, 2], /settings must be an object/);
    /* A MANAGER sending junk hears about the junk (422), not the role: the
       body is checked first, so the message is the same for everyone. */
    assert.equal(run(guard, req("MANAGER", "campaign_timers", { ...timers, preview_time: 4 })).status, 422);
});

test("campaign_timers: the edges, numeric strings and a partial body are accepted", () => {
    assert.equal(campaignTimersProblem({ preview_time: 10, wrapup_time: 1200, wait_after_call: 0, contact_retry: 120 }), "");
    assert.equal(campaignTimersProblem({ preview_time: 300, wrapup_time: 10, wait_after_call: 60, contact_retry: 5 }), "");
    assert.equal(campaignTimersProblem({ preview_time: "45" }), "");
    assert.equal(campaignTimersProblem({ wrapup_mode: "optional" }), "");
    assert.equal(campaignTimersProblem({}), "");
    assert.equal(campaignTimersProblem(undefined), "");
    assert.equal(run(guard, req("ADMIN", "campaign_timers", { preview_time: 300 })).next, true);
});

test("other sections are not range-checked (break_reasons with any body reaches the permission)", () => {
    assert.equal(run(guard, req("ADMIN", "break_reasons", { preview_time: 9999 })).next, true);
});
