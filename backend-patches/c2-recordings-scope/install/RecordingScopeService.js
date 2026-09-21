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
        var a = auth || {};
        var db = str(a.db_name);
        var file = str(fileName);
        if (!db || !file) return Promise.resolve(undefined);
        var tenant = tenantService();
        if (!tenant || typeof tenant.callTenantApi !== "function") return Promise.resolve(undefined);
        return tenant.callTenantApi(db, "report/recording-row", "POST", { file_name: file }, a)
            .then(function (response) {
                var body = (response && response.data) || {};
                var payload = body.data || body;
                if (payload && payload.found === false) return null;
                var row = (payload && payload.row) || null;
                return row || null;
            })
            .catch(function () { return undefined; });
    },

    /* Cached per request so play and download do not ask twice. */
    contextFor: function (request, fileName) {
        var req = request || {};
        if (req[CACHE_KEY]) return Promise.resolve(req[CACHE_KEY]);
        return Promise.all([
            RecordingScopeService.listenReachOf(req.auth),
            RecordingScopeService.callRowForFile(req.auth, fileName),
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
