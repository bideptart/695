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
            /* (a test may have something happen between one order's claim and what that order does next) */
            if (hit && world.afterClaim) { const next = world.afterClaim; world.afterClaim = null; await next(asked); }
            return [undefined, hit ? 1 : 0];
        }
        /* a number row is being written: its stock row is taken for the row's company, and read back */
        if (flat === "UPDATE did_inventory SET status = 'sold', company_uuid = :company, sold_at = COALESCE(sold_at, NOW()), held_until = NULL, held_by = NULL WHERE did_number = :number AND status IN ('free', 'held')") {
            const hit = Boolean(row && ["free", "held"].includes(row.status));
            if (hit) {
                world.inventory[asked.number] = Object.assign({}, row, { status: "sold", company_uuid: asked.company });
                if (options.transaction && options.transaction.undo) options.transaction.undo.push(() => { world.inventory[asked.number] = row; });
            }
            world.atWrite.push({ number: asked.number, company: asked.company, took: hit, inTransaction: Boolean(options.transaction) });
            return [undefined, hit ? 1 : 0];
        }
        if (flat === "SELECT status, company_uuid FROM did_inventory WHERE did_number = :number FOR UPDATE") {
            return row ? [Object.assign({}, row)] : [];
        }
        if (/^SELECT uuid, did_number, .* FROM did_inventory WHERE did_number = :number LIMIT 1$/.test(flat)) {
            return row ? [Object.assign({ uuid: `stock-${asked.number}`, did_number: asked.number, country_iso: "US", region_name: "New York", area_name: "New York" }, row)] : [];
        }
        /* the put-back: sold TO THAT COMPANY -> free, and only while no number row holds the number -
           in either stored form, a released row included. A null company matches only a row sold to nobody. */
        if (flat === "UPDATE did_inventory SET status = 'free', company_uuid = NULL, sold_at = NULL, held_until = NULL, held_by = NULL WHERE did_number = :number AND status = 'sold' AND company_uuid <=> :company AND NOT EXISTS (SELECT 1 FROM did_numbers WHERE did_number IN (:number, :plus))") {
            assert.equal(asked.plus, `+${asked.number}`);
            const heldNow = world.numbers.some((one) => one.did_number === asked.number || one.did_number === asked.plus);
            const hit = Boolean(row && row.status === "sold" && (row.company_uuid === undefined ? null : row.company_uuid) === asked.company) && !heldNow;
            if (hit) world.inventory[asked.number] = Object.assign({}, row, { status: "free", company_uuid: null });
            return [undefined, hit ? 1 : 0];
        }
        /* (an earlier cut's put-back, which did not look at the number rows inside the statement) */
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
    world.stockFails = null; world.afterClaim = null; world.atWrite = [];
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

/* =============================================================================
 * R2. When a number row is written, the number's stock row is taken again
 * ========================================================================== */

const store = require(at("helpers/numbersRound3Store.js"));
const NumberRows = require(at("models/DIDNumber.js")).default;
/* A number row, written the way every purchase path writes one: through the
   model, whose hook (stood in for in ./world3.cjs, and held to the real model
   in ./patched-model.test.cjs) takes the stock row first. */
const writeRow = (number, company = COMPANY, options) => NumberRows.create({ company_uuid: company, did_number: `+${number}`, user_uuid: ADMIN, type: "P" }, options);
const liveRows = (number) => world.numbers.filter((row) => row.did_number === `+${number}` && !row.deleted_at).map((row) => row.company_uuid);

test("R2, the interleaving: one company, two orders - X takes a stock number and a carrier number, Y takes the same stock number; X fails and puts it back; Y then writes its number row - and the number is NOT left on sale", async () => {
    start();
    world.numbers = [];
    let y;
    /* between X's claim of the stock number and whatever X does next, Y's whole order runs: it is answered "already yours" */
    world.afterClaim = async () => { y = await order([ON_SALE]); };
    const x = await order([ON_SALE, CARRIER]);
    assert.equal(y.answer.status, 200, "Y was told the number is its company's - as a payment tried again must be");
    assert.deepEqual(y.answer.data.map((one) => one.didNumber), [ON_SALE]);
    assert.match(String(x.answer.failed), /no longer available/, "X went on to the carrier and failed there");
    assert.deepEqual(world.inventory[ON_SALE], { status: "free", company_uuid: null }, "X put back what it had taken: no number row held it yet. This is the moment the number is on sale again");
    /* Y writes its number row */
    await writeRow(ON_SALE);
    assert.deepEqual(liveRows(ON_SALE), [COMPANY]);
    assert.deepEqual(world.inventory[ON_SALE], { status: "sold", company_uuid: COMPANY }, "NEGATIVE CONTROL: the number is on an account, and its stock row says sold to that company - not free");
    assert.deepEqual(world.atWrite, [{ number: ON_SALE, company: COMPANY, took: true, inTransaction: false }]);
});

