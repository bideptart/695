#!/usr/bin/env python3
"""Asks an ivr.conf server for every IVR menu the way FreeSWITCH does, and checks the answers.

Used by apply-ivr-config-service.sh in three ways:

  check     against a scratch copy of the service (127.0.0.1:19012): every menu
            must come back as one well-formed menu that mod_ivr can load, every
            prompt it names must be a file FreeSWITCH can open, and every other
            configuration section must come back "not found" (so the switch keeps
            its own sofia.conf, conference.conf and the rest).
  prewarm   against the live service once it is up: the same requests, so every
            menu's prompts are fetched and converted before the first caller.
  probe     one menu and the section checks, used for the post-install self-probe
            (directly on :9012 and through the shim on :9002).

Read-only on the database: one connection, SET SESSION TRANSACTION READ ONLY,
SELECT only. The DSN is read from the service's .env and never printed. Menu and
company ids are shortened to 8 characters in everything this prints or saves.

Exit status: 0 all menus valid, 1 at least one menu invalid, 2 could not run.
"""

import argparse
import json
import os
import re
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
import uuid as uuidlib
import xml.etree.ElementTree as ET

BASE_DOMAIN = "mycountrymobile.com"
STOCK_DIR = "/etc/freeswitch/sounds/en/us/callie"
# Contexts the dialplan service answers for a transfer (TRANSFER_CONTEXTS in
# dialplan_service.py). A key that transfers anywhere else would go nowhere.
TRANSFER_CONTEXTS = {"queue", "extension", "number", "voicemail", "ivr", "message", "department", "ai"}
MENU_ACTIONS = {"menu-exec-app", "menu-play-sound", "menu-top", "menu-back", "menu-sub", "menu-exit"}
OTHER_SECTIONS = ["sofia.conf", "conference.conf", "switch.conf", "acl.conf", "event_socket.conf",
                  "xml_cdr.conf", "local_stream.conf", "modules.conf", "callcenter.conf", "shout.conf"]
UUID_RE = re.compile(r"[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}")


def short(v):
    return (str(v) or "-")[:8]


def redact(text):
    return UUID_RE.sub(lambda m: m.group(0)[:8] + "-…", text)


def read_env(path):
    env = {}
    with open(path) as f:
        for line in f:
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                k, v = line.split("=", 1)
                env[k.strip()] = v.strip().strip('"').strip("'")
    return env


def list_menus(env_path):
    import pymysql  # present on the host; the dialplan service uses it too

    dsn = read_env(env_path).get("MYSQL_DSN", "")
    m = re.match(r"([^:]+):(.*)@tcp\(([^:)]+):(\d+)\)/([^?]*)", dsn)
    if not m:
        raise SystemExit("MYSQL_DSN in %s is not in user:pass@tcp(host:port)/db form" % env_path)
    user, password, host, port, db = m.groups()
    conn = pymysql.connect(host=host, port=int(port), user=user, password=password, database=db,
                           cursorclass=pymysql.cursors.DictCursor, connect_timeout=5, read_timeout=10)
    menus = []
    try:
        with conn.cursor() as cur:
            cur.execute("SET SESSION TRANSACTION READ ONLY")
            cur.execute("SELECT uuid, db_name FROM companies WHERE db_name IS NOT NULL")
            company_by_db = {r["db_name"]: r["uuid"] for r in cur.fetchall()}
            cur.execute("SELECT table_schema AS s FROM information_schema.tables "
                        "WHERE table_name = 'ivrs' AND table_schema LIKE 'mcm\\_%%'")
            for schema in sorted(r["s"] for r in cur.fetchall()):
                if not re.fullmatch(r"mcm_[A-Za-z0-9_]+", schema):
                    continue
                cur.execute("SELECT uuid, settings, ivr_option FROM `%s`.ivrs" % schema)
                for row in cur.fetchall():
                    try:
                        settings = json.loads(row["settings"] or "{}")
                    except Exception:
                        settings = {}
                    media = settings.get("media", {}) if isinstance(settings, dict) else {}
                    menus.append({
                        "schema": schema,
                        "domain": schema[len("mcm_"):] + "." + BASE_DOMAIN,
                        "company": company_by_db.get(schema) or "",
                        "menu": row["uuid"],
                        "media": {k: (media.get(k) or {}) for k in ("welcome", "menu", "invalid", "exit")},
                    })
    finally:
        conn.close()
    return menus


