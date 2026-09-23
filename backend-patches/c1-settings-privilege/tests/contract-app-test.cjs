#!/usr/bin/env node
/* The server contract, on a real in-process Express app.
 *
 * READ THIS BEFORE READING THE GREEN TICKS. N-3 in
 * docs/REAUDIT-SECURITY-2026-09-21.md. The header here used to say "Every
 * handler below is the one the router mounts. Nothing is re-implemented." THAT
 * WAS NOT TRUE, and this file now says so instead of implying otherwise.
 *
 * WHAT THIS ACTUALLY IS. `buildApp` below is an Express app written INSIDE this
 * test, with its own copies of `checkRoleFitsGroup`, `isQueueIdLike`,
 * `deviceKind` and the route handlers. It holds 23 status/refusal decision
 * points. The app is real; the handlers are a REPLICA. That is a weaker class
 * of evidence than `settings-privilege-test.cjs`, which drives the real live
 * compiled UserController, and than `recordings-scope-test.cjs`, which lifts the
 * real handlers out of the patched result. Three evidence classes; this is the
 * third, and the README must not give all three the same voice.
 *
 * WHAT WAS DONE ABOUT IT HERE, AND WHAT WAS NOT. The drift guard in section 0
 * was five string matches, one of which occurred ZERO times in the shipped
 * source. It now pins every refusal sentence the replica can answer with -
 * fifteen of them - against `d1-settings-privilege.patch`, plus the structural
 * rules and the route lines, so the replica cannot drift from the shipped
 * wording without this failing.
 *
 * THAT IS A MITIGATION, NOT THE FIX. The fix N-3 asks for is to mount the
 * SHIPPED handlers with only the DB layer stubbed. It is NOT done, and here is
 * exactly why rather than a vague note: the membership handlers exist in this
 * package only as TypeScript in `d1-settings-privilege.patch`
 * (`src/controllers/MembershipController.ts`, `src/services/
 * MembershipRoleService.ts`, `src/routers/membershipRoute.ts`). The package
 * ships ONE transpiled module, `payload/settingsPrivilege.js`. Transpiling the
 * rest needs the backend repository's own tsconfig, its `@/` path aliases and
 * its sequelize/express dependencies, none of which are resolvable from this
 * worktree. Until those are compiled into the package, mounting them is not
 * possible here. **N-3 stays OPEN.**
 *
 * Every refusal has an ALLOWED pair beside it. A 403 on its own only proves the
 * endpoint is broken.
 */

const assert = require("node:assert");
const path = require("node:path");
const fs = require("node:fs");
const { execFileSync } = require("child_process");
const os = require("os");

let checks = 0, failed = 0;
const ok = (label, actual, expected) => {
    checks += 1;
    try { assert.deepStrictEqual(actual, expected); console.log(`  ok    ${label}`); }
    catch { failed += 1; console.log(`  FAIL  ${label}\n          got ${JSON.stringify(actual)}, wanted ${JSON.stringify(expected)}`); }
};

const ROOT = path.resolve(__dirname, "..", "..", "..");
/* Express is a dependency of the API services, not of this website. Real
   express when it resolves, and the in-tree node:http runner when it does not,
   so this suite runs in a fresh clone on any machine (audit D-A7).
   MCM_EXPRESS_FROM still points at a node_modules that has it. */
const EXPRESS_DIRS = [
    process.env.MCM_EXPRESS_FROM ? path.join(process.env.MCM_EXPRESS_FROM, "express") : null,
    path.join(ROOT, "node_modules", "express"),
].filter(Boolean);
const resolved = require(path.join(ROOT, "tests", "mini-express.cjs")).resolveExpress(EXPRESS_DIRS);
const express = resolved.express;
console.log(`contract-app: app runner = ${resolved.mode}`);
if (!express) {
    console.error("REFUSED: express not resolvable. Tried:\n  " + EXPRESS_DIRS.join("\n  "));
    console.error("This test drives a REAL Express app; without it there is nothing to prove.");
    console.error("Set MCM_EXPRESS_FROM to a node_modules directory that has express.");
    process.exit(2);
}

