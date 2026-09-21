#!/usr/bin/env python3
"""SVC-BIND-1 - stop tenant-api listening on every network interface.

THE HOLE

`/var/www/prod/tenant-api/dist/app.js`:

    listen() {
        this.app.listen(this.port, () => {
            return console.log(`Express is listening at http://localhost:${this.port}`);
        });
    }

`app.listen(port, cb)` with no host argument binds the wildcard address, so
tenant-api answers on `*:3001` - every interface, including the public one.
The log line says "localhost" and is simply wrong about what it did.

That matters because tenant-api has NO authentication.
`dist/middlewares/TenantAuthMiddleware.js` reads `x-db-name`, `x-user-uuid`,
`x-user-company_uuid` and `x-user-role`, checks only that they are PRESENT, and
calls next(). 114 of its 116 routes sit behind exactly that. Anything that can
open a TCP connection to port 3001 is whichever user and whichever role it says
it is, on whichever tenant database it names - on write paths, not just reads.

Today the only thing standing between that and the internet is one iptables
chain, MCM-APP-PORTS, which DROPs new connections to 3001 from everywhere
except 127.0.0.0/8, 104.194.8.181/32, 172.16.0.0/12 and `lo`. So the door is
shut to the internet and open to: any process on the box, and any Docker
container on the bridge networks - which today includes two third-party
containers this product does not own.

This patch is CONTAINMENT, not the fix. It removes the interface. The
authentication hole itself is closed by patch_tenant_internal_auth.py, which
must be deployed with its default-api counterpart and in the right order.

WHY TWO LISTENERS AND NOT ONE

Both callers dial `http://localhost:${TENANT_PORT}`, never an IP literal:

    default-api  dist/services/TenantApiService.js        (2 methods)
                 dist/services/admin/TenantApiService.js
                 dist/helpers/tenantHelper.js
    campaign-api dist/src/index.js  DirectTenantApiService

On 181, `localhost` resolves to `::1` FIRST:

    /etc/hosts       127.0.0.1 localhost   /   ::1 localhost
    node -e dns.lookup("localhost",{all:true})
                     -> [{"address":"::1","family":6},{"address":"127.0.0.1","family":4}]

and that is not theoretical - contact-api, the one service on this box that logs
its peer address, recorded 3,867 requests on 19 Sep 2026 and every single one
arrived from `"ip":"::1"`. Binding IPv4 loopback alone would put every
tenant-api call through a failed IPv6 connect first, relying on Node's
autoSelectFamily fallback to recover. So this patch binds BOTH loopback
addresses - the same shape the picker on 127.0.0.1:9006 / [::1]:9006 already
runs in production on this box.

WHAT WOULD BREAK, AND THE EVIDENCE THAT IT WILL NOT

tenant-api logs the Host header of every request it serves. Nothing sits in
front of it - no nginx vhost proxies port 3001 - so that header IS the address
the caller dialled:

    requests-2026-09-17.log   0 non-loopback   (whole file)
    requests-2026-09-18.log   0 non-loopback   (whole file)   21,170 localhost:3001
    requests-2026-09-19.log   0 non-loopback   (whole file)   79,328 localhost:3001
    requests-2026-09-20.log   7 non-loopback   -- all 7 are the security sweep
                                                  itself, 05:40-05:42 UTC, and
                                                  one of them is the deliberate
                                                  404 control /zzz-no-such-route

Control for that search: the same grep finds 79,328 `localhost:3001` on 19 Sep,
so it discriminates.

USAGE

    python3 patch_tenant_bind_loopback.py         <path to dist/app.js>   # dry run. THE DEFAULT.
    python3 patch_tenant_bind_loopback.py --apply <path to dist/app.js>   # the only form that writes

`--check` is accepted and means the same as the default: nothing is written.

Idempotent: marker checked first, anchor asserted exactly once, a second run
prints ALREADY APPLIED with an unchanged md5. Backs up in the same operation
that rewrites. Reloading is a separate, explicit step - see the shell wrapper.

REVERSIBLE WITHOUT THE BACKUP TOO: setting APP_BIND_HOSTS=0.0.0.0 in
/var/www/prod/tenant-api/.env restores the old behaviour without touching code.
"""

import hashlib
import pathlib
import shutil
import sys
import time

MARKER = "MCM_TENANT_BIND_LOOPBACK_V1"

ANCHOR = """    listen() {
        this.app.listen(this.port, () => {
            return console.log(`Express is listening at http://localhost:${this.port}`);
        });
    }
"""

