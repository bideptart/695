"use strict";
/* did-stock-lifecycle-104-131 - every number the platform holds or has held, in one of four states.
 *
 * The Number Stock screen used to read only `did_numbers WHERE did_country = 'India' AND status = 'A'`,
 * the ucaas.in bulk shelf. This backend has no India numbers ("US", "United States" or blank instead),
 * so the screen showed nothing; and released or expired numbers were never read at all.
 *
 * A number's life, as CronController.cleanupDeletedDIDNumbersCron runs it:
 *   live in did_numbers -> renewal lapses -> soft-deleted 30 days later (deleted_at, still in did_numbers)
 *   -> archived to deleted_did_numbers 30 days after that and hard-deleted from did_numbers.
 * A customer or admin removing a number takes the same path from the soft-delete step.
 *
 *   assigned  live, active, routed: to a user, or to an owner (person / queue / menu)
 *   free      live, active, routed nowhere (incl. the ucaas.in shelf: company_uuid IS NULL)
 *   expired   live but deactivated or past its renewal date; or removed after its renewal had lapsed
 *   released  removed before its renewal lapsed (someone let it go)
 *
 * `stage` says where the row sits: live, grace (soft-deleted, 30-day window) or archived.
 *
 * number-purchase-script-104-131 adds the shelf, did_inventory (numbers bought ahead of demand):
 *   free / held / ordering  -> state free, stage shelf | held | ordering
 *   failed after an order   -> state expired, stage failed (owned, maybe billed, not usable)
 *   sold rows are left out: the customer's number is already in did_numbers.
 * Numbers are compared and shown without a leading "+" (did_numbers stores one, the shelf does not).
 * Read-only: SELECTs only. Everything user-supplied goes through replacements. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.list = exports.levels = exports.parseListQuery = exports.buildWhere = exports.SOURCE_SQL = exports.STATES = void 0;

const STATES = ["assigned", "free", "expired", "released"];
exports.STATES = STATES;

/* "US" and "United States" are the same country in this data. Blank stays blank ('' = unknown). */
const country = (c) => `CASE
    WHEN UPPER(TRIM(COALESCE(${c}, ''))) IN ('US', 'USA', 'UNITED STATES', 'UNITED STATES OF AMERICA') THEN 'US'
    WHEN UPPER(TRIM(COALESCE(${c}, ''))) IN ('CA', 'CANADA') THEN 'CA'
    WHEN UPPER(TRIM(COALESCE(${c}, ''))) IN ('IN', 'INDIA') THEN 'IN'
    WHEN UPPER(TRIM(COALESCE(${c}, ''))) IN ('GB', 'UK', 'UNITED KINGDOM') THEN 'GB'
    WHEN TRIM(COALESCE(${c}, '')) = '' THEN ''
    ELSE UPPER(TRIM(${c})) END`;

