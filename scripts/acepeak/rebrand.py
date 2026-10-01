#!/usr/bin/env python3
"""Rebrand the platform from MyCountryMobile to Acepeak.

Run as root ON THE ACEPEAK SERVER.

Sets only values that can be established from Acepeak's own public website.
Anything that would break mail delivery or move money is listed and left
alone - those need the owner.

  --dry-run / --apply
"""
import argparse, subprocess, sys, time

TABLE = "mycountrymobile_db.website_settings"

# Taken from www.acepeak.com and its contact page.
SET = {
    "regards":        "Acepeak",
    "copyrights":     "acepeak.com",
    "invoice_email":  "info@acepeak.com",
    "youtube_link":   "https://www.youtube.com/@AcePeakAI",
    "facebook_link":  "https://www.facebook.com/acepeakinvestments/",
    "linkedin_link":  "https://www.linkedin.com/company/acepeak/",
}

# Deliberately not touched, and why.
HOLD = [
    ("username / sender_email",
     "the address mail is sent FROM. Changing it stops mail leaving until the "
     "new address is verified with the mail provider."),
    ("stripe_account_name + stripe_publish_key",
     "a LIVE payment key belonging to the other provider. Card payments here "
     "would land in their account. Needs Acepeak's own Stripe account."),
    ("address",
     "the postal address printed on invoices. Not published on acepeak.com, "
     "so it cannot be looked up - the owner has to give it."),
]


def sql(q):
    r = subprocess.run(["mysql", "--batch", "--silent", "-e", q],
                       capture_output=True, text=True)
    if r.returncode != 0:
        sys.exit("MySQL failed: " + r.stderr.strip()[:300])
    return r.stdout.strip()


def main():
    ap = argparse.ArgumentParser()
    g = ap.add_mutually_exclusive_group(required=True)
    g.add_argument("--dry-run", action="store_true")
    g.add_argument("--apply", action="store_true")
    args = ap.parse_args()

    print("--- changes ---")
    todo = {}
    for col, want in SET.items():
        cur = sql("SELECT COALESCE(`%s`,'') FROM %s WHERE id=1" % (col, TABLE))
        if cur == want:
            print("  %-16s already correct" % col)
        else:
            print("  %-16s %s" % (col, cur or "(empty)"))
            print("  %-16s   -> %s" % ("", want))
            todo[col] = want

    print("\n--- left alone, and why ---")
    for name, why in HOLD:
        print("  %s" % name)
        print("      %s" % why)

    if not todo:
        print("\nNothing to change.")
        return
    if args.dry_run:
        print("\nDRY RUN. Nothing written.")
        return

    stamp = time.strftime("%Y%m%d-%H%M%S")
    backup = "/root/acepeak-setup/website_settings.rebrand-%s.sql" % stamp
    with open(backup, "w") as fh:
        r = subprocess.run(["mysqldump", "--single-transaction",
                            "mycountrymobile_db", "website_settings"],
                           stdout=fh, stderr=subprocess.PIPE, text=True)
    if r.returncode != 0:
        sys.exit("Backup failed, nothing changed: " + (r.stderr or "")[:200])
    print("\n  backup: %s" % backup)

    sets = ", ".join("`%s`=%s" % (c, "'" + v.replace("'", "''") + "'")
                     for c, v in todo.items())
    sql("UPDATE %s SET %s WHERE id=1" % (TABLE, sets))
    print("  updated %d field(s)" % len(todo))

    print("\n--- after ---")
    for col in SET:
        print("  %-16s %s" % (col, sql("SELECT COALESCE(`%s`,'') FROM %s WHERE id=1" % (col, TABLE))))


if __name__ == "__main__":
    main()