def post(url, form, timeout):
    body = urllib.parse.urlencode(form).encode()
    req = urllib.request.Request(url, data=body, method="POST",
                                 headers={"Content-Type": "application/x-www-form-urlencoded"})
    t0 = time.time()
    try:
        with urllib.request.urlopen(req, timeout=timeout) as r:
            return r.status, r.read(), time.time() - t0
    except urllib.error.HTTPError as e:
        return e.code, e.read(), time.time() - t0


def base_form(key_value):
    return {
        "hostname": "ivrfix-check", "section": "configuration", "tag_name": "configuration",
        "key_name": "name", "key_value": key_value,
    }


def ivr_form(m):
    f = base_form("ivr.conf")
    f.update({
        "Menu-Name": m["menu"], "variable_current_application": "ivr",
        "variable_sip_h_X-Domain": m["domain"], "variable_company_uuid": m["company"],
        "Caller-Context": "public", "Unique-ID": str(uuidlib.uuid4()),
    })
    return f


def is_not_found(status, body):
    return status == 200 and b'status="not found"' in body


def audio_kind(path):
    try:
        with open(path, "rb") as f:
            head = f.read(12)
    except OSError:
        return None
    if head[:4] == b"RIFF" and head[8:12] == b"WAVE":
        return "wav"
    if head[:3] == b"ID3" or (len(head) > 1 and head[0] == 0xFF and (head[1] & 0xE0) == 0xE0):
        return "mp3"
    return "other"


def check_sound(spec, problems, label):
    """A sound attribute: '' (nothing), a path, or file_string://a!b."""
    if not spec:
        return []
    parts = spec[len("file_string://"):].split("!") if spec.startswith("file_string://") else [spec]
    found = []
    for p in parts:
        if p.startswith(("silence_stream://", "tone_stream://")):
            continue  # generated by the switch, nothing to open
        if not p.startswith("/"):
            problems.append("%s: relative sound path %r" % (label, p))
            continue
        if not os.path.isfile(p) or os.path.getsize(p) == 0:
            problems.append("%s: file missing %s" % (label, redact(p)))
            continue
        kind = audio_kind(p)
        ext = os.path.splitext(p)[1].lower()
        if kind == "other" or (ext == ".wav" and kind != "wav") or (ext == ".mp3" and kind != "mp3"):
            problems.append("%s: %s is not audio the switch can open (looks like %s)" % (label, redact(p), kind))
        found.append(p)
    return found


def quotes_balanced(param):
    n, i = 0, 0
    while i < len(param):
        if param[i] == "\\":
            i += 2
            continue
        if param[i] == "'":
            n += 1
        i += 1
    return n % 2 == 0


