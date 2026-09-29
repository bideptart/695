#!/usr/bin/env python3
"""Point the Acepeak portal's hard-coded hosts at Acepeak.

Run on the Acepeak server, against /home/ucaas/Ucaas_acepeak.

These are written into the source, not read from settings, so building with an
Acepeak .env does not change them. Left alone, the portal's video calls run on
the other provider's servers and its links lead there.

Line endings are preserved per file: some of these are CRLF, and rewriting them
as LF produces an enormous false diff and can break the file.

Deliberately NOT changed:
  - `mainSiteInfo?.domain === 'mycountrymobile.com'` and
    `/mycountrymobile\\.com$/i.test(domain)` - these are the white-label
    switches. They are SUPPOSED to name the other provider; they are how the
    code asks "am I the other provider?" and the answer here is no.

  --dry-run / --apply
"""
import argparse, os, re, shutil, sys, time

ROOT = "/home/ucaas/Ucaas_acepeak"
BACKUP_ROOT = "/root/acepeak-setup"

# Longest first, so a shorter host never eats the tail of a longer one.
HOSTS = [
    ("conference.meet.mycountrymobile.com", "conference.meet.acepeak.com"),
    ("focus.meet.mycountrymobile.com",      "focus.meet.acepeak.com"),
    ("unified.mycountrymobile.com",         "ucaas.acepeak.com"),
    ("meet.mycountrymobile.com",            "meet.acepeak.com"),
    ("www.mycountrymobile.com",             "www.acepeak.com"),
    ("qa.mycountrymobile.com",              "qa.acepeak.com"),
]
EXTRA = [("applicationName: 'mycountrymobile'", "applicationName: 'acepeak'")]

# A bare mycountrymobile.com preceded by a quote and followed by a quote is a
# white-label comparison, not a link. Never touched.
SKIP = re.compile(r"""(===|!==|\.test\()""")


def walk():
    for base, dirs, files in os.walk(os.path.join(ROOT, "src")):
        dirs[:] = [d for d in dirs if d not in ("node_modules", "dist", ".git")]
        for f in files:
            if f.endswith((".ts", ".tsx", ".js", ".jsx", ".css", ".html")):
                yield os.path.join(base, f)
    idx = os.path.join(ROOT, "index.html")
    if os.path.isfile(idx):
        yield idx


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--dry-run", action="store_true")
    g.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    if not os.path.isdir(ROOT):
        sys.exit("Not found: %s" % ROOT)

    changes = {}
    crlf_files = []
    for path in walk():
        raw = open(path, "rb").read()
        try:
            text = raw.decode("utf-8")
        except UnicodeDecodeError:
            continue
        if "mycountrymobile" not in text:
            continue
        crlf = b"\r\n" in raw
        out_lines, hits = [], []
        for line in text.split("\n"):
            new = line
            if not SKIP.search(line):
                for old, rep in HOSTS:
                    if old in new:
                        new = new.replace(old, rep)
                        hits.append((old, rep))
            for old, rep in EXTRA:
                if old in new:
                    new = new.replace(old, rep)
                    hits.append((old, rep))
            out_lines.append(new)
        if hits:
            changes[path] = ("\n".join(out_lines), hits, crlf)
            if crlf:
                crlf_files.append(path)

    if not changes:
        print("Nothing to change.")
        return

    for path, (_, hits, crlf) in sorted(changes.items()):
        print("  %s%s" % (os.path.relpath(path, ROOT), "   [CRLF]" if crlf else ""))
        seen = set()
        for old, rep in hits:
            if (old, rep) in seen:
                continue
            seen.add((old, rep))
            print("      %-38s -> %s" % (old, rep))

    print("\n  files: %d   of which CRLF: %d" % (len(changes), len(crlf_files)))

    if args.dry_run:
        print("\nDRY RUN. Nothing written.")
        return

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = os.path.join(BACKUP_ROOT, "portal-src-backup-" + stamp)
    for path, (text, _, crlf) in changes.items():
        dest = os.path.join(backup, os.path.relpath(path, ROOT))
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        shutil.copy2(path, dest)
        data = text.encode("utf-8")
        # Preserve the original line endings exactly.
        if crlf:
            data = data.replace(b"\r\n", b"\n").replace(b"\n", b"\r\n")
        open(path, "wb").write(data)
    print("\n  written: %d" % len(changes))
    print("  backup:  %s" % backup)
    print("\n  Rebuild:  cd %s && npx vite build" % ROOT)
    print("  Undo:     rsync -a %s/ %s/" % (backup, ROOT))


if __name__ == "__main__":
    main()
