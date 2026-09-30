#!/usr/bin/env python3
"""Let the router answer dialplan lookups concurrently: a BOUNDED worker pool.

Target: /opt/fs-xml-api-1.2.5/dialplan_service.py (the live FreeSWITCH router)

Why
---
The router is a plain single-threaded `http.server.HTTPServer` with ONE shared
pymysql connection, so FreeSWITCH dialplan lookups are answered one at a time.
Measured on production (10 Sep 2026): one lookup ~0.6 s, ~1.5 lookups/second
sustained; 5 concurrent fine, 10 average ~4 s, 20 start timing out, 60 collapse.
A call needs 1-3 lookups, so a burst of call setups fails at setup.

What NOT to do (measured on a canary, 10 Sep)
---------------------------------------------
A naive `ThreadingHTTPServer` with a connection per thread is WORSE: 60
concurrent lookups spawned 154 threads, each opening its own connection to the
remote MySQL cluster (TCP+TLS handshake per request), and it collapsed with
connection errors. Unbounded threads + per-request connects = a connection storm.

How (this patch)
----------------
1. Keep `HTTPServer`, but hand each accepted request to a FIXED pool of worker
   threads (`concurrent.futures.ThreadPoolExecutor`, `DIALPLAN_WORKERS`, default
   12, env-tunable). Concurrency is bounded; extra requests queue briefly instead
   of failing or spawning threads.
2. The shared `_db_conn` becomes `threading.local()`: each WORKER thread owns one
   long-lived pymysql connection, reused across every request it serves. With N
   workers there are exactly N connections, opened once. The module's own
   db_kwargs docstring states the rule this follows ("a pymysql connection used
   from two threads at once interleaves two result sets") - the MWI watcher
   threads already open their own. `get_db()` keeps its ping/reconnect per
   thread; nothing else references `_db_conn`.
3. Accept backlog raised from the default 5 to 64 so a burst is queued at the
   socket rather than refused.
Module-level caches are plain dict get/set under the GIL (worst case a redundant
recompute); the greeting fetch may double-download identical bytes on a race.

Expected result: throughput ~ N / 0.6 s (12 workers ≈ 20 lookups/s, ~13x
today), no connection storm, and a 60-burst finishing in a few seconds with 0
failures. Prove it on a canary port BEFORE applying to the live service.

Apply / check
-------------
    python3 patch_router_concurrency.py --check [PATH]
    python3 patch_router_concurrency.py [PATH]
Idempotent, asserts each anchor exactly once, backs up, py_compiles.
"""
import io
import os
import py_compile
import shutil
import sys
import time

DEFAULT_TARGET = "/opt/fs-xml-api-1.2.5/dialplan_service.py"

IMPORT_OLD = "from http.server import HTTPServer, BaseHTTPRequestHandler"
IMPORT_NEW = ("from http.server import HTTPServer, BaseHTTPRequestHandler\n"
              "from concurrent.futures import ThreadPoolExecutor")

GLOBAL_OLD = "DB_CONFIG = None\n_db_conn = None\n"
GLOBAL_NEW = ("DB_CONFIG = None\n"
              "# One connection PER WORKER THREAD, opened once and reused; never shared\n"
              "# between threads (see db_kwargs: two threads on one connection interleave\n"
              "# result sets in the middle of a live call's dialplan). The worker pool is\n"
              "# bounded, so this is exactly DIALPLAN_WORKERS connections, not one per call.\n"
              "_db_local = threading.local()\n"
              "DIALPLAN_WORKERS = max(1, int(os.environ.get(\"DIALPLAN_WORKERS\", \"12\")))\n")

GETDB_OLD = '''def get_db():
    global _db_conn
    if _db_conn is not None:
        try:
            _db_conn.ping(reconnect=True)
            return _db_conn
        except Exception:
            _db_conn = None
    _db_conn = pymysql.connect(**db_kwargs())
    return _db_conn'''
GETDB_NEW = '''def get_db():
    """This worker thread's own connection, opened on first use and kept alive."""
    conn = getattr(_db_local, "conn", None)
    if conn is not None:
        try:
            conn.ping(reconnect=True)
            return conn
        except Exception:
            _db_local.conn = None
    conn = pymysql.connect(**db_kwargs())
    _db_local.conn = conn
    return conn'''

SERVER_OLD = "    server = HTTPServer((host, port), DialplanHandler)"
SERVER_NEW = '''    class _DialplanServer(HTTPServer):
        # A FIXED pool of worker threads answers lookups, so simultaneous call
        # setups do not queue behind one another, while the number of threads -
        # and therefore of database connections - stays bounded. Requests beyond
        # the pool wait in the executor's queue for a moment instead of being
        # refused or spawning a thread each (which is what collapsed the canary).
        request_queue_size = 64
        _pool = ThreadPoolExecutor(max_workers=DIALPLAN_WORKERS, thread_name_prefix="dialplan")

        def process_request(self, request, client_address):
            self._pool.submit(self._serve_one, request, client_address)

        def _serve_one(self, request, client_address):
            try:
                self.finish_request(request, client_address)
            except Exception:
                self.handle_error(request, client_address)
            finally:
                self.shutdown_request(request)

    server = _DialplanServer((host, port), DialplanHandler)
    log("info", "dialplan worker pool", workers=DIALPLAN_WORKERS)'''

APPLIED_MARKER = "_db_local = threading.local()"


def main():
    check_only = "--check" in sys.argv
    args = [a for a in sys.argv[1:] if a != "--check"]
    target = args[0] if args else DEFAULT_TARGET
    if not os.path.isfile(target):
        raise SystemExit("ABORT: not found: %s" % target)
    with io.open(target, "r", encoding="utf-8") as fh:
        src = fh.read()
    if APPLIED_MARKER in src:
        print("already applied, no-op")
        return
    for name, anchor in (("http.server import", IMPORT_OLD), ("_db_conn global", GLOBAL_OLD),
                         ("get_db body", GETDB_OLD), ("HTTPServer construction", SERVER_OLD)):
        if src.count(anchor) != 1:
            raise SystemExit("ABORT: expected one %s anchor, found %d" % (name, src.count(anchor)))
    if src.count("_db_conn") != 8:
        raise SystemExit("ABORT: _db_conn referenced %d times, expected 8 (global + get_db only)" % src.count("_db_conn"))
    out = (src.replace(IMPORT_OLD, IMPORT_NEW, 1).replace(GLOBAL_OLD, GLOBAL_NEW, 1)
              .replace(GETDB_OLD, GETDB_NEW, 1).replace(SERVER_OLD, SERVER_NEW, 1))
    if "_db_conn" in out or APPLIED_MARKER not in out or "ThreadPoolExecutor" not in out:
        raise SystemExit("ABORT: result did not contain the expected markers (or a stray _db_conn remains)")
    if check_only:
        print("check ok: all four anchors matched, patch would apply")
        return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-workerpool-%s" % (target, stamp)
    shutil.copy2(target, backup)
    with io.open(target, "w", encoding="utf-8") as fh:
        fh.write(out)
    try:
        py_compile.compile(target, doraise=True)
    except py_compile.PyCompileError as exc:
        shutil.copy2(backup, target)
        raise SystemExit("ABORT: py_compile failed, restored backup:\n%s" % exc)
    print("applied. backup: %s" % backup)
    print("canary-test on a spare port first; then restart fs-xml-api in a 0-call window and re-run the burst.")


if __name__ == "__main__":
    main()
