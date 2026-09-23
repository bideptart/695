#!/usr/bin/env python3
"""C2 follow-up - stop paying for the queue-reach lookup on every call-list request.

DRY RUN BY DEFAULT. Pass --apply to write, --rollback to undo.

WHAT IT CHANGES, on the compiled dist and nothing else:

  services/RecordingScopeService.js  EDIT  two caches that hold the IN-FLIGHT
                                           PROMISE rather than the value, so a
                                           cold key is looked up ONCE however
                                           many requests arrive together

WHY. `services/TenantApiService.js` carries the recording-scope marker, and awaits
`RecordingScopeService.listenReachOf(user)` before EVERY proxied call to
report/call-list, report/phone-call-list, report/local-call-list,
report/call-history, report/history and report/recording-row. That is
`queuesOf` + `watchableQueuesOf` - two MongoDB round trips - per request.
`report/phone-call-list` alone was 20,581 requests on 181 on 21 Sep 2026.

The two caches already in this file store the resolved VALUE, so N requests
that arrive on a cold key each issue their own query. Storing the promise
instead means the first one issues the query and the rest await it.

FAIL-OPEN. An unresolved reach is never cached: the entry is dropped the moment
it resolves that way, so the next request tries again. That is exactly today's
behaviour on a lookup error, which in report mode is a log line and nothing
else.

THE POSITION THIS IS PINNED TO. 104.194.8.181, read-only, 22 Sep 2026 12:0x UTC:

  services/RecordingScopeService.js  62cc05ee5fd90425ae06f5c4ad9623ff  09:25:34
  services/TenantApiService.js       2d75e283ee9b70df839b0b2c48a0f8d9  10:49:45

The TenantApiService.js position matters and is CHECKED, not assumed: that file
carries BOTH the recording-scope marker and the 10:49 internal-auth edit (the
two names are in CALLER_MARKERS_READ_ONLY below, which is the only place this
patcher spells them, because it does not write either of them). Those bytes are
on disk and are NOT in the running process - pm2 reports
default-api created at 2026-09-22T09:36:16, which is before 10:49. This patcher
therefore refuses if TenantApiService.js is not at that md5, because a caller it
was not written for is a caller whose cost it has not measured. It does not
write that file.

TWO-PHASE ROLLBACK:
  phase 1  MCM_REACH_CACHE_MS=0 in the environment, restart. Touches NO file.
           The lookup goes back to once per request immediately.
  phase 2  rollback-default-api-reach-cache.sh, or --rollback here. Restores
           the file from its own backup after verifying the backup's md5.
"""

import argparse
import hashlib
import os
import shutil
import sys
import time

MARKER = "MCM_REACH_CACHE_V1"

DEFAULT_ROOT = "/var/www/prod/default-api/dist"

SERVICE = "services/RecordingScopeService.js"
CALLER = "services/TenantApiService.js"

# md5 read from 104.194.8.181 on 22 Sep 2026. SERVICE is what this patcher
# rewrites; CALLER is only read, to prove the position this cost was measured at.
EXPECTED = {
    SERVICE: "62cc05ee5fd90425ae06f5c4ad9623ff",
    CALLER: "2d75e283ee9b70df839b0b2c48a0f8d9",
}

# The caller's own markers, READ and never written by this patcher, so a
# TenantApiService.js at the right md5 but without the hot path is still refused
# rather than silently accepted.
CALLER_MARKERS_READ_ONLY = ("MCM_RECORDING_SCOPE_V1", "MCM_TENANT_CLIENT_AUTH_V1")

# ------------------------------------------------------------------ edit 1
# The db-name cache keeps its value semantics; an in-flight map is added beside
# it so concurrent misses share one Company.findOne.
CACHE_DECL_ANCHOR = '''var DB_NAME_CACHE = Object.create(null);
var DB_NAME_COMPLAINED = Object.create(null);
'''

CACHE_DECL_NEW = CACHE_DECL_ANCHOR + '''/*''' + MARKER + '''*/
/* The lookup in flight for a company, so N concurrent misses cost ONE query.
   Cleared the moment it settles, so a transient failure is never pinned. */
var DB_NAME_INFLIGHT = Object.create(null);

/* How long a resolved reach may be reused, in milliseconds. 0 turns the reach
   cache off without touching a file - that is phase 1 of the rollback. */
function mcmReachTtlMs() {
    var raw = process.env.MCM_REACH_CACHE_MS;
    if (raw === undefined || raw === null || String(raw).trim() === "") return 45000;
    var ms = Number(raw);
    if (!isFinite(ms) || ms < 0) return 45000;
    return ms > 300000 ? 300000 : ms;
}

/* Keyed by company and person together: a reach is never shared across either. */
var REACH_CACHE = new Map();
var REACH_CACHE_MAX = 2000;

function mcmReachKey(companyUuid, userUuid) {
    return String(companyUuid) + "\\u0000" + String(userUuid);
}

function mcmReachSweep(now) {
    if (REACH_CACHE.size <= REACH_CACHE_MAX) return;
    var ttl = mcmReachTtlMs();
    REACH_CACHE.forEach(function (entry, key) {
        if (now - entry.at >= ttl) REACH_CACHE.delete(key);
    });
    /* Still over after the sweep: drop everything. An empty cache costs
       lookups, which is today's behaviour, and never a wrong answer. */
    if (REACH_CACHE.size > REACH_CACHE_MAX) REACH_CACHE.clear();
}
'''

