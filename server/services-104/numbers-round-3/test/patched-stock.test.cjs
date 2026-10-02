/* The platform's own stock of numbers (did_inventory), as the purchase paths
 * take from it and put back to it - on the patched default-api files, loaded
 * from a dist/ tree:
 *
 *   NUMBERS_ROUND3_DIST=/path/to/dist node --test test/patched-stock.test.cjs
 *
 * Real, from the tree under test: helpers/didInventory (the claim and the
 * put-back), helpers/numbersRound3Store (what is put back), and
 * controllers/DID/DidwwControllerOwn.createOrderInternal (an order of several
 * numbers). The stock table is a stand-in that answers the statements those
 * files make - and refuses any other statement on it, so a new way of writing
 * the stock fails here until it is known. Every number below is made up.
 *
 * THE RULE this file is about (the product owner, 2 October 2026): a number
 * that has been released, or has expired, never goes back on sale - and so,
 * all the more, a number a company HAS never does.
 */
const test = require("node:test");
const assert = require("node:assert/strict");

const W = require("../../plan-wiring/test/worldp.cjs");
const { world, reset, at, stub, numberRow, allLines, COMPANY, OTHER_COMPANY, ADMIN } = W;

/* --- the stock table --------------------------------------------------------------- */
/* `world.inventory`: digits -> { status, company_uuid }. */
const statements = [];
{
    const db = require(at("config/database.js")).sequelize;
    const before = db.query;
    db.query = async (sql, options = {}) => {
        const flat = String(sql).replace(/\s+/g, " ").trim();
        if (!/did_inventory/.test(flat)) return before(sql, options);
        const asked = options.replacements || {};
        const row = world.inventory[asked.number];
        statements.push(flat);
        if (world.stockFails) throw world.stockFails;
        /* the claim: free or held -> sold to the company */
        if (flat === "UPDATE did_inventory SET status = 'sold', company_uuid = :company, sold_at = NOW(), held_until = NULL, held_by = NULL WHERE did_number = :number AND status IN ('free', 'held')") {
            const hit = Boolean(row && ["free", "held"].includes(row.status));
            if (hit) world.inventory[asked.number] = Object.assign({}, row, { status: "sold", company_uuid: asked.company });
            return [undefined, hit ? 1 : 0];
        }
        if (/^SELECT uuid, did_number, .* FROM did_inventory WHERE did_number = :number LIMIT 1$/.test(flat)) {
            return row ? [Object.assign({ uuid: `stock-${asked.number}`, did_number: asked.number, country_iso: "US", region_name: "New York", area_name: "New York" }, row)] : [];
        }
        /* the put-back: sold TO THAT COMPANY -> free. A null company matches only a row sold to nobody. */
        if (flat === "UPDATE did_inventory SET status = 'free', company_uuid = NULL, sold_at = NULL, held_until = NULL, held_by = NULL WHERE did_number = :number AND status = 'sold' AND company_uuid <=> :company") {
            const hit = Boolean(row && row.status === "sold" && (row.company_uuid === undefined ? null : row.company_uuid) === asked.company);
            if (hit) world.inventory[asked.number] = Object.assign({}, row, { status: "free", company_uuid: null });
            return [undefined, hit ? 1 : 0];
        }
        /* (the put-back as it was before this round: by the number alone. It is
           answered so that this file can be run against an earlier cut and
           fail for what that cut does, not for how it asks.) */
        if (flat === "UPDATE did_inventory SET status = 'free', company_uuid = NULL, sold_at = NULL, held_until = NULL, held_by = NULL WHERE did_number = :number AND status = 'sold'") {
            const hit = Boolean(row && row.status === "sold");
            if (hit) world.inventory[asked.number] = Object.assign({}, row, { status: "free", company_uuid: null });
            return [undefined, hit ? 1 : 0];
        }
        throw new Error(`the stand-in stock does not know this statement: ${flat}`);
    };
}
/* The carrier, which has none of these numbers to sell. */
stub("helpers/didHelper.js", { WW_HEADER: {}, WW_HEADER2: {}, findDID: async () => null, callDidwwGetRequest: async () => ({ data: [] }), addTrunkWholesale: async () => ({}), bindPurchasedDidToTrunk: async () => ({}) });
stub("helpers/DidwwHelper.js", { callDidwwRequestWholeSaleApi: async () => ({ status: 500 }) });