def validate_menu(m, status, body):
    """Problems (menu cannot work), warnings (works, but something is missing)."""
    problems, warnings = [], []
    if status != 200:
        return ["HTTP %d" % status], warnings
    if is_not_found(status, body):
        return ["answered not found"], warnings
    try:
        root = ET.fromstring(body)
    except ET.ParseError as e:
        return ["not well-formed XML: %s" % e], warnings
    if root.tag != "document":
        problems.append("root element is %r" % root.tag)
    menus = root.findall("./section[@name='configuration']/configuration[@name='ivr.conf']/menus/menu")
    if len(menus) != 1:
        return problems + ["expected exactly one menu, got %d" % len(menus)], warnings
    menu = menus[0]
    if menu.get("name") != m["menu"]:
        problems.append("menu name does not match the menu asked for")
    for attr in ("timeout", "inter-digit-timeout", "max-failures", "max-timeouts", "digit-len"):
        v = menu.get(attr, "")
        if not v.isdigit():
            problems.append("%s=%r is not a number" % (attr, v))
    greet = check_sound(menu.get("greet-long", ""), problems, "greet-long")
    check_sound(menu.get("greet-short", ""), problems, "greet-short")
    if not menu.get("greet-long") or not menu.get("greet-short"):
        problems.append("empty greet-long/greet-short: mod_ivr would leave the menu at once and hang up")
    elif menu.get("greet-short", "").startswith("silence_stream://"):
        warnings.append("menu prompt could not be fetched: callers hear 1.5 s of silence, keys still work")
    if not menu.get("invalid-sound"):
        problems.append("no invalid-sound")
    check_sound(menu.get("invalid-sound", ""), problems, "invalid-sound")
    check_sound(menu.get("exit-sound", ""), problems, "exit-sound")
    if m["media"]["welcome"].get("enabled") and m["media"]["welcome"].get("value"):
        if not menu.get("greet-long", "").startswith("file_string://"):
            warnings.append("welcome prompt saved but not rendered (could not be fetched)")
    digits_seen = set()
    for e in menu.findall("entry"):
        action, digits, param = e.get("action", ""), e.get("digits", ""), e.get("param", "")
        if action not in MENU_ACTIONS:
            problems.append("entry %s: unknown action %r" % (digits, action))
        if digits in digits_seen:
            problems.append("entry %s: duplicate digits" % digits)
        digits_seen.add(digits)
        if action == "menu-exec-app":
            if not param:
                problems.append("entry %s: menu-exec-app with no param (unknown key type)" % digits)
                continue
            if not (param.startswith("execute_extension ") and param.endswith(" inline")):
                problems.append("entry %s: param is not an inline execute_extension" % digits)
            if not quotes_balanced(param):
                problems.append("entry %s: unbalanced quotes in param" % digits)
            t = re.search(r"transfer:'([^']*) XML ([a-z]+)'", param)
            if t and t.group(2) not in TRANSFER_CONTEXTS:
                problems.append("entry %s: transfers to unknown context %r" % (digits, t.group(2)))
            if not t and "hangup:" not in param:
                problems.append("entry %s: neither a transfer nor a hangup" % digits)
        if action == "menu-play-sound":
            check_sound(param, problems, "entry %s sound" % digits)
    for attr in ("exec-on-max-failures", "exec-on-max-timeouts"):
        v = menu.get(attr, "")
        if v and not quotes_balanced(v):
            problems.append("%s: unbalanced quotes" % attr)
    return problems, warnings