const SOURCE_SQL = `(
  SELECT d.uuid, REPLACE(d.did_number, '+', '') AS did_number, d.did_type, ${country("d.did_country")} AS country,
    COALESCE(d.did_state, '') AS region, COALESCE(d.did_city, '') AS city, d.company_uuid, d.owner_type,
    d.monthly_cost, d.buy_date, d.renewal_date, d.deleted_at AS ended_at,
    CASE
      WHEN d.deleted_at IS NOT NULL THEN
        (CASE WHEN d.renewal_date IS NOT NULL AND d.renewal_date < DATE(d.deleted_at) THEN 'expired' ELSE 'released' END)
      WHEN d.status = 'D' OR (d.renewal_date IS NOT NULL AND d.renewal_date < CURDATE()) THEN 'expired'
      WHEN d.user_uuid IS NOT NULL OR (d.owner_uuid IS NOT NULL AND COALESCE(d.owner_type, '') <> 'none') THEN 'assigned'
      ELSE 'free'
    END AS state,
    CASE WHEN d.deleted_at IS NOT NULL THEN 'grace' ELSE 'live' END AS stage
  FROM did_numbers d
  UNION ALL
  SELECT x.uuid, REPLACE(x.did_number, '+', ''), x.did_type, ${country("x.did_country")},
    COALESCE(x.did_state, ''), COALESCE(x.did_city, ''), x.company_uuid, NULL,
    x.monthly_cost, x.buy_date, x.renewal_date, COALESCE(x.deleted_at, x.created_at),
    CASE WHEN x.renewal_date IS NOT NULL AND x.renewal_date < DATE(COALESCE(x.deleted_at, x.created_at)) THEN 'expired' ELSE 'released' END,
    'archived'
  FROM deleted_did_numbers x
  UNION ALL
  /* explicit collation: the shelf table was created separately and must not break the UNION */
  SELECT i.uuid COLLATE utf8mb4_unicode_ci, REPLACE(COALESCE(i.did_number, ''), '+', '') COLLATE utf8mb4_unicode_ci,
    CASE i.did_type WHEN 'tollfree' THEN 'T' ELSE 'L' END COLLATE utf8mb4_unicode_ci,
    (${country("i.country_iso")}) COLLATE utf8mb4_unicode_ci, COALESCE(i.region_name, '') COLLATE utf8mb4_unicode_ci,
    COALESCE(i.area_name, '') COLLATE utf8mb4_unicode_ci, NULL, NULL,
    i.monthly_cost, DATE(i.purchased_at), NULL, NULL,
    CASE WHEN i.status = 'failed' THEN 'expired' ELSE 'free' END COLLATE utf8mb4_unicode_ci,
    CASE i.status WHEN 'free' THEN 'shelf' ELSE i.status END COLLATE utf8mb4_unicode_ci
  FROM did_inventory i
  WHERE i.status IN ('free', 'held', 'ordering') OR (i.status = 'failed' AND i.didww_order_id IS NOT NULL)
) n`;
exports.SOURCE_SQL = SOURCE_SQL;

const TYPE_LABEL = { L: "local", T: "tollfree", N: "national", M: "mobile" };
const typeLabel = (t) => TYPE_LABEL[String(t || "").toUpperCase()] || String(t || "").toLowerCase();

/** Filters as SQL + replacements. `scope` is null (no organisation filter) or the org's company uuids. */
const buildWhere = ({ state = "", country: c = null, region = null, type = null, search = "", scope = null } = {}) => {
    const where = [];
    const repl = [];
    if (Array.isArray(scope)) {
        /* Unowned stock belongs to no company, so it is always in scope. */
        if (scope.length) {
            where.push("(n.company_uuid IS NULL OR n.company_uuid IN (?))");
            repl.push(scope);
        }
        else
            where.push("n.company_uuid IS NULL");
    }
    if (state && STATES.includes(state)) {
        where.push("n.state = ?");
        repl.push(state);
    }
    if (c !== null && c !== undefined) {
        where.push("n.country = ?");
        repl.push(String(c).toUpperCase());
    }
    if (region !== null && region !== undefined) {
        where.push("n.region = ?");
        repl.push(String(region));
    }
    if (type) {
        const code = Object.keys(TYPE_LABEL).find((k) => TYPE_LABEL[k] === type) || String(type).toUpperCase();
        where.push("n.did_type = ?");
        repl.push(code);
    }
    const s = String(search || "").trim();
    if (s) {
        const digits = s.replace(/\D/g, "");
        const parts = ["c.name LIKE ?"];
        repl.push(`%${s}%`);
        if (digits.length >= 2) {
            parts.push("n.did_number LIKE ?");
            repl.push(`%${digits}%`);
        }
        where.push(`(${parts.join(" OR ")})`);
    }
    return { sql: where.length ? `WHERE ${where.join(" AND ")}` : "", repl };
};
exports.buildWhere = buildWhere;

/** Query-string -> filter object. Absent means "any"; country/region may legitimately be '' (unknown). */
const parseListQuery = (q = {}) => {
    const has = (k) => Object.prototype.hasOwnProperty.call(q, k) && q[k] !== "__any__";
    const raw = String(q.status || q.state || "").toLowerCase();
    const status = raw === "sold" ? "assigned" : raw; // the old screen's word for it
    return {
        state: STATES.includes(status) ? status : "",
        country: has("country") ? String(q.country) : null,
        region: has("region_name") ? String(q.region_name) : has("region") ? String(q.region) : null,
        type: q.type ? String(q.type) : null,
        search: q.search ? String(q.search).slice(0, 60) : "",
        limit: Math.min(Math.max(parseInt(q.limit) || 50, 1), 200),
        page: Math.max(parseInt(q.page) || 1, 1),
    };
};
exports.parseListQuery = parseListQuery;