delete require.cache[require.resolve(at("controllers/DID/DidwwControllerOwn.js"))];
const Orders = require(at("controllers/DID/DidwwControllerOwn.js")).default;
const orders = new Orders();
const stock = require(at("helpers/didInventory.js"));

const MINE = "12125550140";          /* a stock number this company bought long ago, and has */
const ON_SALE = "12125550141";       /* a stock number nobody has */
const CARRIER = "9f1c2d3e-0000-4000-8000-00000000c0de";   /* a number at the carrier: not in the stock at all */
const start = () => {
    reset();
    statements.length = 0;
    world.stockFails = null;
    world.inventory = {
        [MINE]: { status: "sold", company_uuid: COMPANY },
        [ON_SALE]: { status: "free", company_uuid: null },
    };
    world.numbers = [numberRow({ uuid: "did-mine", did_number: `+${MINE}`, user_uuid: ADMIN })];
};
const order = async (ids, company = COMPANY) => {
    let answer;
    /* (the carrier here has nothing to sell, so an order that reaches it fails - after the stock has been dealt with) */
    const lines = await allLines(async () => { try { answer = await orders.createOrderInternal(ids, { company_uuid: company, uuid: ADMIN }, {}); } catch (error) { answer = { failed: error.message }; } });
    return { answer, lines };
};
const notPutBack = (lines) => lines.filter((line) => line.startsWith("NUMBER_SHELF_NOT_PUT_BACK"));

/* =============================================================================
 * An order of several numbers, some from the stock and some from the carrier
 * ========================================================================== */

test("an order that names a stock number the company ALREADY HAS, beside a carrier number, does not put the customer's number back on sale", async () => {
    start();
    const { lines } = await order([MINE, CARRIER]);
    assert.deepEqual(world.inventory[MINE], { status: "sold", company_uuid: COMPANY }, "NEGATIVE CONTROL: the row of the number the company has still says sold, to that company");
    assert.equal(notPutBack(lines).length, 1);
    assert.match(notPutBack(lines)[0], /^NUMBER_SHELF_NOT_PUT_BACK number=\+12125550140 reason=this order did not take it from the shelf: its row said sold before the order began - its stock row is left as it is, and is NOT put back on sale\.$/);
    assert.equal(statements.some((statement) => statement.startsWith("UPDATE did_inventory SET status = 'free'")), false, "no statement that puts a row on sale was made at all");
});

test("an order that TOOK a stock number and then has to go to the carrier puts that number back on sale - as before", async () => {
    start();
    const { lines } = await order([ON_SALE, CARRIER]);
    assert.deepEqual(world.inventory[ON_SALE], { status: "free", company_uuid: null }, "what this order took is on sale again");
    assert.deepEqual(notPutBack(lines), []);
    assert.deepEqual(world.inventory[MINE], { status: "sold", company_uuid: COMPANY });
});

test("both at once: what the order took goes back, what the company already had stays", async () => {
    start();
    await order([ON_SALE, MINE, CARRIER]);
    assert.deepEqual([world.inventory[ON_SALE].status, world.inventory[MINE]], ["free", { status: "sold", company_uuid: COMPANY }]);
});

test("an order of stock numbers only is answered from the stock and puts nothing back", async () => {
    start();
    const { answer } = await order([ON_SALE]);
    assert.equal(answer.status, 200);
    assert.deepEqual(answer.data.map((one) => [one.didNumber, one.from_inventory]), [[ON_SALE, true]]);
    assert.equal(Object.prototype.hasOwnProperty.call(answer.data[0], "taken_now"), false, "what the callers are handed is the shape it was");
    assert.deepEqual(world.inventory[ON_SALE], { status: "sold", company_uuid: COMPANY });
});

