#!/usr/bin/env python3
"""Company > Phone rules > "The number people see" reaches the outbound call (9 Sep 2026).

Anchored, idempotent patch of /opt/fs-xml-api-1.2.5/dialplan_service.py on mcm-new.
Dry run by default; --apply writes with a timestamped backup. Then:
    systemctl restart fs-xml-api

WHAT IT ADDS
  display_number_caller_id(db_name, company_uuid, user_uuid, caller_id) - read
  the company rule (company_settings section `display_number`) and the person's
  own `users.settings.display_number`, decide which governs from the rule's
  apply/locked flags (the same reading tenant-api's companyRuleFlags makes), and
  apply the chosen masking to the outgoing caller ID:
      R  replace with a number   - only a number the company owns (did_numbers)
      P  prefix digits, E append digits, S strip the first N digits
      N  none
  Called in build_user_dialplan before the location rule, so a location's own
  caller-ID rule still wins where one is set. Nothing here may raise: any
  failure leaves the caller ID exactly as it is today.

    python3 patch_display_number_rule.py [path]            # dry run
    python3 patch_display_number_rule.py [path] --apply
"""
import hashlib, shutil, sys, time

PATH = next((a for a in sys.argv[1:] if not a.startswith("--")), "/opt/fs-xml-api-1.2.5/dialplan_service.py")
MARK = "def display_number_caller_id("

FUNC = r'''
# ---------------------------------------------------------------------------
# display_number: Company > Phone rules > "The number people see".
#
# The company rule and the person's own setting share one shape:
#   {"masking": {"type": {"value": "N|R|P|E|S"}, "value": "..."},
#    "incoming": {...}, "apply": bool, "locked": bool, "override": bool}
# Which one governs follows the rule's flags exactly as the API reads them
# (tenant-api companyRuleFlags.readRuleFlags): apply+locked = the company's
# for everyone; apply = the company's unless the person set their own; locked
# or nothing = the person's own. A legacy bare `override: true` means both.
# ---------------------------------------------------------------------------
_display_number_cache = {}
_display_number_time = {}
DISPLAY_NUMBER_TYPES = ("R", "P", "E", "S")


def _rule_flags(node):
    node = _as_object(node)
    apply = node.get("apply")
    locked = node.get("locked")
    if isinstance(apply, bool) or isinstance(locked, bool):
        return bool(apply), bool(locked)
    legacy = node.get("override")
    return bool(legacy), bool(legacy)


def _masking_of(node):
    node = _as_object(node)
    masking = _as_object(node.get("masking"))
    mtype = _as_object(masking.get("type")).get("value") if isinstance(masking.get("type"), dict) else masking.get("type")
    mtype = str(mtype or "N").strip().upper()
    value = str(masking.get("value") or "").strip()
    if mtype not in DISPLAY_NUMBER_TYPES or not value:
        return None
    return {"type": mtype, "value": value}


def display_number_caller_id(db_name, company_uuid, user_uuid, caller_id):
    """The outgoing caller ID after the company/person display-number rule.
    Returns caller_id unchanged where there is no rule, the rule is None, the
    chosen number is not the company's, or anything fails."""
    key = "%s:%s" % (company_uuid, user_uuid)
    now = time.time()
    if key in _display_number_cache and (now - _display_number_time.get(key, 0)) < CALLING_RULES_CACHE_SECONDS:
        chosen = _display_number_cache[key]
    else:
        chosen = None
        try:
            company_node = company_section(db_name, "display_number") if db_name else None
            person_node = None
            conn = get_db()
            with conn.cursor() as cur:
                cur.execute("SELECT settings FROM users WHERE uuid = %s LIMIT 1", (user_uuid,))
                urow = cur.fetchone() or {}
                person_node = _as_object(_as_object(urow.get("settings")).get("display_number"))
            apply, locked = _rule_flags(company_node) if company_node else (False, False)
            company_mask = _masking_of(company_node) if company_node else None
            person_mask = _masking_of(person_node) if person_node else None
            if apply and locked:
                chosen = company_mask
            elif apply:
                chosen = person_mask or company_mask
            else:
                chosen = person_mask
        except Exception as e:
            log("error", "display-number rule lookup failed, leaving caller id as it is: %s" % e,
                company=company_uuid, user=user_uuid)
            return caller_id
        _display_number_cache[key] = chosen
        _display_number_time[key] = now
    if not chosen:
        return caller_id
    mtype, value = chosen["type"], chosen["value"]
    digits = re.sub(r"\D", "", value)
    base = str(caller_id or "")
    if mtype == "R":
        # did_numbers keeps numbers in E.164 with the plus; a rule typed without
        # it must still match, and the caller ID goes out the way the company
        # stores it (the same form the location and campaign rules use).
        candidates = ["+" + digits, digits] if digits else []
        owned = next((c for c in candidates if company_owns_did(company_uuid, c)), None)
        if not owned:
            log("warn", "display-number rule refused: not one of the company's numbers", number=value, kept=base)
            return caller_id
        result = owned
    elif mtype == "P":
        result = digits + base if digits else base
    elif mtype == "E":
        result = base + digits if digits else base
    elif mtype == "S":
        try:
            n = int(digits)
        except Exception:
            n = 0
        result = base[n:] if 0 < n < len(base) else base
    else:
        return caller_id
    if result != base:
        log("info", "display-number rule applied", rule=mtype, number=result, was=base)
    return result

'''

ANCHOR_DEF = "def site_caller_id_rule(site_uuid, company_uuid):\n"
ANCHOR_CALL = ('    site_actions, caller_id = site_caller_id_actions(\n'
               '        site_caller_id_rule(user.get("site_uuid"), company_uuid), caller_id, company_uuid)\n')
CALL = ('    # display_number: the company rule for "the number people see", then the\n'
        '    # person\'s own. Read before the location rule so a location that sets its\n'
        '    # own caller ID still wins.\n'
        '    caller_id = display_number_caller_id(domain_to_dbname(domain), company_uuid, user_uuid, caller_id)\n')

def md5(p): return hashlib.md5(open(p, "rb").read()).hexdigest()

def main():
    apply_it = "--apply" in sys.argv
    s = open(PATH, encoding="utf-8").read()
    print("file:", PATH, "md5:", md5(PATH))
    if MARK in s:
        print("already applied"); return 0
    for name, a in (("function anchor", ANCHOR_DEF), ("call anchor", ANCHOR_CALL)):
        n = s.count(a)
        if n != 1:
            print("FAIL: %s found %d times" % (name, n)); return 2
        print("  [ ok ] %s" % name)
    out = s.replace(ANCHOR_DEF, FUNC.lstrip("\n") + "\n" + ANCHOR_DEF, 1).replace(ANCHOR_CALL, CALL + ANCHOR_CALL, 1)
    compile(out, PATH, "exec")
    print("  [ ok ] compiles; size change %+d bytes" % (len(out) - len(s)))
    if not apply_it:
        print("DRY RUN. Nothing written. Re-run with --apply, then: systemctl restart fs-xml-api"); return 0
    bak = "%s.bak-display-number-%s" % (PATH, time.strftime("%Y%m%d-%H%M%S"))
    shutil.copy2(PATH, bak); open(PATH, "w", encoding="utf-8").write(out)
    print("applied; backup", bak, "md5 now", md5(PATH)); return 0

if __name__ == "__main__":
    sys.exit(main())
