#!/usr/bin/env python3
"""Cut the last three ties to the other provider.

Run as root ON THE ACEPEAK SERVER.

1. MASTER OTP BYPASS. The database holds an ENABLED master one-time-password
   setting listing 17 of MyCountryMobile's office addresses. Anyone at those
   addresses who knows the code can bypass the login OTP for any Acepeak user.
   The database overrides the .env file, so both are cleared.

   Switched OFF rather than re-pointed: Acepeak's own office addresses are not
   known, and the code fails closed - an empty list in production disables the
   bypass entirely. Acepeak's admins can re-enable it with their own addresses
   from the admin portal, Security -> Master OTP.

2. INBOX_API_URL. There is no inbox service on this machine. Left as it is,
   the feature calls the other provider's server. Blanked, so it fails
   cleanly instead.

3. SMS_SERVICE_API_URL. Text messages would leave through their gateway, on
   their account. Blanked. THIS STOPS SMS SENDING until Acepeak has its own
   gateway - that is the point: failing is better than billing someone else.

  --dry-run / --apply
"""
import argparse, os, shutil, subprocess, sys, time

BACKUP_ROOT = "/root/acepeak-setup"
BLANK = [
    ("/var/www/prod/default-api/.env", "INBOX_API_URL"),
    ("/var/www/prod/default-api/.env", "MASTER_OTP_ALLOWED_IPS"),
    ("/var/www/prod/sms-api/.env",     "SMS_SERVICE_API_URL"),
]


def sql(q, fetch=True):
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
    stamp = time.strftime("%Y%m%d-%H%M%S")

    print("--- 1. master one-time-password bypass ---")
    enabled = sql("SELECT enabled FROM mycountrymobile_db.master_otp_settings WHERE id=1")
    count = sql("SELECT JSON_LENGTH(allowed_ips) FROM mycountrymobile_db.master_otp_settings WHERE id=1")
    print("  currently enabled : %s" % ("YES" if enabled == "1" else "no"))
    print("  addresses allowed : %s" % count)
    if enabled == "1":
        print("  -> switching off and clearing the list")

    print("\n--- 2 & 3. settings to blank ---")
    todo = []
    for path, key in BLANK:
        if not os.path.isfile(path):
            print("  %-44s %-24s file missing" % (path, key))
            continue
        text = open(path, encoding="utf-8", errors="surrogateescape").read()
        import re
        m = re.search(r"(?m)^(\s*%s\s*=\s*)(.*)$" % re.escape(key), text)
        if not m:
            print("  %-44s %-24s not present" % (path, key))
            continue
        if not m.group(2).strip():
            print("  %-44s %-24s already blank" % (path, key))
            continue
        print("  %-44s %-24s -> blank" % (path, key))
        todo.append((path, key))

    if args.dry_run:
        print("\nDRY RUN. Nothing written.")
        return

    # Database first, because that is the one that actually takes effect.
    if enabled == "1" or count not in ("0", "NULL", ""):
        b = os.path.join(BACKUP_ROOT, "master_otp_settings-%s.sql" % stamp)
        with open(b, "w") as fh:
            r = subprocess.run(["mysqldump", "--single-transaction",
                                "mycountrymobile_db", "master_otp_settings"],
                               stdout=fh, stderr=subprocess.PIPE, text=True)
        if r.returncode != 0:
            sys.exit("Backup failed, nothing changed.")
        sql("UPDATE mycountrymobile_db.master_otp_settings "
            "SET enabled=0, allowed_ips=JSON_ARRAY() WHERE id=1")
        print("\n  master OTP switched off. Backup: %s" % b)

    import re
    for path, key in todo:
        dest = os.path.join(BACKUP_ROOT, "ties-%s" % stamp, path.lstrip("/"))
        os.makedirs(os.path.dirname(dest), exist_ok=True)
        shutil.copy2(path, dest)
        text = open(path, encoding="utf-8", errors="surrogateescape").read()
        out = re.sub(r"(?m)^(\s*%s\s*=\s*).*$" % re.escape(key), r"\1", text)
        with open(path, "w", encoding="utf-8", errors="surrogateescape") as fh:
            fh.write(out)
        os.chmod(path, 0o600)
        print("  blanked %s in %s" % (key, path))

    print("\n  after:")
    print("    master OTP enabled : %s" % sql("SELECT enabled FROM mycountrymobile_db.master_otp_settings WHERE id=1"))
    print("    addresses allowed  : %s" % sql("SELECT JSON_LENGTH(allowed_ips) FROM mycountrymobile_db.master_otp_settings WHERE id=1"))
    print("\n  Restart to pick up the blanked settings:  pm2 restart default-api sms-api")


if __name__ == "__main__":
    main()