test("R2, the same interleaving when somebody else bought the number in between: Y's number row is not written", async () => {
    start();
    world.numbers = [];
    world.afterClaim = async () => { await order([ON_SALE]); };
    await order([ON_SALE, CARRIER]);
    assert.equal(world.inventory[ON_SALE].status, "free");
    /* another company takes the number that is on sale again - and has not written its own number row yet */
    await stock.claimFromInventory(ON_SALE, OTHER_COMPANY);
    await assert.rejects(() => writeRow(ON_SALE), (error) => error.message === "That number has just been taken. Please choose another." && error.inventoryConflict === true);
    assert.deepEqual(liveRows(ON_SALE), [], "NEGATIVE CONTROL: no number row was written for the company that lost it");
    assert.deepEqual(world.inventory[ON_SALE], { status: "sold", company_uuid: OTHER_COMPANY }, "and it is still the other company's");
    /* the other company's own number row is written */
    await writeRow(ON_SALE, OTHER_COMPANY);
    assert.deepEqual(liveRows(ON_SALE), [OTHER_COMPANY]);
});

test("R2: the stock row is taken in the transaction the number row is written in - and is put back with it if that is rolled back", async () => {
    start();
    world.numbers = [];
    const db = require(at("config/database.js")).sequelize;
    const transaction = await db.transaction();
    await writeRow(ON_SALE, COMPANY, { transaction });
    assert.deepEqual(world.atWrite, [{ number: ON_SALE, company: COMPANY, took: true, inTransaction: true }]);
    assert.equal(world.inventory[ON_SALE].status, "sold");
    await transaction.rollback();
    assert.deepEqual(world.inventory[ON_SALE], { status: "free", company_uuid: null }, "an order that did not happen leaves the stock as it found it");
});

test("R2: a number row for a number the company already has in the stock, for one that was never in it, and for one the stock has let go of, is written as before", async () => {
    start();
    world.numbers = [];
    await writeRow(MINE);
    assert.deepEqual([world.inventory[MINE], world.atWrite.map((one) => one.took)], [{ status: "sold", company_uuid: COMPANY }, [false]]);
    await writeRow("12125550199");
    assert.equal(world.inventory["12125550199"], undefined, "a number bought at the carrier gets no stock row");
    world.inventory["12125550188"] = { status: "released", company_uuid: OTHER_COMPANY };
    await writeRow("12125550188");
    assert.deepEqual(world.inventory["12125550188"], { status: "released", company_uuid: OTHER_COMPANY }, "a row the stock has let go of says nothing about who has the number, and is left as it is");
    assert.equal(world.numbers.length, 3);
});

test("R2: if the stock cannot be read or written at all, that is said - and the number row is written as it always was", async () => {
    start();
    world.numbers = [];
    world.stockFails = new Error("Table 'did_inventory' doesn't exist");
    const lines = await allLines(() => writeRow(ON_SALE));
    assert.deepEqual(lines.filter((line) => line.startsWith("NUMBER_STOCK_NOT_CHECKED")), ["NUMBER_STOCK_NOT_CHECKED number=+12125550141 reason=Table 'did_inventory' doesn't exist - the number row is written as it always was, without making sure its stock row says sold."]);
    assert.deepEqual(liveRows(ON_SALE), [COMPANY]);
});

test("R2: a row with no number, or for no company, asks the stock nothing", async () => {
    start();
    statements.length = 0;
    await store.holdStockRow({ company_uuid: COMPANY, did_number: "" }, {});
    await store.holdStockRow({ company_uuid: "", did_number: `+${ON_SALE}` }, {});
    await store.holdStockRow(undefined, undefined);
    assert.deepEqual(statements, []);
    assert.equal(world.inventory[ON_SALE].status, "free");
});

