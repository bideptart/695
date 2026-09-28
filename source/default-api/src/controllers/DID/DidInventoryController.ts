/* Numbers served from our own shelf instead of the carrier.
 *
 * Built 11 Sep 2026. Before this, both the sign-up number step and the Add
 * Number wizard searched DIDWW live and placed an order at checkout - several
 * seconds of carrier round-trips inside a payment flow, and a real failure mode
 * where the number a customer picked was gone by the time they confirmed.
 *
 * Now a stock of numbers is bought in advance (see /opt/did-inventory on the
 * API host) and this controller hands them out. The carrier is still there as
 * a fallback when a bucket runs dry, so an empty shelf degrades to the old
 * behaviour rather than to an error.
 *
 * History: written straight as dist JavaScript on 11 Sep 2026 because the
 * service carried patches that lived only in dist. Ported into TypeScript on
 * 14 Sep 2026 so a rebuild from source keeps it. Behaviour is identical to
 * dist/controllers/DID/DidInventoryController.js of that date.
 */
import { Request, Response } from "express";
import crypto from "crypto";
import { QueryTypes } from "sequelize";
import { sequelize } from "@/config/database";

/* How long a number stays reserved while somebody decides. Long enough to read
   a price and type a card in, short enough that an abandoned sign-up puts the
   number back on the shelf the same session. */
const HOLD_SECONDS = 900;
const DEFAULT_LIMIT = 5;
const MAX_LIMIT = 20;

type DidType = "local" | "tollfree" | "any";

/* "any" is a real answer, not a missing one: the buying screens show five
   numbers before the customer has chosen a type, so the shelf has to be able to
   answer "whatever you have". Anything unrecognised still means local, which is
   what every existing caller sends. */
const asType = (v: unknown): DidType => {
    const s = String(v || "").trim().toLowerCase();
    if (["tollfree", "toll-free", "toll_free", "tf"].includes(s)) return "tollfree";
    if (["any", "all", "", "null", "undefined"].includes(s)) return "any";
    return "local";
};

/* "US", "us", "United States" all mean the same shelf. The existing did_numbers
   table holds all three spellings, which is exactly the sort of thing that makes
   a stock count quietly wrong. */
const asCountry = (v: unknown): string => {
    const s = String(v || "US").trim().toUpperCase();
    if (s === "UNITED STATES" || s === "USA") return "US";
    return s.slice(0, 2);
};

/* An expired hold is free stock. Sweeping on read means there is no cron to
   forget to run, and a number can never be stranded by a customer who closed
   the tab. */
async function sweepExpiredHolds(): Promise<void> {
    await sequelize.query(
        `UPDATE did_inventory
            SET status = 'free', held_until = NULL, held_by = NULL
          WHERE status = 'held' AND held_until IS NOT NULL AND held_until < NOW()`,
        { type: QueryTypes.UPDATE },
    );
}

export default class DidInventoryController {
    /* What we actually have on the shelf, for building the dropdowns. A state
       with no stock is not offered, so a customer is never walked down a path
       that ends in nothing. */
    static async options(req: Request, res: Response): Promise<any> {
        await sweepExpiredHolds();
        const country = asCountry((req.query as any).country_iso || (req.query as any).country || "US");
        const rows: any[] = await sequelize.query(
            `SELECT did_type, region_name, COUNT(*) AS available
               FROM did_inventory
              WHERE country_iso = :country AND status = 'free'
              GROUP BY did_type, region_name
              ORDER BY did_type, region_name`,
            { replacements: { country }, type: QueryTypes.SELECT },
        );
        const types: Record<string, { did_type: string; total: number; regions: Array<{ name: string; available: number }> }> = {};
        for (const r of rows) {
            const t = r.did_type;
            types[t] = types[t] || { did_type: t, total: 0, regions: [] };
            types[t].total += Number(r.available);
            if (r.region_name) types[t].regions.push({ name: r.region_name, available: Number(r.available) });
        }
        return res.status(200).json({
            success: true,
            message: "Inventory options",
            data: { result: { country_iso: country, types: Object.values(types) } },
        });
    }