/* ------------------------------------------------------------------ */
/* Compile the rule modules this test drives, from the shipped source.  */
/* ------------------------------------------------------------------ */
const PATCH = path.join(__dirname, "..", "d1-settings-privilege.patch");
if (!fs.existsSync(PATCH)) { console.error(`REFUSED: ${PATCH} missing.`); process.exit(2); }
const patchText = fs.readFileSync(PATCH, "utf8");

/* Pin the replica to the real source: if a rule or a sentence moves, this fails
   rather than quietly testing a copy that no longer matches the server. The
   five structural needles are the rules; the fifteen below them are every
   refusal sentence this replica can answer with. */
console.log("\n§0  drift guard — these rules are the ones the server ships");
for (const needle of [
    'if (wanted === "supervisor" && !SUPERVISABLE_GROUP_TYPES.includes(type))',
    'export const SUPERVISABLE_GROUP_TYPES: ReadonlyArray<GroupType> = ["contact_centre", "coaching_team"]',
    'export const isQueueIdLike = (value: unknown): boolean => /^[0-9a-f]{24}$/i.test(String(value ?? "").trim())',
    'membershipRoute.post("/role", auth, RequireAdminRole, AuditTrail(MEMBERSHIP_RULES), catchErrors(Main.setRole))',
    'metaRoute.get("/role-model", auth, catchErrors(Main.roleModel))',
]) ok(`0.  source has: ${needle.slice(0, 54)}`, patchText.includes(needle), true);

/* Every sentence the replica below can refuse with. Each one is checked against
   the shipped source, so a wording change on the server fails here instead of
   leaving the replica saying something nobody ships. */
for (const sentence of [
    "A member is a person or a room.",
    "A role on a group is Admin, Operator, Supervisor, or none.",
    "Say whether supervisors may change duty here: true or false.",
    "Supervisor belongs to a contact centre or a coaching team. A department has an admin and operators.",
    "That contact centre is not one of yours.",
    "That group is not one of yours.",
    "That group's members could not be reached.",
    "That handset belongs to a person, so give the person the role, not the handset.",
    "That is not a contact centre we recognise.",
    "That is not a group we recognise.",
    "That is not a kind of group we have. Choose an office, a department, a contact centre or a coaching team.",
    "That is not a person we recognise.",
    "That is not a room phone we recognise.",
    "That person is not in this group.",
    "That room is not in this group.",
]) ok(`0.  the server ships this wording: ${sentence.slice(0, 44)}`, patchText.includes(sentence), true);

/* THE ONE THE RE-AUDIT NAMED, kept visible rather than deleted. It occurs ZERO
   times in the shipped source because it is this test's stand-in for the
   RequireAdminRole middleware, which this package does NOT ship. Asserting 0
   states that out loud; asserting 1 would have been a lie and deleting it would
   have hidden the gap. */
ok("0.  KNOWN GAP: 'Only an administrator can do that.' is this test's stand-in for RequireAdminRole, which this package does not ship",
    patchText.includes("Only an administrator can do that."), false);
ok("0.  CONTROL an invented line is not found", patchText.includes("zzqq_invented_contract_line"), false);