REPLACEMENT = """    listen() {
        /*%s*/
        /* SVC-BIND-1: bind the loopback addresses explicitly instead of the
           wildcard. tenant-api has no token authentication - presence of a few
           headers is the whole gate - so it must not be reachable from any
           interface a container or another host can address.

           BOTH loopback families on purpose: every caller dials
           http://localhost:3001, and on this box `localhost` resolves to ::1
           first (contact-api's peer log: 3,867 of 3,867 requests from ::1 on
           19 Sep). The picker on :9006 already runs this same dual-loopback
           shape in production here.

           APP_BIND_HOSTS overrides it without a code change; unset means
           loopback only, which is the safe default. */
        const mcmBindRaw = process.env.APP_BIND_HOSTS;
        const mcmHosts = String(mcmBindRaw === undefined || mcmBindRaw === null ? "127.0.0.1,::1" : mcmBindRaw)
            .split(",")
            .map((h) => h.trim())
            .filter((h) => h.length > 0);
        if (mcmHosts.length === 0) {
            mcmHosts.push("127.0.0.1");
        }
        mcmHosts.forEach((host) => {
            const server = this.app.listen(this.port, host, () => {
                return console.log(`Express is listening at http://${host}:${this.port}`);
            });
            /* A missing IPv6 stack must not take the service down; a failed
               IPv4 bind must, because then nothing is listening at all. */
            server.on("error", (err) => {
                console.error(`tenant-api: could not bind ${host}:${this.port} - ${(err && err.message) || err}`);
                if (host === "127.0.0.1") {
                    process.exit(1);
                }
            });
        });
    }
""" % MARKER

REQUIRED_SYMBOLS = {
    "exports.App": "the class being patched",
    "this.port = process.env.APP_PORT": "the port the listener uses",
    "initRoutes(routes)": "the router wiring, untouched by this patch",
}

# Nothing outside listen() may move.
INVARIANTS = [
    'this.app.use((0, cors_1.default)());',
    'this.app.use(express_1.default.json({ limit: "50mb" }));',
    'this.app.use(Logger_1.default);',
]


def md5(path):
    return hashlib.md5(path.read_bytes()).hexdigest()


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    # Dry run is the DEFAULT. Writing needs --apply; --check is its old
    # spelling and still means the same thing.
    check_only = "--apply" not in sys.argv
    if not args:
        raise SystemExit(
            "usage: patch_tenant_bind_loopback.py [--apply] <dist/app.js>\n"
            "       without --apply this is a dry run and writes nothing"
        )

    path = pathlib.Path(args[0])
    if not path.is_file():
        raise SystemExit("ABORT: no such file: %s" % path)

    source = path.read_text()
    print("file:   %s" % path)
    print("md5:    %s" % md5(path))

    if MARKER in source:
        print("ALREADY APPLIED (marker %s present) - nothing to do" % MARKER)
        print("md5 unchanged: %s" % md5(path))
        return 0

    for symbol, why in REQUIRED_SYMBOLS.items():
        if symbol not in source:
            raise SystemExit("ABORT: %r not found - %s" % (symbol, why))

    n = source.count(ANCHOR)
    if n != 1:
        raise SystemExit(
            "ABORT: expected the wildcard listen() block exactly once, found %d. "
            "The compiled file has drifted - re-read it before patching." % n
        )

    patched = source.replace(ANCHOR, REPLACEMENT, 1)

    if patched == source:
        raise SystemExit("ABORT: replacement produced no change")
    if "this.app.listen(this.port, () =>" in patched:
        raise SystemExit("ABORT: a wildcard listen() survived the replacement")
    if patched.count("this.app.listen(") != 1:
        raise SystemExit("ABORT: expected exactly one listen call after patching, found %d"
                         % patched.count("this.app.listen("))
    for inv in INVARIANTS:
        if source.count(inv) != patched.count(inv):
            raise SystemExit("ABORT: this patch changed middleware wiring (%r); it must not" % inv)

    if check_only:
        print("CHECK ONLY: anchor found exactly once; the patch fits. Nothing written.")
        print("            after patching, tenant-api would bind 127.0.0.1 and ::1 on port APP_PORT.")
        return 0

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = path.with_name(path.name + ".bak-bindloopback-" + stamp)
    shutil.copy2(str(path), str(backup))
    path.write_text(patched)
    print("backup: %s" % backup)
    print("PATCHED. new md5: %s" % md5(path))
    print("Next: node --check %s   then RESTART (deploy step, owner approval)." % path)
    print("NOTE: a bind address only changes when the process restarts. A patched")
    print("      file with an unrestarted process is still on *:3001.")
    return 0


if __name__ == "__main__":
    sys.exit(main())
