#!/usr/bin/env python3
"""An audio-quality reading that does not fit its column must not stop every
call record on the platform.

Target: /opt/cdr-ingest.py. Since 9 Sep 2026 19:xx UTC the loader died on
every tick with "Out of range value for column 'jitter_ms'": one record
carried rtp_audio_in_jitter_max_variance = 1666121.13 and the column is
decimal(8,2) (max 999999.99). The loader processes files in order and stops
at the first failure, so no tenant received a call record for 12 hours.

Fix: clamp every quality figure to its column's range before insert
(jitter 999999.99, MOS 9.99, percentages 100). A reading that large is a
measurement artefact anyway; keeping the row matters more than the digit.

    python3 patch_cdr_quality_clamp.py --check [PATH]
    python3 patch_cdr_quality_clamp.py [PATH]
"""
import os, py_compile, shutil, sys, time

DEFAULT_TARGET = "/opt/cdr-ingest.py"
MARKER = "# quality figures clamped to their column ranges"
OLD = '''    return {
        "mos": mos,
        "quality_percentage": as_float(g("rtp_audio_in_quality_percentage")),
        "jitter_ms": as_float(g("rtp_audio_in_jitter_max_variance")),
        "packet_loss_pct": loss,
        "rtp_packets": received or None,
    }
'''
NEW = '''    ''' + MARKER + '''
    def clamp(v, hi):
        if v is None:
            return None
        return hi if v > hi else (0.0 if v < 0 else v)

    return {
        "mos": clamp(mos, 9.99),
        "quality_percentage": clamp(as_float(g("rtp_audio_in_quality_percentage")), 100.0),
        "jitter_ms": clamp(as_float(g("rtp_audio_in_jitter_max_variance")), 999999.99),
        "packet_loss_pct": clamp(loss, 100.0),
        "rtp_packets": min(received, 4294967295) or None,
    }
'''


def main():
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    target = args[0] if args else DEFAULT_TARGET
    src = open(target).read()
    if MARKER in src:
        raise SystemExit("already applied")
    if src.count(OLD) != 1:
        raise SystemExit("anchor found %d times" % src.count(OLD))
    out = src.replace(OLD, NEW)
    if "--check" in sys.argv:
        print("ok: would patch", target); return
    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "%s.bak-quality-clamp-%s" % (target, stamp)
    shutil.copy2(target, backup)
    open(target + ".tmp", "w").write(out)
    py_compile.compile(target + ".tmp", doraise=True)
    os.replace(target + ".tmp", target)
    print("patched %s (backup %s)" % (target, backup))


if __name__ == "__main__":
    main()