/** The organisation's companies (the portal sends X-ORG-ID), or null when no organisation is given. */
const orgScope = async (req) => {
    const orgId = req && req.auth && req.auth.org_id;
    if (!orgId) return null;
    const Company = require("../models/Company").default;
    const rows = await Company.findAll({ where: { website_uuid: orgId }, attributes: ["uuid"], raw: true });
    return rows.map((r) => r.uuid);
};

const JOIN = "LEFT JOIN companies c ON c.uuid = n.company_uuid";

/** Counts per country / type / region / state. Also carries the old shape (free, sold, held, failed, total)
    so a portal build from before this change still renders. */
const levels = async (sequelize, req) => {
    const scope = await orgScope(req);
    const w = buildWhere({ scope });
    const [rows] = await sequelize.query(`SELECT n.country, n.did_type, n.region,
        SUM(n.state = 'assigned') AS assigned, SUM(n.state = 'free') AS free,
        SUM(n.state = 'expired') AS expired, SUM(n.state = 'released') AS released, COUNT(*) AS total,
        SUM(CASE WHEN n.stage IN ('live', 'shelf', 'held') AND n.state IN ('assigned', 'free') THEN n.monthly_cost ELSE 0 END) AS monthly_cost
      FROM ${SOURCE_SQL} ${JOIN} ${w.sql}
      GROUP BY n.country, n.did_type, n.region
      ORDER BY n.country, n.region`, { replacements: w.repl });
    return rows.map((r) => {
        const assigned = Number(r.assigned || 0);
        return {
            country: r.country || "",
            did_type: typeLabel(r.did_type),
            region: r.region || "",
            assigned,
            free: Number(r.free || 0),
            expired: Number(r.expired || 0),
            released: Number(r.released || 0),
            total: Number(r.total || 0),
            monthly_cost: Math.round(Number(r.monthly_cost || 0) * 100) / 100,
            sold: assigned,
            held: 0,
            failed: 0,
        };
    });
};
exports.levels = levels;

const ORDER = "FIELD(n.state, 'assigned', 'free', 'expired', 'released'), COALESCE(n.ended_at, '9999-12-31') DESC, n.did_number";

/** One page of numbers plus the per-state counts for the same filters (for the tab badges). */
const list = async (sequelize, req) => {
    const f = parseListQuery((req && req.query) || {});
    const scope = await orgScope(req);
    const w = buildWhere(Object.assign({}, f, { scope }));
    const noState = buildWhere(Object.assign({}, f, { state: "", scope }));
    const offset = (f.page - 1) * f.limit;
    const [rows] = await sequelize.query(`SELECT n.uuid, n.did_number, n.did_type, n.country, n.region, n.city, n.company_uuid,
        c.name AS company_name, n.owner_type, n.monthly_cost, n.buy_date, n.renewal_date, n.ended_at, n.state, n.stage
      FROM ${SOURCE_SQL} ${JOIN} ${w.sql}
      ORDER BY ${ORDER} LIMIT ? OFFSET ?`, { replacements: w.repl.concat([f.limit, offset]) });
    const [byState] = await sequelize.query(`SELECT n.state, COUNT(*) AS n FROM ${SOURCE_SQL} ${JOIN} ${noState.sql} GROUP BY n.state`, { replacements: noState.repl });
    const states = { assigned: 0, free: 0, expired: 0, released: 0 };
    byState.forEach((r) => { if (r.state in states) states[r.state] = Number(r.n || 0); });
    const count = f.state ? states[f.state] : STATES.reduce((a, s) => a + states[s], 0);
    return {
        rows: rows.map((r) => Object.assign({}, r, {
            did_type: typeLabel(r.did_type),
            monthly_cost: Number(r.monthly_cost || 0),
            /* the old screen's field names */
            status: r.state === "assigned" ? "sold" : r.state,
            region_name: r.region,
            area_name: r.city,
        })),
        count,
        states,
        page: f.page,
        limit: f.limit,
    };
};
exports.list = list;
