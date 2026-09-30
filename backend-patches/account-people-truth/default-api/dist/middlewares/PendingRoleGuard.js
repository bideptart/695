"use strict";
/* No role change while somebody is still invited. PE-4.
 *
 * WHAT THE FAULT IS
 *
 * An invited person's role is written into the row they already have, and the
 * account they are about to create reads it on first sign-in. An administrator
 * who changes that role while the invite is outstanding is editing a record
 * that is about to be rewritten, and neither screen nor server said so. Worse,
 * the reference behaviour everywhere else is that an invitation names a role —
 * changing it means sending a different invitation.
 *
 * So: refuse the role change, 409, with a sentence that says what to do
 * instead. The person is not blocked from being edited — a name, a job title
 * or an office may still be corrected while the invite is out. Only the role
 * fields are refused, and only when they would actually CHANGE something.
 *
 * THE SCREEN ALSO REFUSES. THAT IS NOT A REASON TO SKIP THIS.
 *
 * `src/lib/people-screen.ts` greys the menu item out. That stops the mistake;
 * it does not stop the request. A screen check is a courtesy and a server check
 * is a rule, and the People screen's own honesty note says which is which.
 *
 * MOUNTED ON TWO ROUTES
 *
 *   POST /api/user/update/:uuid?          one person
 *   POST /api/user/assign-role-bulk-users every uuid in `users`
 *
 * Both already carry AuthMiddleware and a RequirePermission, so this runs after
 * "are you allowed to edit this person at all" and only answers the narrower
 * question.
 *
 * NOT DEPLOYED. Nothing here has been run against a server or a database.
 */
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.PendingRoleGuard = exports.REFUSAL = exports.targetsOf = exports.wouldChangeRole = void 0;

const sequelize_1 = require("sequelize");
const User_1 = __importDefault(require("../models/User"));

exports.REFUSAL =
    "This person has not accepted their invite yet, so their role cannot be changed. Their role is written into the account they are about to create. Wait until they have signed in once, or take the invite back and add them again.";

/* The three body shapes that carry a role. `settings.role.label` is on the list
   because the update handler on 181 reads it — and used to copy it straight
   into users.role, which is how a plain body made somebody the owner. It is
   scrubbed there now, but a guard that ignored it would still be looking at
   two of the three doors. */
const roleOf = (body) => {
    var _a, _b, _c;
    if (!body || typeof body !== "object") return null;
    const explicit = (_a = body.custom_role_uuid) !== null && _a !== void 0 ? _a : body.role_uuid;
    if (explicit !== undefined && explicit !== null && String(explicit).trim() !== "") {
        return String(explicit).trim();
    }
    const label = (_c = (_b = body === null || body === void 0 ? void 0 : body.settings) === null || _b === void 0 ? void 0 : _b.role) === null || _c === void 0 ? void 0 : _c.label;
    if (label !== undefined && label !== null && String(label).trim() !== "") {
        return `label:${String(label).trim()}`;
    }
    return null;
};

/**
 * Would this body actually change the person's role?
 *
 * A body that carries the role it already has is not a role change. Every
 * caller of `/api/user/update` posts the WHOLE record — the endpoint has no
 * partial mode — so the role field is present on a save that only renamed
 * somebody. Refusing those would make an invited person uneditable, which is
 * a bigger fault than the one being fixed.
 *
 * Pure, so `tests/invite-pending-role.test.cjs` can drive every branch.
 */
const wouldChangeRole = (body, current) => {
    const wanted = roleOf(body);
    if (wanted === null) return false;
    if (wanted.startsWith("label:")) {
        return wanted.slice(6).toUpperCase() !== String((current === null || current === void 0 ? void 0 : current.role) || "").toUpperCase();
    }
    const held = String((current === null || current === void 0 ? void 0 : current.custom_role_uuid) || (current === null || current === void 0 ? void 0 : current.role_uuid) || "").trim();
    return wanted !== held;
};
exports.wouldChangeRole = wouldChangeRole;

/** Every person this request acts on: the path uuid, or the bulk list. */
const targetsOf = (req) => {
    var _a, _b, _c;
    const fromPath = String(((_a = req === null || req === void 0 ? void 0 : req.params) === null || _a === void 0 ? void 0 : _a.uuid) || "").trim();
    if (fromPath) return [fromPath];
    const bulk = (_b = req === null || req === void 0 ? void 0 : req.body) === null || _b === void 0 ? void 0 : _b.users;
    if (Array.isArray(bulk)) {
        return bulk.map((u) => String((u === null || u === void 0 ? void 0 : u.uuid) || u || "").trim()).filter(Boolean);
    }
    /* No uuid anywhere means "myself", and you cannot be editing your own role
       while your own invite is outstanding: an unaccepted invite means you have
       never signed in, so there is no token to make this request with. */
    const self = String(((_c = req === null || req === void 0 ? void 0 : req.auth) === null || _c === void 0 ? void 0 : _c.uuid) || "").trim();
    return self ? [self] : [];
};
exports.targetsOf = targetsOf;

const PendingRoleGuard = (req, res, next) => __awaiter(void 0, void 0, void 0, function* () {
    try {
        const auth = req.auth;
        if (!(auth === null || auth === void 0 ? void 0 : auth.company_uuid)) return next();

        const targets = (0, exports.targetsOf)(req);
        if (!targets.length) return next();

        const people = yield User_1.default.findAll({
            where: { uuid: { [sequelize_1.Op.in]: targets }, company_uuid: auth.company_uuid },
            attributes: ["uuid", "status", "role", "role_uuid", "custom_role_uuid", "first_name", "last_name"],
        });

        /* The bulk route sends one role for everybody, so the same body is
           tested against each person's own current role. */
        const blocked = people.filter(
            (person) =>
                String(person.status || "") === "PENDING" &&
                (0, exports.wouldChangeRole)(req.body, person),
        );

        if (!blocked.length) return next();

        return res.status(409).json({
            success: false,
            message: exports.REFUSAL,
            pending: blocked.map((p) => ({
                uuid: p.uuid,
                name: `${p.first_name || ""} ${p.last_name || ""}`.trim(),
            })),
        });
    }
    catch (error) {
        /* A guard that cannot read the people it is guarding must not wave the
           request through: this is the same shape as PermissionGuard's own
           catch, which answers 403 rather than next() when it is enforcing. */
        console.error("PendingRoleGuard:", (error === null || error === void 0 ? void 0 : error.message) || error);
        return res.status(409).json({
            success: false,
            message: "We could not check whether this person is still waiting on an invite, so the change was not made. Please try again.",
        });
    }
});
exports.PendingRoleGuard = PendingRoleGuard;
exports.default = exports.PendingRoleGuard;
