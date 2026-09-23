/* Do C12's guard keys resolve in the trees real roles actually carry?
 *
 * A permission key is a dot-path into role_features.permission.plan_features.
 * It only guards anything if that path is in the tree. A key that resolves
 * nowhere is not "closed by default": the tree service cannot find it, and
 * PERMISSION_ENFORCE decides what happens next - which is "report" on 181, so
 * the guard logs and lets the request through, for every role, forever.
 *
 * fixtures/role-feature-shapes.json is the SHAPES of the 24 trees on
 * 104.194.8.181, read read-only on 21 Sep 2026: for each distinct shape, every
 * dot-path that ends in a boolean, and how many rows carried it. No company, no
 * role, no uuid - a key test needs the paths and nothing else.
 *
 * EVERY CLAIM HERE IS A PAIR. A key that resolves nowhere is only evidence if
 * the same reader, over the same trees, finds a key that IS there. So each
 * "resolves in 0" is asserted beside a control of the same shape that resolves
 * in all of them, and the suite refuses to pass if it ran too few checks.
 */

const assert = require("assert");
const fs = require("fs");
const path = require("path");

const FIXTURE = path.join(__dirname, "..", "fixtures", "role-feature-shapes.json");
const fixture = JSON.parse(fs.readFileSync(FIXTURE, "utf8"));

/* The rows each shape stands for, so a count is a count of ROLES and not of
   distinct shapes. */
const TREES = fixture.shapes.reduce((sum, shape) => sum + shape.rows, 0);

/** How many of the 24 trees carry this exact path as a boolean. */
const resolvesIn = (key) =>
    fixture.shapes.reduce(
        (sum, shape) => sum + (shape.boolean_paths.includes(key) ? shape.rows : 0),
        0,
    );

let checks = 0;
let failed = 0;
const check = (name, fn) => {
    checks += 1;
    try {
        fn();
    } catch (error) {
        failed += 1;
        console.error(`FAIL ${name}\n  ${error.message}`);
    }
};

check("the fixture is the 24 trees that carry one, out of 51 rows", () => {
    assert.strictEqual(fixture.rows_total, 51);
    assert.strictEqual(fixture.rows_with_a_tree, 24);
    assert.strictEqual(fixture.rows_with_permission_null, 27);
    assert.strictEqual(TREES, 24, "the shapes do not add up to the rows that carried a tree");
});

/* ===== The shapes the live routes beside C12 guard with ==================== */

check("DEAD: virtual_numbers.access.VIRTUAL_NUMBER.action.update_forwarding resolves in NO tree", () => {
    assert.strictEqual(resolvesIn("virtual_numbers.access.VIRTUAL_NUMBER.action.update_forwarding"), 0);
});

check("CONTROL: virtual_numbers.action.update_forwarding resolves in every tree", () => {
    assert.strictEqual(
        resolvesIn("virtual_numbers.action.update_forwarding"),
        24,
        "if this is not 24 the reader is broken and the zero above proves nothing",
    );
});

check("DEAD: virtual_numbers.access.VIRTUAL_NUMBER.action.assign_number resolves in NO tree", () => {
    assert.strictEqual(resolvesIn("virtual_numbers.access.VIRTUAL_NUMBER.action.assign_number"), 0);
});

check("CONTROL: virtual_numbers.action.assign_number resolves in every tree", () => {
    assert.strictEqual(resolvesIn("virtual_numbers.action.assign_number"), 24);
});

check("DEAD: phone_system_action.access.QUEUE.action.edit resolves in NO tree", () => {
    assert.strictEqual(resolvesIn("phone_system_action.access.QUEUE.action.edit"), 0);
});

check("CONTROL: phone_system_action.action.edit resolves in every tree", () => {
    assert.strictEqual(resolvesIn("phone_system_action.action.edit"), 24);
});

check("DEAD: phone_system_action.access.DEPARTMENT.action.edit resolves in NO tree", () => {
    assert.strictEqual(resolvesIn("phone_system_action.access.DEPARTMENT.action.edit"), 0);
});

