"use strict";
/* Card block for named companies: no card may be added, attached or charged.
 * The list is a JSON file outside dist, re-read when it changes, so the owner
 * can add or remove a company without a code deploy or a restart. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.cardBlockWhenCardInBody = exports.cardBlockAlways = exports.bodyCarriesCard = exports.createCardBlockGuard = exports.firstBlockedCompany = exports.isCardBlocked = exports.blockedCompanyCount = exports.CARD_BLOCK_LIST_FILE = exports.CARD_BLOCK_MESSAGE = void 0;
const fs = require("fs");
const path = require("path");

exports.CARD_BLOCK_MESSAGE = "Card payments are disabled for this account. Contact support.";
exports.CARD_BLOCK_LIST_FILE = process.env.CARD_BLOCK_LIST_FILE ||
    path.join(__dirname, "..", "..", "config", "card-blocked-companies.json");

const RECHECK_MS = process.env.CARD_BLOCK_RECHECK_MS !== undefined ? Number(process.env.CARD_BLOCK_RECHECK_MS) : 5000;
let blocked = new Set();
let loadedMtime = null;
let lastStatAt = 0;
let lastProblem = "";

const warnOnce = (problem) => {
    if (problem !== lastProblem) {
        lastProblem = problem;
        console.error(`[card-block] ${problem}`);
    }
};

const normalise = (value) => String(value == null ? "" : value).trim().toLowerCase();

/* Accepts a bare array or {"company_uuids": [...]}. Anything else is malformed. */
const parseList = (text) => {
    const data = JSON.parse(text);
    const list = Array.isArray(data) ? data : data && data.company_uuids;
    if (!Array.isArray(list)) {
        throw new Error("expected an array or {\"company_uuids\": [...]}");
    }
    return new Set(list.map(normalise).filter(Boolean));
};

/* No file at start-up blocks nobody. A bad or vanished file keeps the last good
   list, so a typo can neither lift the block nor block every customer. To lift
   the block, write an empty list: []. */
const refresh = () => {
    const now = Date.now();
    if (now - lastStatAt < RECHECK_MS && loadedMtime !== null) {
        return;
    }
    lastStatAt = now;
    let stat;
    try {
        stat = fs.statSync(exports.CARD_BLOCK_LIST_FILE);
    }
    catch (error) {
        if (blocked.size > 0) {
            warnOnce(`list file missing (${exports.CARD_BLOCK_LIST_FILE}); keeping last good list of ${blocked.size}`);
        }
        else {
            warnOnce(`list file missing (${exports.CARD_BLOCK_LIST_FILE}); no company is card-blocked`);
        }
        loadedMtime = loadedMtime === null ? 0 : loadedMtime;
        return;
    }
    if (stat.mtimeMs === loadedMtime) {
        return;
    }
    try {
        blocked = parseList(fs.readFileSync(exports.CARD_BLOCK_LIST_FILE, "utf8"));
        loadedMtime = stat.mtimeMs;
        lastProblem = "";
        console.log(`[card-block] loaded ${blocked.size} card-blocked companies`);
    }
    catch (error) {
        loadedMtime = stat.mtimeMs;
        warnOnce(`list file unreadable (${error.message}); keeping last good list of ${blocked.size}`);
    }
};

const blockedCompanyCount = () => {
    refresh();
    return blocked.size;
};
exports.blockedCompanyCount = blockedCompanyCount;

const isCardBlocked = (companyUuid) => {
    const key = normalise(companyUuid);
    if (!key) {
        return false;
    }
    refresh();
    return blocked.has(key);
};
exports.isCardBlocked = isCardBlocked;

/* Every company a request could act for: the session's, and any named in the
   path or body (admin routes and the unauthenticated initial payment). */
const firstBlockedCompany = (req) => {
    var _a, _b, _c;
    const candidates = [
        (_a = req === null || req === void 0 ? void 0 : req.auth) === null || _a === void 0 ? void 0 : _a.company_uuid,
        (_b = req === null || req === void 0 ? void 0 : req.params) === null || _b === void 0 ? void 0 : _b.company_uuid,
        (_c = req === null || req === void 0 ? void 0 : req.body) === null || _c === void 0 ? void 0 : _c.company_uuid,
    ];
    for (const candidate of candidates) {
        if (isCardBlocked(candidate)) {
            return normalise(candidate);
        }
    }
    return null;
};
exports.firstBlockedCompany = firstBlockedCompany;

const CARD_KEYS = ["payment_method_id", "payment_method", "paymentMethodId", "card_id"];
const CARD_TYPES = ["new-card", "saved-card", "stripe", "card"];

const carries = (obj) => !!obj && typeof obj === "object" && (CARD_KEYS.some((key) => obj[key] != null && String(obj[key]).trim() !== "") ||
    CARD_TYPES.includes(String(obj.type || "").trim().toLowerCase()));

const bodyCarriesCard = (body) => carries(body) || carries(body && body.payment);
exports.bodyCarriesCard = bodyCarriesCard;

const createCardBlockGuard = (options) => {
    const onlyWhenCardInBody = !!(options && options.onlyWhenCardInBody);
    return (req, res, next) => {
        let hit;
        try {
            if (onlyWhenCardInBody && !bodyCarriesCard(req.body)) {
                return next();
            }
            hit = firstBlockedCompany(req);
        }
        catch (error) {
            console.error("[card-block] guard error:", error && error.message);
            return res.status(503).json({ success: false, message: "We could not confirm your payment settings just now. Please try again in a moment." });
        }
        if (!hit) {
            return next();
        }
        console.warn(`[card-block] refused ${req.method} ${req.originalUrl || req.url} for company ${hit}`);
        return res.status(403).json({ success: false, message: exports.CARD_BLOCK_MESSAGE });
    };
};
exports.createCardBlockGuard = createCardBlockGuard;
exports.cardBlockAlways = createCardBlockGuard();
exports.cardBlockWhenCardInBody = createCardBlockGuard({ onlyWhenCardInBody: true });