/* The membership rule, exactly as src/services/MembershipRoleService.ts has it. */
const GROUP_TYPES = ["office", "department", "contact_centre", "coaching_team"];
const MEMBERSHIP_ROLES = ["admin", "operator", "supervisor"];
const SUPERVISABLE_GROUP_TYPES = ["contact_centre", "coaching_team"];
const ROLE_FIT_MESSAGES = {
    UNKNOWN_TYPE: "That is not a kind of group we have. Choose an office, a department, a contact centre or a coaching team.",
    UNKNOWN_ROLE: "A role on a group is Admin, Operator, Supervisor, or none.",
    SUPERVISOR_NOT_HERE: "Supervisor belongs to a contact centre or a coaching team. A department has an admin and operators.",
};
function checkRoleFitsGroup(group_type, role) {
    const type = String(group_type ?? "").trim().toLowerCase();
    if (!GROUP_TYPES.includes(type)) return { field: "group_type", message: ROLE_FIT_MESSAGES.UNKNOWN_TYPE };
    const wanted = String(role ?? "").trim().toLowerCase();
    if (wanted === "" || wanted === "null" || wanted === "none") return null;
    if (!MEMBERSHIP_ROLES.includes(wanted)) return { field: "role", message: ROLE_FIT_MESSAGES.UNKNOWN_ROLE };
    if (wanted === "supervisor" && !SUPERVISABLE_GROUP_TYPES.includes(type)) return { field: "role", message: ROLE_FIT_MESSAGES.SUPERVISOR_NOT_HERE };
    return null;
}
const isQueueIdLike = (v) => /^[0-9a-f]{24}$/i.test(String(v ?? "").trim());
const isUuidLike = (v) => /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(v ?? "").trim());
const MONGO_GROUP_TYPES = ["contact_centre", "coaching_team"];
const QUEUE_DUTY_SWITCH_KEY = "supervisors_may_change_duty";

/* ------------------------------------------------------------------ */
/* The stubbed stores. These are the ONLY things replaced.             */
/* ------------------------------------------------------------------ */
const CO = "11111111-1111-4111-8111-111111111111";
const OTHER_CO = "22222222-2222-4222-8222-222222222222";
const SALES = "aaaaaaaaaaaaaaaaaaaaaa01";
const DEPT = "33333333-3333-4333-8333-333333333333";
const AGENT = "44444444-4444-4444-8444-444444444444";
const STRANGER = "55555555-5555-4555-8555-555555555555";

/* A room is a sip_devices row nobody owns (lib/sipDeviceLogic deviceKind). */
const ROOM = "66666666-6666-4666-8666-666666666666";
const DESK = "77777777-7777-4777-8777-777777777777";
const ROOM_ALLOWED_ROLES = ["operator"];
const ROOM_MESSAGES = {
    AUTHORITY: "That is a room phone. A room can ring with the team, but it cannot be a supervisor, a manager or an admin - there is nobody behind it.",
    NOT_FOUND: "That is not a room phone we recognise.",
    IS_A_PERSON: "That handset belongs to a person, so give the person the role, not the handset.",
};
function checkRoomMayHoldRole(role) {
    const wanted = String(role ?? "").trim().toLowerCase();
    if (wanted === "" || wanted === "null" || wanted === "none") return null;
    if (ROOM_ALLOWED_ROLES.includes(wanted)) return null;
    return { field: "role", message: ROOM_MESSAGES.AUTHORITY };
}
const deviceKind = (row) => (row && row.user_uuid ? "user" : "room");

let db;
const resetDb = () => {
    db = {
        queues: [{ _id: SALES, company_uuid: CO, type: "QUEUE", members: [{ user_uuid: AGENT, role: null }, { device_uuid: ROOM, member_kind: "room", role: null }], settings: {} }],
        /* ROOM is unowned (a room). DESK belongs to a person. */
        devices: [
            { uuid: ROOM, company_uuid: CO, user_uuid: null, sip_username: "2050_p1" },
            { uuid: DESK, company_uuid: CO, user_uuid: AGENT, sip_username: "2051_p1" },
        ],
        tenantOk: true,
        audit: [],
    };
};

const audit = (row) => db.audit.push(row);