# ------------------------------------------------------------------ edit 2
DB_LOOKUP_ANCHOR = '''    return Promise.resolve(Company.findOne({ where: { uuid: company }, attributes: ["uuid", "db_name"] }))
'''

DB_LOOKUP_NEW = '''    /*''' + MARKER + '''*/ if (DB_NAME_INFLIGHT[company]) return DB_NAME_INFLIGHT[company];
    var mcmDbLookup = Promise.resolve(Company.findOne({ where: { uuid: company }, attributes: ["uuid", "db_name"] }))
'''

# ------------------------------------------------------------------ edit 3
DB_TAIL_ANCHOR = '''            /* Not cached: a transient database error must not pin this company
               to "refuse everybody" for the life of the process. */
            return "";
        });
}
'''

DB_TAIL_NEW = '''            /* Not cached: a transient database error must not pin this company
               to "refuse everybody" for the life of the process. */
            return "";
        });
    /*''' + MARKER + '''*/
    DB_NAME_INFLIGHT[company] = mcmDbLookup;
    mcmDbLookup.then(
        function () { delete DB_NAME_INFLIGHT[company]; },
        function () { delete DB_NAME_INFLIGHT[company]; }
    );
    return mcmDbLookup;
}
'''

# ------------------------------------------------------------------ edit 4
REACH_ANCHOR = '''    listenReachOf: function (auth) {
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
'''

REACH_NEW = '''    listenReachOf: function (auth) {
        var axes = RecordingScopeService.axesOf(auth);
        if (!axes.company_uuid || !axes.uuid) return Promise.resolve({ unresolved: true, queues: [] });
        /*''' + MARKER + '''*/
        /* The recording-scope splice in TenantApiService.js awaits this before
           every call-list request. Without the cache that is two Mongo round
           trips per request; with it, one per person per TTL window however many
           arrive together, because what is stored is the PROMISE, not the answer. */
        var ttl = mcmReachTtlMs();
        if (ttl <= 0) return RecordingScopeService.resolveReachOf(axes);
        var key = mcmReachKey(axes.company_uuid, axes.uuid);
        var now = Date.now();
        var hit = REACH_CACHE.get(key);
        if (hit && now - hit.at < ttl) return hit.promise;
        var pending = RecordingScopeService.resolveReachOf(axes);
        REACH_CACHE.set(key, { at: now, promise: pending });
        mcmReachSweep(now);
        /* An unresolved reach is a failure, and a failure is never cached: drop
           the entry so the next request asks again. Same for a rejection, which
           resolveReachOf does not produce today but might if it is ever edited. */
        pending.then(
            function (reach) { if (!reach || reach.unresolved) { if (REACH_CACHE.get(key) && REACH_CACHE.get(key).promise === pending) REACH_CACHE.delete(key); } },
            function () { if (REACH_CACHE.get(key) && REACH_CACHE.get(key).promise === pending) REACH_CACHE.delete(key); }
        );
        return pending;
    },

    /* The uncached lookup, exactly as it was before the cache was added. */
    resolveReachOf: function (axes) {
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

    /* Membership changed for one person: forget them now rather than in TTL.
       Nothing on 181 calls this yet - the membership writes live in another
       lane's files and one builder owns a file. The TTL is what bounds
       staleness today; this is the cheap hook for whoever owns that write. */
    invalidateReach: function (companyUuid, userUuid) {
        return REACH_CACHE.delete(mcmReachKey(companyUuid, userUuid));
    },

    /* A whole contact centre changed: forget every person in that company. */
    invalidateCompanyReach: function (companyUuid) {
        var prefix = String(companyUuid) + "\\u0000";
        var dropped = 0;
        REACH_CACHE.forEach(function (entry, key) {
            if (key.indexOf(prefix) === 0) { REACH_CACHE.delete(key); dropped += 1; }
        });
        return dropped;
    },

    /* Exposed so a harness can prove the cache is the thing being measured. */
    reachCacheSize: function () { return REACH_CACHE.size; },
    clearReachCache: function () { REACH_CACHE.clear(); },
'''

EDITS = (
    (CACHE_DECL_ANCHOR, CACHE_DECL_NEW, "in-flight map and the reach cache"),
    (DB_LOOKUP_ANCHOR, DB_LOOKUP_NEW, "db-name lookup shared between concurrent misses"),
    (DB_TAIL_ANCHOR, DB_TAIL_NEW, "db-name in-flight entry cleared when it settles"),
    (REACH_ANCHOR, REACH_NEW, "listenReachOf caches the in-flight promise"),
)


