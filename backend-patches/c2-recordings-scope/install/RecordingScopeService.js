"use strict";
/* MCM_RECORDING_SCOPE_V1 - the two lookups the recording guard needs, both
   resolved on the server: which contact centres this caller may LISTEN to, and
   which call row a media file belongs to. Nothing here reads a queue list, an
   extension or a company from the request body. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.RecordingScopeService = void 0;

var str = function (v) { return String(v === null || v === undefined ? "" : v).trim(); };

/* Lazy, because c1-role-model's QueueDutyScopeService ships in a separate step
   and a module-load throw takes the whole API down. Absent means UNRESOLVED,
   which fails closed rather than reading as "reaches nothing". */
function queueService() {
    try {
        var mod = require("../services/QueueDutyScopeService");
        return (mod && mod.default) || mod || null;
    } catch (error) {
        return null;
    }
}

function tenantService() {
    try {
        return require("../services/TenantApiService").TenantApiService || null;
    } catch (error) {
        return null;
    }
}

function companyModel() {
    try {
        var mod = require("../models/Company");
        return (mod && mod.default) || mod || null;
    } catch (error) {
        return null;
    }
}

/* WHICH TENANT SCHEMA THIS CALLER'S CALLS LIVE IN.

   Measured on 104.194.8.181, 21 Sep 2026, read-only: middlewares/
   AuthMiddleware.js:223 merges the whole company row into req.auth and then
   deletes req.auth.company, and :224 dereferences response.company.db_name
   with NO optional chaining - it would throw on every authenticated request if
   the column were absent. companies: 83 rows, 0 with a blank db_name (positive
   control: 83 with one). So for a signed-in person auth.db_name IS set.

   It is NOT set on the guest/aiBot branch (AuthMiddleware.js:238 builds
   req.auth from the decoded token alone), and controllers/Media/
   MediaController.js:395 and controllers/Tenant/TenantController.js:51 both
   look it up from the Company row rather than trusting the field. This follows
   them: a guard that resolves "" refuses the attack AND the control alike, and
   a guard that refuses everybody is indistinguishable from one that works.

   Cached per company. A genuine lookup error resolves to "" - which fails
   closed - and is logged ONCE per company rather than on every request. */
var DB_NAME_CACHE = Object.create(null);
var DB_NAME_COMPLAINED = Object.create(null);

function resolveDbName(auth) {
    var a = auth || {};
    var named = str(a.db_name);
    if (named) return Promise.resolve(named);
    var company = str(a.company_uuid);
    if (!company) return Promise.resolve("");
    if (DB_NAME_CACHE[company] !== undefined) return Promise.resolve(DB_NAME_CACHE[company]);
    var Company = companyModel();
    if (!Company || typeof Company.findOne !== "function") {
        if (!DB_NAME_COMPLAINED[company]) {
            DB_NAME_COMPLAINED[company] = true;
            console.error("recordingScope: no Company model to resolve the tenant database for " + company + "; every check for this company will fail closed");
        }
        return Promise.resolve("");
    }
    return Promise.resolve(Company.findOne({ where: { uuid: company }, attributes: ["uuid", "db_name"] }))
        .then(function (row) {
            var found = str(row && (row.db_name !== undefined ? row.db_name : (row.dataValues || {}).db_name));
            if (found) { DB_NAME_CACHE[company] = found; return found; }
            if (!DB_NAME_COMPLAINED[company]) {
                DB_NAME_COMPLAINED[company] = true;
                console.error("recordingScope: company " + company + " has no db_name, so no call row can be read for it; every check will fail closed");
            }
            return "";
        })
        .catch(function (error) {
            if (!DB_NAME_COMPLAINED[company]) {
                DB_NAME_COMPLAINED[company] = true;
                console.error("recordingScope: could not resolve the tenant database for " + company + ": " + ((error && error.message) || error));
            }
            /* Not cached: a transient database error must not pin this company
               to "refuse everybody" for the life of the process. */
            return "";
        });
}

/* One request, one answer. The guard asks twice on a download. */
var CACHE_KEY = "__mcmRecordingScope";

