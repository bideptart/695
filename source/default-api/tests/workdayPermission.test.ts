/* The gateway's workday decision, exercised without a login: custom roles
   arrive here already resolved to their parent's role string, the tree box
   of a custom role can refuse, and the company lock refuses an agent's own
   duty. Run: npx ts-node -r tsconfig-paths/register --transpile-only tests/workdayPermission.test.ts */
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveWorkdayPermission, readDutyLock, readSupervisorDutySwitch } from "../src/constants/workdayPermissions";

test("lock on: an agent may not change their own duty, a manager and the owner still may", () => {
    assert.equal(resolveWorkdayPermission({ role: "AGENT", key: "duty.own", lockOwnStatus: true }).ok, false);
    assert.equal(resolveWorkdayPermission({ role: "AGENT", key: "duty.own", lockOwnStatus: true }).reason, "locked");
    assert.equal(resolveWorkdayPermission({ role: "MANAGER", key: "duty.own", lockOwnStatus: true }).ok, true);
    assert.equal(resolveWorkdayPermission({ role: "ADMIN", key: "duty.own", lockOwnStatus: true }).ok, true);
});

test("lock off: an agent changes their own duty", () => {
    assert.equal(resolveWorkdayPermission({ role: "AGENT", key: "duty.own", lockOwnStatus: false }).ok, true);
});

test("a custom role's tree box refuses what the parent role would allow (narrowing)", () => {
    /* MANAGER plays supervisor: reads everyone's reports by default, never sets timers. */
    assert.equal(resolveWorkdayPermission({ role: "MANAGER", key: "reports.agents.view" }).ok, true);
    assert.equal(resolveWorkdayPermission({ role: "MANAGER", key: "reports.agents.view", tree: false }).ok, false);
    assert.equal(resolveWorkdayPermission({ role: "MANAGER", key: "reports.agents.view", tree: false }).reason, "tree");
    assert.equal(resolveWorkdayPermission({ role: "MANAGER", key: "campaign.timers.manage" }).ok, false);
});

test("a tree box never overrides the lock or the owner", () => {
    assert.equal(resolveWorkdayPermission({ role: "AGENT", key: "duty.own", lockOwnStatus: true, tree: true }).ok, false);
    assert.equal(resolveWorkdayPermission({ role: "ADMIN", key: "duty.others", tree: false }).ok, true);
});

test("a supervisor changes other people's duty only when the company switch is on", () => {
    assert.equal(resolveWorkdayPermission({ role: "SUPERVISOR", key: "duty.others" }).ok, false);
    assert.equal(resolveWorkdayPermission({ role: "SUPERVISOR", key: "duty.others", supervisorMayChangeDuty: true }).ok, true);
});

test("the duty_policy flags read the shapes MySQL hands back", () => {
    assert.equal(readDutyLock({ duty_policy: { lock_own_status: "1" } }), true);
    assert.equal(readDutyLock({ duty_policy: { lock_own_status: 0 } }), false);
    assert.equal(readDutyLock(undefined), false);
    assert.equal(readSupervisorDutySwitch({ duty_policy: { supervisor_may_change_duty: true } }), true);
});