def md5(path):
    with open(path, "rb") as handle:
        return hashlib.md5(handle.read()).hexdigest()


def read(path):
    with open(path, "r", encoding="utf-8") as handle:
        return handle.read()


def write(path, text):
    with open(path, "w", encoding="utf-8") as handle:
        handle.write(text)


def check_caller(root, log):
    """Read-only: prove the hot path this cost was measured on is the one here."""
    path = os.path.join(root, CALLER)
    if not os.path.exists(path):
        log("  REFUSED %s: not present, so the hot path cannot be confirmed" % CALLER)
        return False
    digest = md5(path)
    if digest != EXPECTED[CALLER]:
        log("  REFUSED %s: md5 %s is not the pinned position %s - re-measure before patching"
            % (CALLER, digest, EXPECTED[CALLER]))
        return False
    text = read(path)
    for marker in CALLER_MARKERS_READ_ONLY:
        if marker not in text:
            log("  REFUSED %s: does not carry %s" % (CALLER, marker))
            return False
    log("  checked %s: %s, carries %s (read only, never written by this patcher)"
        % (CALLER, digest, " + ".join(CALLER_MARKERS_READ_ONLY)))
    return True


def backup(path, stamp, apply_it, log):
    target = "%s.bak-reachcache-%s" % (path, stamp)
    log("    backup -> %s" % os.path.basename(target))
    if apply_it:
        shutil.copy2(path, target)
    return target


def patch_service(root, stamp, apply_it, log):
    path = os.path.join(root, SERVICE)
    if not os.path.exists(path):
        log("  REFUSED %s: not present" % SERVICE)
        return False
    text = read(path)
    if MARKER in text:
        log("  already patched %s (idempotent, nothing to do)" % SERVICE)
        return True
    digest = md5(path)
    if digest != EXPECTED[SERVICE]:
        log("  REFUSED %s: md5 %s is not the file this patcher was written for (%s)"
            % (SERVICE, digest, EXPECTED[SERVICE]))
        return False
    for anchor, _, what in EDITS:
        if text.count(anchor) != 1:
            log("  REFUSED %s: the anchor for '%s' appears %d times, wanted 1"
                % (SERVICE, what, text.count(anchor)))
            return False
    new = text
    for anchor, replacement, _ in EDITS:
        new = new.replace(anchor, replacement)
    backup(path, stamp, apply_it, log)
    for _, _, what in EDITS:
        log("  %s %s: %s" % ("PATCH" if apply_it else "would patch", SERVICE, what))
    if apply_it:
        write(path, new)
        log("  produced md5 %s" % md5(path))
    return True


def rollback(root, log):
    """Phase 2. Phase 1 is MCM_REACH_CACHE_MS=0 and touches no file at all."""
    log("  phase 1 (no file): set MCM_REACH_CACHE_MS=0 and restart - the lookup")
    log("          goes back to once per request without restoring anything.")
    path = os.path.join(root, SERVICE)
    if not os.path.exists(path):
        log("  skip %s: not present" % SERVICE)
        return True
    if MARKER not in read(path):
        log("  skip %s: does not carry %s" % (SERVICE, MARKER))
        return True
    folder = os.path.dirname(path)
    base = os.path.basename(path)
    backups = sorted(n for n in os.listdir(folder) if n.startswith(base + ".bak-reachcache-"))
    if not backups:
        log("  REFUSED %s: no .bak-reachcache-* backup to restore" % SERVICE)
        return False
    newest = os.path.join(folder, backups[-1])
    if md5(newest) != EXPECTED[SERVICE]:
        log("  REFUSED %s: backup md5 %s is not the expected original %s"
            % (SERVICE, md5(newest), EXPECTED[SERVICE]))
        return False
    shutil.copy2(newest, path)
    log("  restored %s from %s (now %s)" % (SERVICE, backups[-1], md5(path)))
    return True


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", default=DEFAULT_ROOT, help="the default-api dist directory")
    parser.add_argument("--apply", action="store_true", help="write (default is a dry run)")
    parser.add_argument("--rollback", action="store_true", help="undo a previous --apply")
    args = parser.parse_args()

    stamp = time.strftime("%Y%m%d-%H%M%S")

    def log(message):
        print(message)

    log("default-api queue-reach cache · root %s" % args.root)
    if not os.path.isdir(args.root):
        log("REFUSED: %s is not a directory" % args.root)
        return 2

    if args.rollback:
        log("ROLLBACK")
        return 0 if rollback(args.root, log) else 1

    if not args.apply:
        log("DRY RUN - nothing will be written. Pass --apply to write.")

    # The caller check GATES the edit. A refusal here must leave the file alone,
    # not report a refusal beside a file it patched anyway.
    if not check_caller(args.root, log):
        log("result: REFUSED - nothing was written")
        return 1
    ok = patch_service(args.root, stamp, args.apply, log)

    log("result: %s" % ("ok" if ok else "REFUSED - nothing was written"))
    return 0 if ok else 1


if __name__ == "__main__":
    sys.exit(main())