/* =============================================================================
 * The claim and the put-back themselves (helpers/didInventory)
 * ========================================================================== */

test("the claim says whether THIS call took the number: a row that only reads `sold` is not one it took", async () => {
    start();
    const took = await stock.claimFromInventory(ON_SALE, COMPANY);
    assert.equal(took.taken_now, true);
    const had = await stock.claimFromInventory(MINE, COMPANY);
    assert.equal(had.did_number, MINE, "a number the company already has is still answered as its own (a payment retried must not fail)");
    assert.notEqual(had.taken_now, true, "NEGATIVE CONTROL: but it is not marked as taken by this call");
    /* and a number sold to somebody else is nobody's to take */
    world.inventory[MINE] = { status: "sold", company_uuid: OTHER_COMPANY };
    await assert.rejects(() => stock.claimFromInventory(MINE, COMPANY), /That number has just been taken/);
});

test("a number this order took is NOT put back if a number row holds it - on an account, or released and waiting out its 30 days", async () => {
    for (const [what, row] of [
        ["on another company's account", numberRow({ uuid: "did-x", did_number: `+${ON_SALE}`, company_uuid: OTHER_COMPANY })],
        ["on this company's account, stored without the +", numberRow({ uuid: "did-x", did_number: ON_SALE })],
        ["released five days ago", numberRow({ uuid: "did-x", did_number: `+${ON_SALE}`, deleted_at: new Date(Date.now() - 5 * 24 * 60 * 60 * 1000) })],
    ]) {
        start();
        world.numbers.push(row);
        await stock.claimFromInventory(ON_SALE, COMPANY);
        const lines = await allLines(() => stock.returnToInventory(ON_SALE, { company: COMPANY, takenNow: true }));
        assert.deepEqual(world.inventory[ON_SALE], { status: "sold", company_uuid: COMPANY }, `NEGATIVE CONTROL (${what}): not on sale`);
        assert.match(notPutBack(lines)[0], /reason=the number is on an account, or has been released and is waiting out its 30 days/, what);
    }
});

test("the put-back can only undo that company's own claim: a row sold to another company is never touched", async () => {
    start();
    world.inventory[ON_SALE] = { status: "sold", company_uuid: OTHER_COMPANY };
    await stock.returnToInventory(ON_SALE, { company: COMPANY, takenNow: true });
    assert.deepEqual(world.inventory[ON_SALE], { status: "sold", company_uuid: OTHER_COMPANY });
});

test("called the old way - with the number alone - it puts nothing back", async () => {
    start();
    for (const taken of [undefined, null, {}, { company: COMPANY }, { company: COMPANY, takenNow: "true" }, { company: COMPANY, takenNow: 1 }]) {
        const lines = await allLines(() => stock.returnToInventory(MINE, taken));
        assert.deepEqual(world.inventory[MINE], { status: "sold", company_uuid: COMPANY }, JSON.stringify(taken));
        assert.equal(notPutBack(lines).length, 1);
    }
});

test("if it cannot be found out whether a number row holds it, or the stock cannot be written, nothing is put on sale and the order goes on", async () => {
    start();
    await stock.claimFromInventory(ON_SALE, COMPANY);
    const DIDNumber = require(at("models/DIDNumber.js")).default;
    const { count } = DIDNumber;
    DIDNumber.count = async () => { throw new Error("connection lost"); };
    let lines;
    try { lines = await allLines(() => stock.returnToInventory(ON_SALE, { company: COMPANY, takenNow: true })); } finally { DIDNumber.count = count; }
    assert.deepEqual(world.inventory[ON_SALE], { status: "sold", company_uuid: COMPANY });
    assert.equal(lines.some((line) => /could not return number to stock: connection lost/.test(line)), true, "said, as a failed put-back always was - and not thrown at the order");
});