def combine(menus, args):
    """One static ivr.conf holding every menu, for the isolated FreeSWITCH smoke test."""
    conf = ET.Element("configuration", name="ivr.conf", description="IVR Menus")
    holder = ET.SubElement(conf, "menus")
    index = []
    for m in menus:
        status, body, _ = post(args.url, ivr_form(m), args.timeout)
        if is_not_found(status, body) or status != 200:
            continue
        for menu in ET.fromstring(body).iter("menu"):
            holder.append(menu)
            index.append({"menu": m["menu"], "greet_long": menu.get("greet-long", ""),
                          "invalid": menu.get("invalid-sound", ""),
                          "entries": {e.get("digits"): e.get("param", "") for e in menu.findall("entry")}})
    ET.ElementTree(conf).write(args.out_conf, encoding="utf-8", xml_declaration=True)
    with open(args.out_index, "w") as f:
        json.dump(index, f)
    print("combined %d menus" % len(index))
    return 0 if index else 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("mode", choices=["check", "prewarm", "probe", "combine"])
    ap.add_argument("--url", required=True, help="http://127.0.0.1:19012/v1/configuration")
    ap.add_argument("--env", default="/opt/fs-configuration-manager/.env")
    ap.add_argument("--limit", type=int, default=0, help="only the first N menus (0 = all)")
    ap.add_argument("--timeout", type=float, default=15.0)
    ap.add_argument("--save-dir", default="", help="save each answer here, ids shortened")
    ap.add_argument("--json", default="", help="write the summary here")
    ap.add_argument("--via-shim", action="store_true",
                    help="the URL is the shim on :9002, which answers callcenter.conf itself")
    ap.add_argument("--out-conf", default="", help="combine: write one ivr.conf with every menu here")
    ap.add_argument("--out-index", default="", help="combine: write the scenario index here (scratch only, full ids)")
    args = ap.parse_args()

    try:
        menus = list_menus(args.env)
    except SystemExit:
        raise
    except Exception as e:
        print("CANNOT RUN: menu list from the database failed: %s" % e.__class__.__name__)
        return 2
    if args.mode == "combine":
        return combine(menus, args)
    if args.mode == "probe":
        # One menu per tenant is plenty to prove the chain; the first one with a prompt.
        menus = sorted(menus, key=lambda m: not m["media"]["menu"].get("value"))[:1]
    elif args.limit:
        menus = menus[:args.limit]

    summary = {"url": args.url, "menus": 0, "valid": 0, "invalid": 0, "warnings": 0,
               "sections_not_found": 0, "sections_other": [], "unknown_menu_not_found": None,
               "slowest_seconds": 0.0, "details": []}

    # 1. Every other configuration section must be "not found".
    for name in OTHER_SECTIONS:
        if name == "callcenter.conf" and args.via_shim:
            continue  # the shim's own answer (an empty queue list), not ours
        status, body, _ = post(args.url, base_form(name), args.timeout)
        if is_not_found(status, body):
            summary["sections_not_found"] += 1
        else:
            summary["sections_other"].append("%s -> HTTP %d, %d bytes" % (name, status, len(body)))
    # A directory- and a dialplan-shaped request, in case a binding is ever pointed here.
    for form in ({"section": "directory", "key_value": "1000." + BASE_DOMAIN},
                 {"section": "dialplan", "Caller-Context": "public"}):
        status, body, _ = post(args.url, form, args.timeout)
        if is_not_found(status, body):
            summary["sections_not_found"] += 1
        else:
            summary["sections_other"].append("%s -> HTTP %d" % (form["section"], status))

    # 2. A menu that does not exist must be "not found", not an empty menu.
    if menus:
        fake = dict(menus[0], menu=str(uuidlib.uuid4()))
        status, body, _ = post(args.url, ivr_form(fake), args.timeout)
        summary["unknown_menu_not_found"] = is_not_found(status, body)

    # 3. Every menu.
    if args.save_dir:
        os.makedirs(args.save_dir, exist_ok=True)
    for m in menus:
        summary["menus"] += 1
        try:
            status, body, took = post(args.url, ivr_form(m), args.timeout)
        except Exception as e:
            status, body, took = 0, b"", args.timeout
            problems, warnings = ["request failed: %s" % e.__class__.__name__], []
        else:
            problems, warnings = validate_menu(m, status, body)
        summary["slowest_seconds"] = max(summary["slowest_seconds"], round(took, 2))
        ok = not problems
        summary["valid" if ok else "invalid"] += 1
        summary["warnings"] += 1 if warnings else 0
        line = {"tenant": short(m["company"]), "menu": short(m["menu"]), "ok": ok,
                "seconds": round(took, 2), "problems": problems, "warnings": warnings}
        summary["details"].append(line)
        if args.save_dir and body:
            with open(os.path.join(args.save_dir, "%s-%s.xml" % (short(m["company"]), short(m["menu"]))), "w") as f:
                f.write(redact(body.decode("utf-8", "replace")))
        print("  %s menu %s/%s  %.2fs  %s%s" % (
            "OK  " if ok else "FAIL", short(m["company"]), short(m["menu"]), took,
            "; ".join(problems) if problems else "valid",
            ("  [warn: " + "; ".join(warnings) + "]") if warnings else ""))

    print("menus: %d valid, %d invalid, %d with warnings; slowest answer %.2fs" % (
        summary["valid"], summary["invalid"], summary["warnings"], summary["slowest_seconds"]))
    print("other sections answered 'not found': %d of %d%s" % (
        summary["sections_not_found"], len(OTHER_SECTIONS) + 2 - (1 if args.via_shim else 0),
        ("  OTHER: " + "; ".join(summary["sections_other"])) if summary["sections_other"] else ""))
    print("unknown menu answered 'not found': %s" % summary["unknown_menu_not_found"])
    if args.json:
        with open(args.json, "w") as f:
            json.dump(summary, f, indent=1)

    if summary["sections_other"] or summary["unknown_menu_not_found"] is False:
        return 1
    return 0 if summary["invalid"] == 0 and summary["menus"] > 0 else 1


if __name__ == "__main__":
    sys.exit(main())