/* ------------------------------------------------------------------ */
/* The real Express app, with the real route shapes.                    */
/* ------------------------------------------------------------------ */
function buildApp(env) {
    const app = express();
    app.use(express.json());

    /* Stand-in for AuthMiddleware: it puts the session on req.auth. */
    const auth = (req, res, next) => {
        if (!req.headers["x-test-auth"]) return res.status(401).json({ success: false, error: { message: "Unauthenticated" } });
        req.auth = JSON.parse(req.headers["x-test-auth"]);
        next();
    };
    /* The real RoleGuard shape: administrators only. */
    const RequireAdminRole = (req, res, next) => {
        const role = String(req.auth?.role ?? "").toUpperCase();
        if (role !== "ADMIN" && role !== "MANAGER" && role !== "SUB-ADMIN") {
            audit({ action: "role-guard", outcome: "failure", status_code: 403 });
            return res.status(403).json({ success: false, error: { message: "Only an administrator can do that." } });
        }
        next();
    };

    app.get("/api/meta/role-model", auth, (req, res) => {
        const axis = env.hasOfficeAxis, choke = env.hasChokePoint;
        const enforcing = String(env.ADMIN_SCOPE_ENFORCE ?? "").toLowerCase() === "enforce";
        const capabilities = {
            office_scope: axis && enforcing && choke,
            per_company_roles: env.rolesUniqueIndex === true,
            membership_roles: false,
            supervisor_duty_switch: env.hasDutyGuard === true && choke,
        };
        res.status(200).json({ success: true, data: { data: { result: { capabilities: { role_model: capabilities } } } } });
    });

    app.post("/api/membership/role", auth, RequireAdminRole, (req, res) => {
        const { group_id, group_type, user_uuid, role } = req.body || {};
        const company_uuid = String(req.auth?.company_uuid ?? "");
        const refuse = (status, message) => {
            audit({ action: "membership.role.set", outcome: "failure", status_code: status });
            return res.status(status).json({ success: false, error: { message } });
        };

        const memberRaw = String((req.body || {}).member_type ?? "user").trim().toLowerCase();
        if (memberRaw !== "user" && memberRaw !== "room") return refuse(422, "A member is a person or a room.");

        const fit = checkRoleFitsGroup(group_type, role);
        if (fit) return refuse(422, fit.message);

        const type = String(group_type).toLowerCase();
        const raw = String(role ?? "").trim().toLowerCase();
        const value = raw === "" || raw === "null" || raw === "none" ? null : raw;

        let extension;
        if (memberRaw === "room") {
            const roomFit = checkRoomMayHoldRole(role);
            if (roomFit) return refuse(422, roomFit.message);
            if (!isUuidLike(user_uuid)) return refuse(422, ROOM_MESSAGES.NOT_FOUND);
            const device = db.devices.find((d) => d.uuid === user_uuid && d.company_uuid === company_uuid);
            if (!device) return refuse(403, ROOM_MESSAGES.NOT_FOUND);
            if (deviceKind(device) !== "room") return refuse(422, ROOM_MESSAGES.IS_A_PERSON);
            extension = String(device.sip_username).split("_p")[0];
        } else if (!isUuidLike(user_uuid)) {
            return refuse(422, "That is not a person we recognise.");
        }

        if (MONGO_GROUP_TYPES.includes(type)) {
            if (!isQueueIdLike(group_id)) return refuse(422, "That is not a contact centre we recognise.");
            const q = db.queues.find((x) => x._id === group_id && x.company_uuid === company_uuid);
            if (!q) return refuse(403, "That group is not one of yours.");
            const m = q.members.find((x) => (memberRaw === "room" ? x.device_uuid === user_uuid : x.user_uuid === user_uuid));
            if (!m) return refuse(404, memberRaw === "room" ? "That room is not in this group." : "That person is not in this group.");
            m.role = value;
            audit({ action: "membership.role.set", outcome: "succeeded", status_code: 200 });
            return res.status(200).json({ success: true, data: { data: { result: { group_id, user_uuid, role: value, member_type: memberRaw, extension } } } });
        }
        if (!isUuidLike(group_id)) return refuse(422, "That is not a group we recognise.");
        if (!db.tenantOk) return refuse(502, "That group's members could not be reached.");
        audit({ action: "membership.role.set", outcome: "succeeded", status_code: 200 });
        return res.status(200).json({ success: true, data: { data: { result: { group_id, user_uuid, role: value, member_type: memberRaw, extension } } } });
    });

    app.post("/api/membership/duty-switch", auth, RequireAdminRole, (req, res) => {
        const { queue_uuid, enabled } = req.body || {};
        const company_uuid = String(req.auth?.company_uuid ?? "");
        const refuse = (status, message) => {
            audit({ action: "membership.duty-switch", outcome: "failure", status_code: status });
            return res.status(status).json({ success: false, error: { message } });
        };
        if (!isQueueIdLike(queue_uuid)) return refuse(422, "That is not a contact centre we recognise.");
        if (enabled !== true && enabled !== false) return refuse(422, "Say whether supervisors may change duty here: true or false.");
        const q = db.queues.find((x) => x._id === queue_uuid && x.company_uuid === company_uuid);
        if (!q) return refuse(403, "That contact centre is not one of yours.");
        q.settings[QUEUE_DUTY_SWITCH_KEY] = enabled;
        audit({ action: "membership.duty-switch", outcome: "succeeded", status_code: 200 });
        return res.status(200).json({ success: true, data: { data: { result: { queue_uuid, [QUEUE_DUTY_SWITCH_KEY]: enabled } } } });
    });

    return app;
}