    /* Five numbers to choose from. Read-only on purpose.
     *
     * Sign-up reaches this with no token - a customer creating an account has
     * not got one yet - so it has to be open, and an open endpoint that
     * reserves stock is a way to empty a fifty-number shelf with a loop. It
     * therefore only reads. Nothing is taken off the shelf until the customer
     * picks one and `hold` is called, which reserves exactly the one number
     * they chose. */
    static async available(req: Request, res: Response): Promise<any> {
        await sweepExpiredHolds();

        const body: any = Object.assign({}, req.query, req.body);
        const country = asCountry(body.country_iso || body.country || "US");
        const didType = asType(body.did_type || body.type);
        const region = didType === "tollfree" ? null : (body.region_name || body.state || null);
        const limit = Math.min(MAX_LIMIT, Math.max(1, parseInt(body.limit, 10) || DEFAULT_LIMIT));

        /* A state is optional. The buying screens ask only for country and
           number type now - we stock a handful of states, so making somebody
           choose one from a list of fifty, most of which we hold nothing for,
           was asking a question we already know the answer to. A state is still
           honoured when one is given. */
        const byState = didType === "local" && !!region;
        const where = didType === "any"
            ? `country_iso = :country AND status = 'free'`
            : didType === "tollfree"
                ? `country_iso = :country AND did_type = 'tollfree' AND status = 'free'`
                : byState
                    ? `country_iso = :country AND did_type = 'local' AND region_name = :region AND status = 'free'`
                    : `country_iso = :country AND did_type = 'local' AND status = 'free'`;

        /* Spread the five rather than serving five consecutive rows: without a
           state, across the states we hold; without a type, across both types
           as well, so the first thing a customer sees is a real sample of the
           shelf and not five numbers from one exchange. */
        const spreadKey = didType === "any" ? "did_type, region_name" : "region_name";
        const rows: any[] = await sequelize.query(
            (didType === "any" || (didType === "local" && !byState))
                ? `SELECT uuid, did_number, country_iso, region_name, did_type, area_code, area_name,
                          setup_cost, monthly_cost, features
                     FROM (
                       SELECT *, ROW_NUMBER() OVER (PARTITION BY ${spreadKey} ORDER BY id) AS rank_in_state
                         FROM did_inventory
                        WHERE ${where}
                     ) ranked
                    ORDER BY rank_in_state, did_type, region_name
                    LIMIT :limit`
                : `SELECT uuid, did_number, country_iso, region_name, did_type, area_code, area_name,
                          setup_cost, monthly_cost, features
                     FROM did_inventory
                    WHERE ${where}
                    ORDER BY id
                    LIMIT :limit`,
            { replacements: { country, region, limit }, type: QueryTypes.SELECT },
        );

        /* An empty shelf is not an error. Saying so plainly lets the screen fall
           back to the live carrier search rather than showing a dead end. */
        return res.status(200).json({
            success: true,
            message: rows.length ? "Numbers available from inventory" : "No inventory for this selection",
            data: {
                result: {
                    source: rows.length ? "inventory" : "empty",
                    rows: rows.map((r: any) => ({
                        uuid: r.uuid,
                        did_number: r.did_number,
                        number: r.did_number,
                        country_iso: r.country_iso,
                        region_name: r.region_name,
                        did_type: r.did_type,
                        area_code: r.area_code,
                        area_name: r.area_name,
                        setup_price: Number(r.setup_cost),
                        monthly_price: Number(r.monthly_cost),
                        features: r.features,
                    })),
                },
            },
        });
    }