var RecordingScopeService = {
    /* The caller as the decision module wants them, from req.auth only. */
    axesOf: function (auth) {
        var a = auth || {};
        var role = str(a.roles || a.role).toUpperCase();
        var scope = a.admin_office_ids;
        /* No stored scope on any of 4,189 users (measured 181, 21 Sep), so an
           ADMIN with nothing stored is company-wide, which is today's truth. */
        if (scope === undefined || scope === null || scope === "") scope = role === "ADMIN" ? "ALL" : [];
        return {
            uuid: str(a.uuid),
            company_uuid: str(a.company_uuid),
            extension: str(a.extension),
            is_account_owner: a.is_account_owner === true || a.is_owner === true,
            is_admin: role === "ADMIN" || a.is_admin === true,
            admin_office_ids: scope,
        };
    },

    /**
     * The contact centres this caller may listen to. Resolved from MongoDB
     * membership via c1's QueueDutyScopeService; `{ unresolved: true }` when
     * that lookup is unavailable or throws, so the guard fails closed.
     */
    listenReachOf: function (auth) {
        var axes = RecordingScopeService.axesOf(auth);
        if (!axes.company_uuid || !axes.uuid) return Promise.resolve({ unresolved: true, queues: [] });
        var svc = queueService();
        if (!svc || typeof svc.queuesOf !== "function") return Promise.resolve({ unresolved: true, queues: [] });
        return svc.queuesOf(axes.company_uuid, axes.uuid)
            .then(function (mine) {
                var candidates = Array.isArray(mine) ? mine : [];
                if (!candidates.length) return { unresolved: false, queues: [] };
                if (typeof svc.watchableQueuesOf !== "function") return { unresolved: false, queues: [] };
                return svc.watchableQueuesOf(axes.company_uuid, axes.uuid, candidates)
                    .then(function (watchable) {
                        return { unresolved: false, queues: Array.isArray(watchable) ? watchable : [] };
                    });
            })
            .catch(function () { return { unresolved: true, queues: [] }; });
    },

    /**
     * The call row a media file belongs to, asked of tenant-api because the
     * call rows live in a per-company MySQL schema this service cannot reach.
     * `undefined` means the lookup failed, which is not the same as "no row".
     */
    callRowForFile: function (auth, fileName) {
        return RecordingScopeService.rowByKey(auth, { file_name: str(fileName) });
    },

    /* The SAME row, named by call uuid. The AI recap endpoints name a call. */
    callRowForCall: function (auth, callUuid) {
        return RecordingScopeService.rowByKey(auth, { call_uuid: str(callUuid) });
    },

    /* One transport for both, so the media guard and the recap guard cannot
       end up deciding on rows fetched two different ways. */
    /* Exposed so a harness can prove an ALLOWED control really went through
       this resolution rather than a stub that handed the name over. */
    dbNameOf: resolveDbName,

    rowByKey: function (auth, key) {
        var a = auth || {};
        var value = str(key.file_name || key.call_uuid);
        if (!value) return Promise.resolve(undefined);
        var tenant = tenantService();
        if (!tenant || typeof tenant.callTenantApi !== "function") return Promise.resolve(undefined);
        return resolveDbName(a).then(function (db) {
        if (!db) return undefined;
        return tenant.callTenantApi(db, "report/recording-row", "POST", key, a)
            .then(function (response) {
                var body = (response && response.data) || {};
                var payload = body.data || body;
                if (payload && payload.found === false) return null;
                var row = (payload && payload.row) || null;
                return row || null;
            })
            .catch(function () { return undefined; });
        });
    },

    /* Cached per request so play and download do not ask twice. */
    contextFor: function (request, fileName) {
        return RecordingScopeService.contextBy(request, { file_name: str(fileName) });
    },

    /* The same context, for a request that names a call rather than a file. */
    contextForCall: function (request, callUuid) {
        return RecordingScopeService.contextBy(request, { call_uuid: str(callUuid) });
    },

    contextBy: function (request, key) {
        var req = request || {};
        if (req[CACHE_KEY]) return Promise.resolve(req[CACHE_KEY]);
        return Promise.all([
            RecordingScopeService.listenReachOf(req.auth),
            RecordingScopeService.rowByKey(req.auth, key),
        ]).then(function (both) {
            var context = {
                caller: RecordingScopeService.axesOf(req.auth),
                reach: both[0],
                row: both[1] === undefined ? null : both[1],
                rowUnresolved: both[1] === undefined,
            };
            try { req[CACHE_KEY] = context; } catch (error) { /* frozen request */ }
            return context;
        });
    },
};

exports.RecordingScopeService = RecordingScopeService;
exports.default = RecordingScopeService;
