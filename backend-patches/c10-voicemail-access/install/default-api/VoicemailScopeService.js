"use strict";
/* MCM_VOICEMAIL_SCOPE_V1 - everything the voicemail guard needs to know, all of
   it resolved ON THE SERVER. Nothing here reads a mailbox, an extension, a
   company, a group list or a role out of a request body.

   Four questions:
     axesOf           who is asking                       req.auth only
     rowForFile       which message a media file is       <tenant>.call_history
     mailboxFor       whose mailbox that message is in    <tenant>.ring_groups
                                                          + central users
     reachOf          which mailboxes this caller's
                      MEMBERSHIP covers                   ring_groups.members
     grantsOf         what the role tree answered         PermissionTreeService
     holdFor          is the message under a legal hold   retention_policies /
                                                          voicemail_legal_holds

   EVERY ONE OF THEM FAILS CLOSED. "We could not tell" is returned as
   `unresolved`, never as an empty answer, because an empty answer refuses the
   attack and the control alike and looks like a working guard.

   The tenant schema is reached the same way `controllers/VoicemailProcess`
   already reaches it: a raw query through the central connection, with the
   database name taken from the company row and matched against ^[A-Za-z0-9_]+$
   before it is ever interpolated. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.VoicemailScopeService = void 0;

var str = function (v) { return String(v === null || v === undefined ? "" : v).trim(); };

var SAFE_DB = /^[A-Za-z0-9_]+$/;
var SAFE_EXTENSION = /^\d{1,10}$/;
var CACHE_KEY = "__mcmVoicemailScope";

/* Lazy every time. A module-load throw in a middleware takes the whole API down,
   and several of these ship in other lanes' steps. */
function lazy(path) {
    try {
        var mod = require(path);
        return (mod && mod.default) || mod || null;
    } catch (error) {
        return null;
    }
}

function sequelizeHandle() {
    var db = lazy("../config/database");
    return (db && db.sequelize) || null;
}

function selectRows(sql, replacements) {
    var handle = sequelizeHandle();
    if (!handle || typeof handle.query !== "function") return Promise.reject(new Error("no database handle"));
    var sequelize = lazy("sequelize");
    var type = sequelize && sequelize.QueryTypes ? sequelize.QueryTypes.SELECT : "SELECT";
    return handle.query(sql, { replacements: replacements || {}, type: type });
}

/* A table that has never been created is not an error worth failing closed on;
   anything else is. Same test the live RetentionSweepService uses. */
function missingTable(error) {
    var message = str(error && error.message).toLowerCase();
    return message.indexOf("doesn't exist") !== -1 || message.indexOf("does not exist") !== -1 || message.indexOf("unknown table") !== -1;
}

function parseJson(value) {
    if (value && typeof value === "object") return value;
    try { return JSON.parse(str(value)); } catch (error) { return null; }
}

/* settings.voicemail_pin.listeners, in every shape the browser can save it in:
   a list of uuid strings, or the select's own {label,value} objects. */
function listenersFrom(settings) {
    var parsed = parseJson(settings);
    var pin = parsed && parsed.voicemail_pin;
    var raw = pin && pin.listeners;
    if (!Array.isArray(raw)) return [];
    var out = [];
    for (var i = 0; i < raw.length; i += 1) {
        var item = raw[i];
        var uuid = item && typeof item === "object" ? str(item.value || item.uuid) : str(item);
        if (uuid && out.indexOf(uuid) === -1) out.push(uuid);
    }
    return out;
}

/* The tenant schema name, which is NOT on req.auth.
   `controllers/Tenant/TenantController.js:51` reads it from the Company row for
   every single proxied call, so the token does not carry it. Anything that
   assumes `req.auth.db_name` silently resolves to "" and then fails closed on
   every request, which looks exactly like a working guard. Resolved here, and
   cached on the request. */
var DB_CACHE_KEY = "__mcmVoicemailDbName";