    /* Reserve the one number the customer chose, for the length of a checkout.
     *
     * The reservation is a single conditional UPDATE, not a read followed by a
     * write: two people who picked the same number in the same second must not
     * both be told they have it, and MySQL settles that inside the statement.
     * Whoever loses gets 409 and picks again, which is far better than both
     * being charged and one failing at the carrier. */
    static async hold(req: Request, res: Response): Promise<any> {
        await sweepExpiredHolds();
        const body: any = Object.assign({}, req.query, req.body);
        const number = String(body.did_number || body.number || "").trim();
        if (!number) {
            return res.status(422).json({ success: false, error: { message: "did_number is required" } });
        }
        const token = crypto.randomUUID();
        await sequelize.query(
            `UPDATE did_inventory
                SET status = 'held', held_by = :token,
                    held_until = DATE_ADD(NOW(), INTERVAL :secs SECOND)
              WHERE did_number = :number AND status = 'free'`,
            { replacements: { number, token, secs: HOLD_SECONDS }, type: QueryTypes.UPDATE },
        );
        const rows: any[] = await sequelize.query(
            `SELECT uuid, did_number, did_type, region_name, area_code, area_name,
                    setup_cost, monthly_cost, held_until
               FROM did_inventory WHERE did_number = :number AND held_by = :token LIMIT 1`,
            { replacements: { number, token }, type: QueryTypes.SELECT },
        );
        if (!rows.length) {
            return res.status(409).json({
                success: false,
                error: { message: "Somebody just took that number. Please choose another." },
            });
        }
        return res.status(200).json({
            success: true,
            message: "Number reserved",
            data: { result: Object.assign({ hold_token: token, hold_expires_in: HOLD_SECONDS }, rows[0]) },
        });
    }

    /* Put back everything a token is holding. Called when the customer goes back
       a step, changes state, or closes the dialog - the shelf refills at once
       rather than waiting fifteen minutes for the hold to lapse. */
    static async release(req: Request, res: Response): Promise<any> {
        const body: any = Object.assign({}, req.query, req.body);
        const token = body.hold_token;
        const keep = body.keep_number || null;
        if (!token) {
            return res.status(422).json({ success: false, error: { message: "hold_token is required" } });
        }
        await sequelize.query(
            `UPDATE did_inventory
                SET status = 'free', held_until = NULL, held_by = NULL
              WHERE held_by = :token AND status = 'held'
                ${keep ? "AND did_number <> :keep" : ""}`,
            { replacements: keep ? { token, keep } : { token }, type: QueryTypes.UPDATE },
        );
        return res.status(200).json({ success: true, message: "Hold released" });
    }

    /* Take a held number off the shelf for good.
     *
     * Deliberately does NOT create the did_numbers row. The purchase flows
     * already do that, with the billing, package and site logic that belongs to
     * them; duplicating it here would be a second source of truth for what a
     * customer owns. This marks the stock sold and hands the row back, and the
     * caller finishes the job it was already doing.
     *
     * Returns 409 rather than 200 if the hold has lapsed and somebody else took
     * the number - the caller must not charge for a number it did not get. */
    static async claim(req: Request, res: Response): Promise<any> {
        const body: any = Object.assign({}, req.query, req.body);
        const number = String(body.did_number || body.number || "").trim();
        const token = body.hold_token || null;
        const companyUuid = body.company_uuid || ((req as any).auth && (req as any).auth.company_uuid) || null;

        if (!number) {
            return res.status(422).json({ success: false, error: { message: "did_number is required" } });
        }

        /* Judge the outcome by what the UPDATE actually changed, not by reading
           the status afterwards. A row that was sold an hour ago also reads
           'sold', so the first version of this happily "sold" the same number
           twice - it would have let two customers be charged for one number. */
        const [, affected]: any = await sequelize.query(
            `UPDATE did_inventory
                SET status = 'sold', company_uuid = :company, sold_at = NOW(),
                    held_until = NULL, held_by = NULL
              WHERE did_number = :number
                AND status IN ('held', 'free')
                ${token ? "AND (held_by = :token OR status = 'free')" : ""}`,
            {
                replacements: token ? { number, company: companyUuid, token } : { number, company: companyUuid },
                type: QueryTypes.UPDATE,
            },
        );

        const rows: any[] = await sequelize.query(
            `SELECT uuid, did_number, country_iso, region_name, did_type, area_code, area_name,
                    setup_cost, monthly_cost, didww_did_id, status, company_uuid
               FROM did_inventory WHERE did_number = :number LIMIT 1`,
            { replacements: { number }, type: QueryTypes.SELECT },
        );
        const row = rows[0];
        const changed = Number(affected) > 0;

        /* A repeat of the same caller's own claim is a retry, not a second sale -
           a dropped response on a payment callback must not turn into an error
           the customer sees. Anyone else asking for a sold number gets 409. */
        const alreadyOurs =
            row && row.status === "sold" && companyUuid && row.company_uuid === companyUuid;

        if (!changed && !alreadyOurs) {
            return res.status(409).json({
                success: false,
                error: { message: "That number is no longer available. Please choose another." },
            });
        }

        return res.status(200).json({
            success: true,
            message: changed ? "Number claimed from inventory" : "Number already claimed by this company",
            data: { result: row },
        });
    }

