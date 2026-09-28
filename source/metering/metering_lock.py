"""One instance of each script at a time (pack L2, L3, F2).

The timers fire every 10 and 60 seconds. A run that takes longer than its own
interval would otherwise overlap with the next one, and two meters reading the
same watermark at the same moment both believe the same rows are unmetered.

`usage-meter.py` already guards itself with a named MySQL lock
(`get_lock('unified_usage_meter_report')`). That is a good lock and it is left
exactly as it is. It has one gap: it needs the database to be reachable to take
it, so it cannot protect the moment before the connection is made, and it is
released if the connection drops mid-run while the process is still working.

A local `flock` closes that gap and costs nothing. It is held for the life of
the process and released by the kernel even if the process is killed with
SIGKILL, so a meter killed mid-batch never leaves a lock behind for the next
tick to trip over.
"""
import contextlib
import fcntl
import os

LOCK_DIR = os.environ.get("METERING_LOCK_DIR", "/var/lock")


@contextlib.contextmanager
def single_instance(name, on_busy=None):
    """Hold an exclusive lock for this process, or yield False if another has it.

    Never raises for an unwritable lock directory: a machine where /var/lock
    cannot be written should still meter, because the MySQL lock and the
    `insert ignore` keys are what actually make a double run harmless. The
    flock is the cheap first line, not the only one."""
    path = os.path.join(LOCK_DIR, f"{name}.lock")
    handle = None
    try:
        handle = open(path, "w")
    except OSError as exc:
        print(f"  note: no single-instance lock ({exc}); relying on the database lock")
        yield True
        return
    try:
        try:
            fcntl.flock(handle.fileno(), fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            if on_busy:
                print(on_busy)
            yield False
            return
        handle.write(str(os.getpid()))
        handle.flush()
        yield True
    finally:
        with contextlib.suppress(Exception):
            handle.close()