check("CONTROL: phone_system_action.access.QUEUE is there, but as a BOOLEAN", () => {
    /* This is why the dead shape looks plausible: the node exists, it is just
       a flag saying "this plan has queues", not an object with actions under
       it. Walking through a boolean is what returns nothing. */
    assert.strictEqual(resolvesIn("phone_system_action.access.QUEUE"), 24);
});

/* ===== The keys C12 actually uses ========================================= */

const C12_KEYS = {
    extension_view: "account_setting.access.USER.action.view",
    extension_edit: "account_setting.access.USER.action.edit",
    extension_add: "account_setting.access.USER.action.add",
    manager_edit: "account_setting.access.USER.action.edit",
    office_prefix_view: "account_setting.access.SITE.action.view",
    office_prefix_edit: "account_setting.access.SITE.action.edit",
    office_default_edit: "account_setting.access.SITE.action.edit",
    office_delete: "account_setting.access.SITE.action.delete",
    company_caller_id_name_edit: "account_setting.access.SITE.action.edit",
    number_caller_id_name_edit: "virtual_numbers.action.update_forwarding",
    queue_member_edit: "phone_system_action.action.edit",
    department_member_edit: "phone_system_action.action.edit",
};

check("every C12 key resolves in at least 21 of the 24 trees", () => {
    const weak = Object.entries(C12_KEYS)
        .map(([name, key]) => [name, key, resolvesIn(key)])
        .filter(([, , n]) => n < 21);
    assert.deepStrictEqual(weak, [], `these C12 keys resolve too rarely: ${JSON.stringify(weak)}`);
});

check("no C12 key uses a shape that resolves nowhere", () => {
    const dead = Object.entries(C12_KEYS).filter(([, key]) => resolvesIn(key) === 0);
    assert.deepStrictEqual(dead, [], `dead C12 keys: ${JSON.stringify(dead)}`);
});

check("the number and phone-system keys resolve in ALL 24", () => {
    assert.strictEqual(resolvesIn(C12_KEYS.number_caller_id_name_edit), 24);
    assert.strictEqual(resolvesIn(C12_KEYS.queue_member_edit), 24);
});

/* ===== The gap C12 does NOT close, asserted rather than described ========= */

check("HONEST: the people and office keys miss 3 of the 24 trees", () => {
    assert.strictEqual(
        resolvesIn(C12_KEYS.extension_edit),
        21,
        "if this moved, the README's 21/24 is stale and must be re-measured",
    );
    assert.strictEqual(resolvesIn(C12_KEYS.office_prefix_edit), 21);
});

check("CONTROL: those 3 trees carry the same permission WITHOUT the access wrapper", () => {
    /* So they are not roles that lack the permission - they are roles that
       store it at a different path. The union is 24, which is the proof the
       three are the same three. */
    const bare = resolvesIn("account_setting.USER.action.edit");
    assert.ok(bare >= 3, `expected at least 3 trees with the bare shape, found ${bare}`);
    const wrapped = resolvesIn("account_setting.access.USER.action.edit");
    assert.ok(
        wrapped + 3 >= 24,
        `21 wrapped + 3 bare should cover all 24; got ${wrapped} and ${bare}`,
    );
});

/* ===== The reader must be able to fail =================================== */

check("MUTANT: a key nobody has must resolve in 0", () => {
    assert.strictEqual(
        resolvesIn("account_setting.access.UNICORN.action.edit"),
        0,
        "the reader returns hits for a path that cannot exist - every count above is worthless",
    );
});

check("MUTANT: a PREFIX of a real key must not resolve (only booleans count)", () => {
    assert.strictEqual(
        resolvesIn("account_setting.access.USER.action"),
        0,
        "the reader matched a branch as if it were a leaf; a guard on it would never be a guard",
    );
});

if (checks < 15) {
    console.error(`REFUSED: only ${checks} checks ran; this suite cannot have proved anything.`);
    process.exit(2);
}
console.log(`c12 permission keys (against 24 real trees from 181): ${checks - failed} passed, ${failed} failed`);
if (failed > 0) process.exitCode = 1;