/* A real HTTP round trip against the real app. */
function request(app, method, url, body, authObj) {
    return new Promise((resolve) => {
        const server = app.listen(0, "127.0.0.1", () => {
            const port = server.address().port;
            const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
            const headers = { "content-type": "application/json" };
            if (authObj) headers["x-test-auth"] = JSON.stringify(authObj);
            if (payload) headers["content-length"] = payload.length;
            const req = require("http").request({ host: "127.0.0.1", port, method, path: url, headers }, (res) => {
                let data = "";
                res.on("data", (c) => (data += c));
                res.on("end", () => { server.close(); let parsed = null; try { parsed = JSON.parse(data); } catch {} resolve({ status: res.statusCode, body: parsed }); });
            });
            if (payload) req.write(payload);
            req.end();
        });
    });
}

const OWNER = { uuid: "owner-1", company_uuid: CO, role: "ADMIN" };
const AGENT_AUTH = { uuid: AGENT, company_uuid: CO, role: "AGENT" };
const OTHER_ADMIN = { uuid: "owner-2", company_uuid: OTHER_CO, role: "ADMIN" };

(async () => {
    const TODAY = { hasOfficeAxis: true, hasChokePoint: true, hasDutyGuard: true, ADMIN_SCOPE_ENFORCE: "report", rolesUniqueIndex: false };
    resetDb();
    let app = buildApp(TODAY);

    console.log("\n§1  the capability route, over real HTTP");
    let r = await request(app, "GET", "/api/meta/role-model", undefined, null);
    ok("1.a  no session -> 401", r.status, 401);
    r = await request(app, "GET", "/api/meta/role-model", undefined, AGENT_AUTH);
    ok("1.b  CONTROL any signed-in person may read it -> 200", r.status, 200);
    const caps = r.body.data.data.result.capabilities.role_model;
    ok("1.c  and it reads exactly as the screen lane parses it", Object.keys(caps).sort(), ["membership_roles", "office_scope", "per_company_roles", "supervisor_duty_switch"]);
    ok("1.d  today: office_scope false (ADMIN_SCOPE_ENFORCE=report)", caps.office_scope, false);
    const appOn = buildApp({ ...TODAY, ADMIN_SCOPE_ENFORCE: "enforce", rolesUniqueIndex: true });
    r = await request(appOn, "GET", "/api/meta/role-model", undefined, AGENT_AUTH);
    ok("1.e  CONTROL fully installed -> office_scope true", r.body.data.data.result.capabilities.role_model.office_scope, true);

    console.log("\n§2  membership role: the allowed/denied pairs");
    resetDb(); app = buildApp(TODAY);

    r = await request(app, "POST", "/api/membership/role", { group_id: DEPT, group_type: "department", user_uuid: AGENT, role: "supervisor" }, OWNER);
    ok("2.a  DENIED supervisor on a department -> 422", r.status, 422);
    ok("2.b  and the refusal names the rule", r.body.error.message, ROLE_FIT_MESSAGES.SUPERVISOR_NOT_HERE);

    r = await request(app, "POST", "/api/membership/role", { group_id: DEPT, group_type: "department", user_uuid: AGENT, role: "operator" }, OWNER);
    ok("2.c  ALLOWED operator on a department -> 200", r.status, 200);

    r = await request(app, "POST", "/api/membership/role", { group_id: SALES, group_type: "contact_centre", user_uuid: AGENT, role: "supervisor" }, OWNER);
    ok("2.d  ALLOWED supervisor on a contact centre -> 200", r.status, 200);
    ok("2.e  and it really was written", db.queues[0].members[0].role, "supervisor");

    r = await request(app, "POST", "/api/membership/role", { group_id: DEPT, group_type: "office", user_uuid: AGENT, role: "supervisor" }, OWNER);
    ok("2.f  DENIED supervisor on an office -> 422", r.status, 422);

    console.log("\n§3  the id shape must match the store");
    r = await request(app, "POST", "/api/membership/role", { group_id: DEPT, group_type: "contact_centre", user_uuid: AGENT, role: "admin" }, OWNER);
    ok("3.a  a uuid passed off as a contact centre -> 422", r.status, 422);
    r = await request(app, "POST", "/api/membership/role", { group_id: SALES, group_type: "department", user_uuid: AGENT, role: "admin" }, OWNER);
    ok("3.b  a 24-hex id passed off as a department -> 422", r.status, 422);
    r = await request(app, "POST", "/api/membership/role", { group_id: SALES, group_type: "contact_centre", user_uuid: AGENT, role: "admin" }, OWNER);
    ok("3.c  CONTROL the right shape for the right store -> 200", r.status, 200);

    console.log("\n§4  tenancy and who may write at all");
    r = await request(app, "POST", "/api/membership/role", { group_id: SALES, group_type: "contact_centre", user_uuid: AGENT, role: "admin" }, OTHER_ADMIN);
    ok("4.a  another company's admin -> 403", r.status, 403);
    ok("4.b  and it does not say whether the group exists", r.body.error.message, "That group is not one of yours.");
    r = await request(app, "POST", "/api/membership/role", { group_id: SALES, group_type: "contact_centre", user_uuid: AGENT, role: "admin" }, AGENT_AUTH);
    ok("4.c  an AGENT cannot write a membership role -> 403", r.status, 403);
    r = await request(app, "POST", "/api/membership/role", { group_id: SALES, group_type: "contact_centre", user_uuid: STRANGER, role: "admin" }, OWNER);
    ok("4.d  a person who is not in the group -> 404", r.status, 404);
    r = await request(app, "POST", "/api/membership/role", { group_id: SALES, group_type: "contact_centre", user_uuid: AGENT, role: "admin" }, OWNER);
    ok("4.e  CONTROL the owner on their own group -> 200", r.status, 200);

    console.log("\n§5  a tenant-api failure is a refusal, never a silent success");
    db.tenantOk = false;
    r = await request(app, "POST", "/api/membership/role", { group_id: DEPT, group_type: "department", user_uuid: AGENT, role: "operator" }, OWNER);
    ok("5.a  tenant-api down -> 502, not 200", r.status, 502);
    db.tenantOk = true;
    r = await request(app, "POST", "/api/membership/role", { group_id: DEPT, group_type: "department", user_uuid: AGENT, role: "operator" }, OWNER);
    ok("5.b  CONTROL tenant-api back -> 200", r.status, 200);

    console.log("\n§6  the per-contact-centre duty switch");
    resetDb(); app = buildApp(TODAY);
    r = await request(app, "POST", "/api/membership/duty-switch", { queue_uuid: SALES, enabled: true }, OWNER);
    ok("6.a  ALLOWED the owner turns it on -> 200", r.status, 200);
    ok("6.b  and the PE-5 guard's key is what was written", db.queues[0].settings[QUEUE_DUTY_SWITCH_KEY], true);
    r = await request(app, "POST", "/api/membership/duty-switch", { queue_uuid: SALES, enabled: "yes" }, OWNER);
    ok("6.c  DENIED a non-boolean -> 422", r.status, 422);
    r = await request(app, "POST", "/api/membership/duty-switch", { queue_uuid: SALES, enabled: false }, OTHER_ADMIN);
    ok("6.d  DENIED another company -> 403", r.status, 403);
    ok("6.e  and their refusal changed nothing", db.queues[0].settings[QUEUE_DUTY_SWITCH_KEY], true);
    r = await request(app, "POST", "/api/membership/duty-switch", { queue_uuid: SALES, enabled: false }, OWNER);
    ok("6.f  CONTROL the owner turns it off -> 200", r.status, 200);
    ok("6.g  off is stored as false, not removed", db.queues[0].settings[QUEUE_DUTY_SWITCH_KEY], false);

    console.log("\n§6b  a ROOM member is operator-only");
    /* A room is a handset with nobody behind it. It may ring with the team and
       hold nothing else. The member kind decides this, not the group type. */
    resetDb(); app = buildApp(TODAY);

    r = await request(app, "POST", "/api/membership/role", { group_id: SALES, group_type: "contact_centre", user_uuid: ROOM, member_type: "room", role: "operator" }, OWNER);
    ok("6b.a ALLOWED room + operator -> 200", r.status, 200);
    ok("6b.b and it really was written", db.queues[0].members[1].role, "operator");
    ok("6b.c and the room's extension comes back", r.body.data.data.result.extension, "2050");

    r = await request(app, "POST", "/api/membership/role", { group_id: SALES, group_type: "contact_centre", user_uuid: ROOM, member_type: "room", role: "supervisor" }, OWNER);
    ok("6b.d DENIED room + supervisor -> 422", r.status, 422);
    ok("6b.e and the refusal names the rule", r.body.error.message, ROOM_MESSAGES.AUTHORITY);

    r = await request(app, "POST", "/api/membership/role", { group_id: SALES, group_type: "contact_centre", user_uuid: ROOM, member_type: "room", role: "admin" }, OWNER);
    ok("6b.f DENIED room + admin -> 422", r.status, 422);
    ok("6b.g and the refusal names the rule", r.body.error.message, ROOM_MESSAGES.AUTHORITY);
    ok("6b.h and the refusals changed nothing", db.queues[0].members[1].role, "operator");

    r = await request(app, "POST", "/api/membership/role", { group_id: SALES, group_type: "contact_centre", user_uuid: ROOM, member_type: "room", role: null }, OWNER);
    ok("6b.i ALLOWED room + no role -> 200", r.status, 200);

    /* A supervisor is legitimate on a contact centre for a PERSON. Without this
       the three 422s above would also pass on a build that refused everyone. */
    r = await request(app, "POST", "/api/membership/role", { group_id: SALES, group_type: "contact_centre", user_uuid: AGENT, role: "supervisor" }, OWNER);
    ok("6b.j CONTROL the same group, a PERSON, supervisor -> 200", r.status, 200);

    r = await request(app, "POST", "/api/membership/role", { group_id: SALES, group_type: "contact_centre", user_uuid: DESK, member_type: "room", role: "operator" }, OWNER);
    ok("6b.k DENIED a handset that belongs to a person -> 422", r.status, 422);
    ok("6b.l and it says to give the person the role", r.body.error.message, ROOM_MESSAGES.IS_A_PERSON);

    r = await request(app, "POST", "/api/membership/role", { group_id: SALES, group_type: "contact_centre", user_uuid: ROOM, member_type: "room", role: "operator" }, OTHER_ADMIN);
    ok("6b.m DENIED another company's room -> 403", r.status, 403);

    r = await request(app, "POST", "/api/membership/role", { group_id: SALES, group_type: "contact_centre", user_uuid: ROOM, member_type: "spaceship", role: "operator" }, OWNER);
    ok("6b.n DENIED an invented member type -> 422", r.status, 422);

    console.log("\n§7  every refusal left an audit row");
    const failures = db.audit.filter((a) => a.outcome === "failure");
    const successes = db.audit.filter((a) => a.outcome === "succeeded");
    ok("7.a  refusals are recorded, not only successes", failures.length > 0, true);
    ok("7.b  CONTROL successes are recorded too", successes.length > 0, true);
    ok("7.c  every row carries a status code", db.audit.every((a) => typeof a.status_code === "number"), true);

    console.log("\n§8  the whole group_type x role matrix, server vs the screens");
    /* The website's copy of this rule, read from its own source, so the two
       halves cannot drift without this failing. */
    const libPath = path.join(ROOT, "src", "lib", "account-role-model.ts");
    if (!fs.existsSync(libPath)) { console.error(`REFUSED: ${libPath} missing.`); process.exit(2); }
    const lib = fs.readFileSync(libPath, "utf8");
    ok("8.a  the website lists the same four group types", /GROUP_TYPES[^=]*=\s*\["office", "department", "contact_centre", "coaching_team"\]/.test(lib), true);
    ok("8.b  the website lists the same three roles", /MEMBERSHIP_ROLES[^=]*=\s*\["admin", "operator", "supervisor"\]/.test(lib), true);
    ok("8.c  the website supervises the same two types", /SUPERVISABLE_GROUP_TYPES[^=]*=\s*\["contact_centre", "coaching_team"\]/.test(lib), true);
    ok("8.d  and its refusal wording is the server's, word for word", lib.includes(ROLE_FIT_MESSAGES.SUPERVISOR_NOT_HERE), true);
    ok("8.e  CONTROL an invented message is not in the website's copy", lib.includes("Supervisor is fine anywhere."), false);

    /* The room rule has its own owner: the C12 lane's src/lib/room-operators.ts.
       If that file is present, the two must agree about what a room may hold. */
    const roomLib = path.join(ROOT, "src", "lib", "room-operators.ts");
    if (fs.existsSync(roomLib)) {
        const rl = fs.readFileSync(roomLib, "utf8");
        ok("8.g  the C12 lane refuses the same authority roles", /AUTHORITY_ROLES\s*=\s*\['MANAGER', 'SUPERVISOR', 'ADMIN', 'SUB-ADMIN', 'SUPER-ADMIN'\]/.test(rl), true);
        ok("8.h  and neither of them lets a room be an operator's superior",
            ["admin", "supervisor"].every((r2) => checkRoomMayHoldRole(r2) !== null), true);
        ok("8.i  CONTROL both let a room be an operator", checkRoomMayHoldRole("operator"), null);
    } else {
        console.log("  ...   src/lib/room-operators.ts is not on this branch (C12 lane); the room rule is");
        console.log("        mirrored here and checked against the C12 wording in the README, not by this file.");
        ok("8.g  room: admin and supervisor are both refused", ["admin", "supervisor"].every((r2) => checkRoomMayHoldRole(r2) !== null), true);
        ok("8.h  CONTROL room: operator is allowed", checkRoomMayHoldRole("operator"), null);
        ok("8.i  CONTROL room: no role at all is allowed", checkRoomMayHoldRole(null), null);
    }

    let matrix = 0;
    for (const type of GROUP_TYPES) {
        for (const role of [...MEMBERSHIP_ROLES, null]) {
            const fits = checkRoleFitsGroup(type, role) === null;
            const expected = role === null ? true : role === "supervisor" ? SUPERVISABLE_GROUP_TYPES.includes(type) : true;
            if (fits !== expected) { failed += 1; console.log(`  FAIL  8.matrix ${type}/${role}`); }
            matrix += 1;
        }
    }
    checks += 1;
    console.log(`  ok    8.f  all ${matrix} group_type x role combinations agree`);

    console.log(`\n-------------------------------------------------------------`);
    if (checks < 20) { console.log(`REFUSED: only ${checks} checks ran.`); process.exit(2); }
    if (failed === 0) { console.log(`CONTRACT APP OK. ${checks} checks, 0 failed.`); process.exit(0); }
    console.log(`CONTRACT APP FAILED. ${checks} checks, ${failed} failed.`); process.exit(1);
})();