/* =============================================================================
 * The put-back and the hook, once more: nothing is decided between two
 * statements, and a deadlock is not swallowed
 * ========================================================================== */

test("a number row written between the put-back's read and its write leaves the stock row NOT free: the condition is in the statement itself", async () => {
    start();
    world.numbers = [];
    await stock.claimFromInventory(ON_SALE, COMPANY);
    /* the read finds no number row - and at that moment one is written (another order of the same company, finishing) */
    const { count } = NumberRows;
    NumberRows.count = async (options) => { const found = await count(options); world.numbers.push(numberRow({ uuid: "did-just-now", did_number: `+${ON_SALE}` })); return found; };
    let lines;
    try { lines = await allLines(() => stock.returnToInventory(ON_SALE, { company: COMPANY, takenNow: true })); } finally { NumberRows.count = count; }
    assert.deepEqual(world.inventory[ON_SALE], { status: "sold", company_uuid: COMPANY }, "NEGATIVE CONTROL: the number is on an account, and its stock row still says sold");
    assert.equal(statements.filter((statement) => statement.startsWith("UPDATE did_inventory SET status = 'free'")).length, 1, "the statement was made - and changed nothing");
    assert.deepEqual(notPutBack(lines), ["NUMBER_SHELF_NOT_PUT_BACK number=+12125550141 reason=a number row holds the number now, or its stock row is no longer this order's - its stock row is left as it is, and is NOT put back on sale."]);
});

test("the same for a number row that is stored without its +, and for one that is released and kept", async () => {
    for (const row of [{ did_number: ON_SALE }, { did_number: `+${ON_SALE}`, deleted_at: new Date(Date.now() - 24 * 60 * 60 * 1000) }]) {
        start();
        world.numbers = [];
        await stock.claimFromInventory(ON_SALE, COMPANY);
        const { count } = NumberRows;
        NumberRows.count = async (options) => { const found = await count(options); world.numbers.push(numberRow(Object.assign({ uuid: "did-just-now" }, row))); return found; };
        try { await allLines(() => stock.returnToInventory(ON_SALE, { company: COMPANY, takenNow: true })); } finally { NumberRows.count = count; }
        assert.equal(world.inventory[ON_SALE].status, "sold", JSON.stringify(row));
    }
});

const lockError = (errno, code) => Object.assign(new Error(code), { name: "SequelizeDatabaseError", parent: { errno, code }, original: { errno, code } });

test("a deadlock, or a lock waited for too long, while the stock row is taken INSIDE A TRANSACTION is thrown on: the number row is not written", async () => {
    for (const [errno, code] of [[1213, "ER_LOCK_DEADLOCK"], [1205, "ER_LOCK_WAIT_TIMEOUT"]]) {
        start();
        world.numbers = [];
        world.stockFails = lockError(errno, code);
        const transaction = await require(at("config/database.js")).sequelize.transaction();
        const lines = await allLines(() => assert.rejects(() => writeRow(ON_SALE, COMPANY, { transaction }), (error) => error.parent.errno === errno));
        assert.deepEqual(liveRows(ON_SALE), [], `NEGATIVE CONTROL (${code}): no number row was written after the database had undone the transaction`);
        assert.deepEqual(lines.filter((line) => line.startsWith("NUMBER_STOCK_NOT_CHECKED")), [], "it is not passed over as a stock that could not be checked");
    }
});

test("NEGATIVE CONTROL: the same two errors with no transaction, and any other error inside one, are said in the log and the number row is written as before", async () => {
    for (const [fails, options] of [[lockError(1213, "ER_LOCK_DEADLOCK"), undefined], [lockError(1205, "ER_LOCK_WAIT_TIMEOUT"), {}], [lockError(1146, "ER_NO_SUCH_TABLE"), "in a transaction"], [new Error("connection lost"), "in a transaction"]]) {
        start();
        world.numbers = [];
        world.stockFails = fails;
        const given = options === "in a transaction" ? { transaction: await require(at("config/database.js")).sequelize.transaction() } : options;
        const lines = await allLines(() => writeRow(ON_SALE, COMPANY, given));
        assert.deepEqual(liveRows(ON_SALE), [COMPANY], fails.message);
        assert.equal(lines.filter((line) => line.startsWith("NUMBER_STOCK_NOT_CHECKED")).length, 1, fails.message);
    }
});