var VoicemailScopeService = {

    /* ---------------------------------------------------------------- */
    /* Who is asking                                                     */
    /* ---------------------------------------------------------------- */

    axesOf: function (auth) {
        var a = auth || {};
        var role = str(a.roles || a.role).toUpperCase();
        var scope = a.admin_office_ids;
        /* No stored admin scope on any user on 181 (measured by the c2 lane,
           21 Sep), so an ADMIN with nothing stored is company-wide, which is
           today's truth rather than a new grant. */
        if (scope === undefined || scope === null || scope === "") scope = role === "ADMIN" ? "ALL" : [];
        return {
            uuid: str(a.uuid),
            company_uuid: str(a.company_uuid),
            extension: str(a.extension),
            site_uuid: str(a.site_uuid),
            db_name: str(a.db_name),
            is_account_owner: a.is_account_owner === true || a.is_owner === true,
            is_admin: role === "ADMIN" || a.is_admin === true,
            admin_office_ids: scope,
        };
    },

    /**
     * The tenant schema for this caller's company. "" when it cannot be read,
     * which every caller below turns into a closed failure rather than an open
     * one. Never interpolated without SAFE_DB.
     */
    dbNameFor: function (request, auth) {
        var req = request || {};
        if (req[DB_CACHE_KEY] !== undefined) return Promise.resolve(req[DB_CACHE_KEY]);
        var axes = VoicemailScopeService.axesOf(auth || req.auth);
        if (axes.db_name && SAFE_DB.test(axes.db_name)) return Promise.resolve(axes.db_name);
        var Company = lazy("../models/Company");
        if (!Company || typeof Company.findOne !== "function" || !axes.company_uuid) return Promise.resolve("");
        return Company.findOne({ where: { uuid: axes.company_uuid }, attributes: ["uuid", "db_name"] })
            .then(function (row) {
                var name = str(row && row.db_name);
                var safe = name && SAFE_DB.test(name) ? name : "";
                try { req[DB_CACHE_KEY] = safe; } catch (error) { /* frozen request */ }
                return safe;
            })
            .catch(function () { return ""; });
    },

    /* ---------------------------------------------------------------- */
    /* Which message a media file is                                     */
    /* ---------------------------------------------------------------- */

    /**
     * `undefined` means the lookup failed, which is NOT the same as "no row".
     * `null` means there is genuinely no such message.
     */
    rowForFile: function (auth, fileName, dbName) {
        var db = str(dbName) || VoicemailScopeService.axesOf(auth).db_name;
        var file = str(fileName);
        if (!db || !SAFE_DB.test(db) || !file) return Promise.resolve(undefined);
        return selectRows(
            "SELECT sipcall_id, extension, forward_type, forward_value, members, vm_target_extension, " +
            "is_voicemail, recording_file, seen_at FROM `" + db + "`.call_history " +
            "WHERE recording_file = :file AND is_voicemail = 1 LIMIT 1",
            { file: file }
        ).then(function (rows) {
            return (rows && rows[0]) || null;
        }).catch(function () { return undefined; });
    },

    rowForCallUuid: function (auth, callUuid, dbName) {
        var db = str(dbName) || VoicemailScopeService.axesOf(auth).db_name;
        var uuid = str(callUuid);
        if (!db || !SAFE_DB.test(db) || !uuid) return Promise.resolve(undefined);
        return selectRows(
            "SELECT sipcall_id, extension, forward_type, forward_value, members, vm_target_extension, " +
            "is_voicemail, recording_file, seen_at FROM `" + db + "`.call_history " +
            "WHERE sipcall_id = :uuid LIMIT 1",
            { uuid: uuid }
        ).then(function (rows) {
            return (rows && rows[0]) || null;
        }).catch(function () { return undefined; });
    },

    /* ---------------------------------------------------------------- */
    /* Whose mailbox that extension is                                   */
    /* ---------------------------------------------------------------- */

    /**
     * A person's mailbox, a group's, or unresolved. Two lookups, both scoped to
     * the caller's own company, and the group one wins only when no person owns
     * the extension - a person and a department cannot share one.
     */
    mailboxFor: function (auth, extension, dbName) {
        var axes = VoicemailScopeService.axesOf(auth);
        var ext = str(extension);
        if (!ext || !SAFE_EXTENSION.test(ext) || !axes.company_uuid) {
            return Promise.resolve({ unresolved: true, extension: ext });
        }
        var db = str(dbName) || axes.db_name;
        return selectRows(
            "SELECT uuid, site_uuid, settings FROM users WHERE company_uuid = :company AND extension = :ext LIMIT 1",
            { company: axes.company_uuid, ext: ext }
        ).then(function (rows) {
            var person = rows && rows[0];
            if (person) {
                return {
                    unresolved: false,
                    kind: "person",
                    extension: ext,
                    owner_uuid: str(person.uuid),
                    site_uuid: str(person.site_uuid),
                    group_id: null,
                    listeners: listenersFrom(person.settings),
                };
            }
            if (!db || !SAFE_DB.test(db)) return { unresolved: true, extension: ext };
            return selectRows(
                "SELECT uuid, site, name, forward_call_actions FROM `" + db + "`.ring_groups WHERE extension = :ext LIMIT 1",
                { ext: ext }
            ).then(function (groupRows) {
                var group = groupRows && groupRows[0];
                if (!group) {
                    /* An extension nobody owns. A number with a mailbox and no
                       person behind it is a GROUP mailbox by the specification's
                       definition, and it is treated as one - which means the
                       listen grant plus reach, not "anybody in the company". */
                    return { unresolved: false, kind: "group", extension: ext, owner_uuid: "", site_uuid: "", group_id: "", listeners: [] };
                }
                return {
                    unresolved: false,
                    kind: "group",
                    extension: ext,
                    owner_uuid: "",
                    site_uuid: str(group.site),
                    group_id: str(group.uuid),
                    listeners: listenersFrom(group.forward_call_actions),
                };
            }).catch(function () { return { unresolved: true, extension: ext }; });
        }).catch(function () { return { unresolved: true, extension: ext }; });
    },

    /* ---------------------------------------------------------------- */
    /* Which mailboxes this caller's MEMBERSHIP covers                   */
    /* ---------------------------------------------------------------- */

    /**
     * The groups this caller belongs to or manages, and those groups' mailbox
     * extensions. Resolved from `ring_groups.members` / `.manager`, never from
     * the request. `{ unresolved: true }` when the lookup is unavailable.
     */
    reachOf: function (auth, dbName) {
        var axes = VoicemailScopeService.axesOf(auth);
        var db = str(dbName) || axes.db_name;
        if (!db || !SAFE_DB.test(db) || !axes.uuid) return Promise.resolve({ unresolved: true, groups: [], mailboxes: [] });
        var ext = axes.extension;
        return selectRows(
            "SELECT uuid, extension, members, manager FROM `" + db + "`.ring_groups",
            {}
        ).then(function (rows) {
            var groups = [], mailboxes = [];
            var list = Array.isArray(rows) ? rows : [];
            for (var i = 0; i < list.length; i += 1) {
                var row = list[i];
                if (!VoicemailScopeService.rowNamesCaller(row, axes.uuid, ext)) continue;
                var id = str(row.uuid);
                if (id && groups.indexOf(id) === -1) groups.push(id);
                var boxExt = str(row.extension);
                if (boxExt && mailboxes.indexOf(boxExt) === -1) mailboxes.push(boxExt);
            }
            return { unresolved: false, groups: groups, mailboxes: mailboxes };
        }).catch(function () { return { unresolved: true, groups: [], mailboxes: [] }; });
    },

    /* `members` and `manager` are stored as a comma list, a JSON array of
       strings, or a JSON array of objects, depending on which screen wrote them.
       All three are read; a shape nobody recognises contributes nothing. */
    rowNamesCaller: function (row, uuid, extension) {
        var fields = [(row || {}).members, (row || {}).manager];
        for (var f = 0; f < fields.length; f += 1) {
            var value = fields[f];
            if (!value) continue;
            var items = [];
            var parsed = parseJson(value);
            if (Array.isArray(parsed)) items = parsed;
            else items = str(value).split(",");
            for (var i = 0; i < items.length; i += 1) {
                var item = items[i];
                var one = item && typeof item === "object" ? str(item.uuid || item.value || item.extension) : str(item);
                if (!one) continue;
                if (uuid && one === uuid) return true;
                if (extension && one === extension) return true;
            }
        }
        return false;
    },

    /* ---------------------------------------------------------------- */
    /* What the role tree answered                                       */
    /* ---------------------------------------------------------------- */

    /**
     * Both spellings of each key are asked, and either answering yes is the
     * grant. A tree that cannot be resolved returns every grant FALSE - which
     * refuses rather than opens, and which the guard reports before it enforces.
     */
    grantsOf: function (auth) {
        var scope = lazy("../helpers/voicemailScope");
        var service = lazy("../services/PermissionTreeService");
        if (!scope || !service || typeof service.decide !== "function") {
            return Promise.resolve({ listen: false, configure: false, delete: false, unresolved: true });
        }
        var ask = function (keys) {
            var attempts = keys.map(function (key) {
                return service.decide(auth, key, {})
                    .then(function (answer) { return !!(answer && answer.decision && answer.decision.ok); })
                    .catch(function () { return null; });
            });
            return Promise.all(attempts).then(function (answers) {
                for (var i = 0; i < answers.length; i += 1) { if (answers[i] === true) return true; }
                return false;
            });
        };
        return Promise.all([ask(scope.LISTEN_KEYS), ask(scope.CONFIGURE_KEYS), ask(scope.DELETE_KEYS)])
            .then(function (answers) {
                return { listen: answers[0], configure: answers[1], delete: answers[2], unresolved: false };
            })
            .catch(function () { return { listen: false, configure: false, delete: false, unresolved: true }; });
    },

    /* ---------------------------------------------------------------- */
    /* Is this message under a legal hold                                */
    /* ---------------------------------------------------------------- */

    /**
     * C10's two sources, and C10's fail-closed rule: a table that has never been
     * created contributes NO hold; a query that fails for any other reason IS a
     * hold, because deleting something under a hold is the one mistake this must
     * not make.
     */
    holdFor: function (auth, mailboxExtension) {
        var axes = VoicemailScopeService.axesOf(auth);
        if (!axes.company_uuid) return Promise.resolve({ held: true, name: "company could not be read" });
        var ext = str(mailboxExtension);

        var company = selectRows(
            "SELECT COUNT(*) AS n FROM retention_policies WHERE company_uuid = :company AND legal_hold = 1 AND data_type IN ('voicemail','all')",
            { company: axes.company_uuid }
        ).then(function (rows) {
            return Number((rows && rows[0] && rows[0].n) || 0) > 0 ? { held: true, name: "the whole company" } : null;
        }).catch(function (error) {
            if (missingTable(error)) return null;
            return { held: true, name: "could not be checked" };
        });

        var mailbox = !ext ? Promise.resolve(null) : selectRows(
            "SELECT reason FROM voicemail_legal_holds WHERE company_uuid = :company AND mailbox_extension = :ext AND released_at IS NULL LIMIT 1",
            { company: axes.company_uuid, ext: ext }
        ).then(function (rows) {
            var row = rows && rows[0];
            return row ? { held: true, name: str(row.reason) || ("mailbox " + ext) } : null;
        }).catch(function (error) {
            if (missingTable(error)) return null;
            return { held: true, name: "could not be checked" };
        });

        return Promise.all([company, mailbox]).then(function (both) {
            return both[0] || both[1] || { held: false, name: "" };
        });
    },

    /* ---------------------------------------------------------------- */
    /* One request, one answer                                           */
    /* ---------------------------------------------------------------- */

    /**
     * `locator` is { file } or { call_uuid } or { extension }. Play and download
     * on one request ask twice; the cache means one round of queries.
     */
    contextFor: function (request, locator, options) {
        var req = request || {};
        var want = locator || {};
        var cacheKey = CACHE_KEY + ":" + str(want.file) + ":" + str(want.call_uuid) + ":" + str(want.extension);
        if (req[cacheKey]) return Promise.resolve(req[cacheKey]);

        var auth = req.auth;
        return VoicemailScopeService.dbNameFor(req, auth).then(function (db) {
            /* No schema name means no row lookup is possible. That is a closed
               failure, not an open one. */
            if (!db && (want.file || want.call_uuid)) return { fatal: "db_name_unresolved" };
            var rowPromise;
            if (want.file) rowPromise = VoicemailScopeService.rowForFile(auth, want.file, db);
            else if (want.call_uuid) rowPromise = VoicemailScopeService.rowForCallUuid(auth, want.call_uuid, db);
            else rowPromise = Promise.resolve(null);
            return rowPromise.then(function (row) { return VoicemailScopeService.assemble(req, auth, db, want, row, options); });
        });
    },

    assemble: function (req, auth, db, want, row, options) {
        var scope = lazy("../helpers/voicemailScope");
        var extension = str(want.extension);
        var rowFound = true;
        if (want.file || want.call_uuid) {
            if (row === undefined) return { fatal: "row_lookup_failed" };
            if (row === null) rowFound = false;
        }
        if (row && scope) {
            var bound = scope.mailboxExtensionOfRow(row);
            extension = bound.unresolved ? "" : bound.extension;
        }

        var needHold = (options || {}).hold === true;
        var cacheKey = CACHE_KEY + ":" + str(want.file) + ":" + str(want.call_uuid) + ":" + str(want.extension);
        return Promise.all([
            extension ? VoicemailScopeService.mailboxFor(auth, extension, db) : Promise.resolve({ unresolved: true, extension: "" }),
            VoicemailScopeService.reachOf(auth, db),
            VoicemailScopeService.grantsOf(auth),
            needHold ? VoicemailScopeService.holdFor(auth, extension) : Promise.resolve({ held: false, name: "" }),
        ]).then(function (parts) {
            var context = {
                caller: VoicemailScopeService.axesOf(auth),
                row: row === undefined ? null : row,
                rowFound: rowFound,
                mailbox: parts[0],
                reach: parts[1],
                grant: parts[2],
                hold: parts[3],
            };
            try { req[cacheKey] = context; } catch (error) { /* frozen request */ }
            return context;
        });
    },
};

exports.VoicemailScopeService = VoicemailScopeService;
exports.default = VoicemailScopeService;