    /* Every number on the shelf, for the operator screen. Paged, filterable,
       and it shows sold stock too - an operator asking "where did that number
       go" is the common question, and hiding sold rows would answer it with
       silence. */
    static async list(req: Request, res: Response): Promise<any> {
        await sweepExpiredHolds();
        const q: any = Object.assign({}, req.query, req.body);
        const page = Math.max(1, parseInt(q.page, 10) || 1);
        const limit = Math.min(200, Math.max(1, parseInt(q.limit, 10) || 50));
        const offset = (page - 1) * limit;

        const where = ["1=1"];
        const rep: Record<string, any> = { limit, offset };
        if (q.status) { where.push("status = :status"); rep.status = String(q.status); }
        if (q.did_type) { where.push("did_type = :did_type"); rep.did_type = asType(q.did_type); }
        if (q.region_name) { where.push("region_name = :region_name"); rep.region_name = String(q.region_name); }
        if (q.search) {
            where.push("(did_number LIKE :search OR area_code LIKE :search OR area_name LIKE :search)");
            rep.search = `%${String(q.search).trim()}%`;
        }
        const clause = where.join(" AND ");

        const rows: any[] = await sequelize.query(
            `SELECT id, uuid, did_number, country_iso, region_name, did_type, area_code, area_name,
                    setup_cost, monthly_cost, status, trunk_attached, company_uuid,
                    held_until, sold_at, purchased_at, status_note
               FROM did_inventory
              WHERE ${clause}
              ORDER BY did_type, region_name, area_code, did_number
              LIMIT :limit OFFSET :offset`,
            { replacements: rep, type: QueryTypes.SELECT },
        );
        const counted: any[] = await sequelize.query(
            `SELECT COUNT(*) AS total FROM did_inventory WHERE ${clause}`,
            { replacements: rep, type: QueryTypes.SELECT },
        );
        return res.status(200).json({
            success: true,
            message: "Inventory",
            data: { result: { rows, count: Number(counted[0].total), page, limit } },
        });
    }

    /* Stock levels, for the status page and for deciding what to buy next. */
    static async levels(_req: Request, res: Response): Promise<any> {
        await sweepExpiredHolds();
        const rows: any[] = await sequelize.query(
            `SELECT country_iso, did_type, COALESCE(region_name, 'national') AS region,
                    SUM(status = 'free') AS free,
                    SUM(status = 'held') AS held,
                    SUM(status = 'sold') AS sold,
                    SUM(status = 'failed') AS failed,
                    COUNT(*) AS total,
                    ROUND(SUM(CASE WHEN status <> 'released' THEN monthly_cost ELSE 0 END), 2) AS monthly_cost
               FROM did_inventory
              GROUP BY country_iso, did_type, region
              ORDER BY country_iso, did_type, region`,
            { type: QueryTypes.SELECT },
        );
        return res.status(200).json({ success: true, message: "Inventory levels", data: { result: rows } });
    }
}
