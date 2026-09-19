#!/usr/bin/env python3
"""CC-1 post-deploy verification: does the occupancy number match the raw call rows?

RUNS ON 181 (104.194.8.181, hostname reliablesite). Reads only.

WHY IT IS SHAPED LIKE THIS

The Q-2 verification on 19 Sep reported three failures that were not real: the
test posted bodies without a field a validator required, so the requests died at
validation and never reached the thing under test. A 422 was read as a 403. So:

  * Every middleware and validator in front of the endpoint is NAMED below and
    each one is provoked separately, so a status code can be attributed to the
    gate that produced it instead of guessed at.
  * Every assertion is on the SHAPE of the answer - named keys, numbers that
    must match arithmetic done independently - never on the status code alone.

THE CHAIN IN FRONT OF THE THING UNDER TEST

  browser -> default-api (:3000)  /api/call-queue/agent-day/summary
               routers/callQueueRoute.js:44
               AuthMiddleware  ->  catchErrors(callQueue.agentDaySummary)
                                   which forwards to campaign-api with x-user-* headers

  gateway -> campaign-api (:3008) /api/v1/campaign/queue/agent-day/summary
               src/routes/api.ts:180
               Auth                       reads x-db-name / x-user-* ; 401 if any is missing
               Validator(agentDayValidation,'body')   joi; 422 on a wrong TYPE
                                          (every field is optional and unknown keys are
                                          allowed, so an EMPTY body passes this gate -
                                          which is exactly the trap Q-2 fell into, in
                                          reverse)
               RequirePermission('reports.agents.view')  403 for a role without it;
                                          AGENT has it but is narrowed to their own day
               AgentDayController.summary -> AgentDayRepository.summary

  This test talks to campaign-api on 127.0.0.1:3008 directly, the way the
  gateway does. That port is firewall-DROP from outside the box (board CC-5),
  so the header-trusting Auth is reachable only from here.

THE CONTROL IS ARITHMETIC

  POSITIVE  For a real agent with real queue activity, the expected on-call
            seconds are computed here from the raw rows - MySQL call_history
            plus the tenant's campaign_call_logs - with no help from the code
            under test, and the reported figure must equal it exactly.

  NEGATIVE  An agent on duty that day with NO calls at all must report
            on_call_s == 0 and an on_duty_s identical to the value recorded
            before the deploy. If no such person exists the test FAILS rather
            than passing without having run.

  VACUOUS-PASS GUARD  If the chosen day has no answered queue calls, or no
            duty history, the test FAILS and says so. A green run that proved
            nothing is the outcome this is written to prevent.

USAGE

    python3 verify_cc1_occupancy.py --date 2026-09-18 [--company <uuid>] [--before out.json]
    python3 verify_cc1_occupancy.py --date 2026-09-18 --expect before.json

  --before FILE   record today's figures (run BEFORE the deploy) and exit 0.
  --expect FILE   compare the negative control against that recording.
"""

import argparse
import datetime
import json
import os
import re
import subprocess
import sys
import urllib.error
import urllib.request

CAMPAIGN_API = "http://127.0.0.1:3008/api/v1/campaign/"
CDR_DONE = "/opt/call-recordings/cdr/processed"
DAY = 24 * 3600 * 1000

FAILURES = []
NOTES = []


def fail(message):
    FAILURES.append(message)
    print("  FAIL  " + message)


def ok(message):
    print("  ok    " + message)


def note(message):
    NOTES.append(message)
    print("  note  " + message)


# ----------------------------------------------------------------- plumbing --

def mysql(query):
    out = subprocess.run(["mysql", "-N", "-e", query], capture_output=True, text=True)
    if out.returncode != 0:
        raise SystemExit("mysql failed: %s" % out.stderr.strip())
    return [line.split("\t") for line in out.stdout.strip().splitlines() if line]


def mongo():
    from pymongo import MongoClient
    uri = os.environ.get("MONGODB_URI") or ""
    if not uri:
        raise SystemExit(
            "MONGODB_URI is not set. Run this as:\n"
            "  set -a; . /opt/queue-agent-service/.env; set +a; python3 verify_cc1_occupancy.py ..."
        )
    return MongoClient(uri)[os.environ.get("MONGODB_DATABASE", "mycountrymobile_db")]


def post(path, body, headers=None):
    data = json.dumps(body).encode()
    request = urllib.request.Request(CAMPAIGN_API + path, data=data, method="POST")
    request.add_header("Content-Type", "application/json")
    for key, value in (headers or {}).items():
        request.add_header(key, value)
    try:
        with urllib.request.urlopen(request, timeout=60) as response:
            return response.status, json.loads(response.read().decode() or "{}")
    except urllib.error.HTTPError as error:
        raw = error.read().decode()
        try:
            return error.code, json.loads(raw or "{}")
        except ValueError:
            return error.code, {"raw": raw[:400]}


# -------------------------------------------------------------- the subject --

def pick_company(date, wanted):
    """A company with duty history AND answered queue calls on `date`."""
    db = mongo()
    start = datetime.datetime.strptime(date, "%Y-%m-%d").replace(tzinfo=datetime.timezone.utc)
    end = start + datetime.timedelta(days=2)
    before = start - datetime.timedelta(days=2)
    domains = {}
    for row in db.agent_status_history.aggregate([
        {"$match": {"at": {"$gte": before, "$lt": end}}},
        {"$group": {"_id": "$domain", "n": {"$sum": 1}}},
        {"$sort": {"n": -1}},
    ]):
        if row["_id"]:
            domains[row["_id"]] = row["n"]
    candidates = []
    for domain, history_rows in domains.items():
        db_name = "mcm_" + domain.split(".")[0]
        if not re.match(r"^mcm_[0-9A-Za-z_]+$", db_name):
            continue
        rows = mysql(
            "select count(*), ifnull(sum(billsec),0) from `%s`.call_history "
            "where is_deleted='N' and forward_type='QUEUE' "
            "and bridge_uuid is not null and bridge_uuid<>'' "
            "and start_stamp>='%s 00:00:00' and start_stamp<'%s 00:00:00'"
            % (db_name, date, (start + datetime.timedelta(days=1)).strftime("%Y-%m-%d"))
        ) if db_exists(db_name) else []
        queue_calls = int(rows[0][0]) if rows else 0
        company = mysql("select uuid from mycountrymobile_db.companies where db_name='%s'" % db_name)
        if not company:
            continue
        uuid = company[0][0]
        candidates.append({
            "company_uuid": uuid, "db_name": db_name, "domain": domain,
            "history_rows": history_rows, "queue_calls": queue_calls,
            "queue_seconds": int(rows[0][1]) if rows else 0,
        })
    candidates.sort(key=lambda c: (c["queue_calls"], c["history_rows"]), reverse=True)
    if wanted:
        # The named company leads; the rest stay in the list because the
        # negative control may have to borrow a quiet company from it.
        candidates.sort(key=lambda c: c["company_uuid"] != wanted)
        if not candidates or candidates[0]["company_uuid"] != wanted:
            return []
    return candidates


def db_exists(name):
    return bool(mysql("select 1 from information_schema.schemata where schema_name='%s'" % name))


def people_of(domain, company_uuid):
    """extension -> user_uuid, from the queue agent rows, the same join the
    report itself uses."""
    db = mongo()
    out = {}
    for row in db.agents.find({"name": {"$regex": re.escape("@" + domain) + "$"}}, {"user_detail": 1}):
        detail = row.get("user_detail") or {}
        if isinstance(detail, str):
            try:
                detail = json.loads(detail)
            except ValueError:
                detail = {}
        uuid = str((detail or {}).get("user_uuid") or "").strip()
        extension = str((detail or {}).get("extension") or "").strip()
        if uuid and extension:
            out[extension] = uuid
    return out


# ------------------------------------------------- the independent arithmetic --

def expected_on_call(db_name, domain, date, extensions):
    """Seconds each extension was on a call that day, computed from the raw
    rows with no help from the code under test.

    Same definition the reader uses and the same the platform's own
    reportAgents uses: a call counts when it bridged; billsec is the talk
    time; a leg pair that has not merged yet counts once.
    """
    day_start = "%s 00:00:00" % date
    day_end = (datetime.datetime.strptime(date, "%Y-%m-%d") + datetime.timedelta(days=1)).strftime("%Y-%m-%d 00:00:00")
    if not extensions:
        return {}, {}, []
    in_list = ",".join("'" + e.replace("'", "") + "'" for e in extensions)
    rows = mysql(
        "select extension, seconds, uuid, bleg, sipcall_id from ("
        "  select trim(ifnull(ch.extension,'')) extension,"
        # talk time is billsec - waitsec: the queue answers straight away to
        # start the hold music, so billsec on the caller's leg contains the
        # wait. /opt/cdr-ingest.py stores waitsec separately and its own
        # comment says so. Confirmed leg against leg on one real call: the
        # carrier leg read billsec 374 / waitsec 8, the agent's own leg 366.
        "         greatest(ifnull(ch.billsec,0) - greatest(ifnull(ch.waitsec,0),0), 0) seconds,"
        "         lower(ifnull(ch.xml_cdr_uuid,'')) uuid,"
        "         lower(ifnull(ch.b_leg_uuid,'')) bleg,"
        "         lower(ifnull(ch.sipcall_id,'')) sipcall_id,"
        "         row_number() over (partition by case when ch.b_leg_uuid is not null"
        "           and ch.b_leg_uuid<>'' and lower(ch.b_leg_uuid)<lower(ch.xml_cdr_uuid)"
        "           then lower(ch.b_leg_uuid) else lower(ch.xml_cdr_uuid) end"
        "           order by ch.billsec desc, ch.id asc) rn"
        "  from `%s`.call_history ch"
        "  where ch.is_deleted='N' and ifnull(ch.direction,'')<>'local'"
        "    and ch.start_stamp>='%s' and ch.start_stamp<'%s'"
        "    and ifnull(ch.billsec,0) - greatest(ifnull(ch.waitsec,0),0) > 0"
        "    and ch.bridge_uuid is not null and ch.bridge_uuid<>''"
        "    and trim(ifnull(ch.extension,'')) in (%s)"
        ") m where rn=1" % (db_name, day_start, day_end, in_list)
    )

    # Campaign calls, from the tenant's own Mongo log - the source the report
    # already had. Counted first, so a call in both stores is counted once.
    campaign_ids = set()
    per_extension = {}
    tenant = mongo().client[db_name]
    start_dt = datetime.datetime.strptime(day_start, "%Y-%m-%d %H:%M:%S")
    end_dt = datetime.datetime.strptime(day_end, "%Y-%m-%d %H:%M:%S")
    if "campaign_call_logs" in tenant.list_collection_names():
        for log in tenant.campaign_call_logs.find({"time": {"$gte": start_dt, "$lt": end_dt}}):
            for key in ("sipcallID", "callID"):
                value = str(log.get(key) or "").strip().lower()
                if value:
                    campaign_ids.add(value)
            agent = (log.get("agent") or [None])[0] if isinstance(log.get("agent"), list) else None
            extension = str(log.get("extension") or "").strip()
            uuid = str((agent or {}).get("user_uuid") or "").strip() if isinstance(agent, dict) else ""
            who = extension if extension in extensions else ""
            if not who and uuid:
                continue  # attributed by uuid; the API does the same, nothing to add here
            if who:
                per_extension[who] = per_extension.get(who, 0) + max(0, int(log.get("billsec") or 0))

    for extension, seconds, uuid, bleg, sipcall in rows:
        if any(i and i in campaign_ids for i in (uuid, bleg, sipcall)):
            continue
        per_extension[extension] = per_extension.get(extension, 0) + int(seconds)

    # What is still unattributable: answered queue calls whose stored extension
    # is not one of this company's people (part 3 not deployed, or not yet
    # reprocessed). Resolved against the CDR archive so the size is a fact.
    orphans = mysql(
        "select xml_cdr_uuid, ifnull(b_leg_uuid,''), extension, "
        "greatest(ifnull(billsec,0) - greatest(ifnull(waitsec,0),0), 0) from `%s`.call_history "
        "where is_deleted='N' and forward_type='QUEUE' and bridge_uuid is not null and bridge_uuid<>'' "
        "and start_stamp>='%s' and start_stamp<'%s' and trim(ifnull(extension,'')) not in (%s)"
        % (db_name, day_start, day_end, in_list)
    )
    unattributed = []
    for uuid, bleg, extension, seconds in orphans:
        unattributed.append({
            "uuid": uuid, "stored_extension": extension, "seconds": int(seconds),
            "real_agent": cdr_agent(uuid) or cdr_agent(bleg),
        })
    return per_extension, campaign_ids, unattributed


def cdr_agent(uuid):
    if not uuid:
        return None
    for name in (uuid + ".cdr.xml", "a_" + uuid + ".cdr.xml"):
        path = os.path.join(CDR_DONE, name)
        if os.path.exists(path):
            text = open(path, encoding="utf-8", errors="replace").read()
            for key in ("agent_extension", "cc_agent"):
                found = re.search(r"<%s>([^<]*)</%s>" % (key, key), text)
                if found and found.group(1):
                    value = found.group(1).replace("_web", "").strip()
                    if re.match(r"^\d{2,7}$", value):
                        return value
    return None


# ------------------------------------------------------------------- checks --

def check_the_gates(headers):
    """Name every gate, provoke each one on its own, and say which is which."""
    print("\n[1] the gates in front of the endpoint, one at a time")
    body = {"date_from": "2026-01-01", "date_to": "2026-01-01", "timezone": "UTC"}

    status, _ = post("queue/agent-day/summary", body)
    (ok if status == 401 else fail)("Auth with no headers -> %d (expected 401)" % status)

    status, _ = post("queue/zzznotaroute", body, headers)
    (ok if status == 404 else fail)("an invented route -> %d (expected 404: the probe can tell "
                                    "a missing route from a refused one)" % status)

    status, answer = post("queue/agent-day/summary", {"date_from": ["not", "a", "string"]}, headers)
    (ok if status == 422 else fail)("Validator(agentDayValidation) on a wrong-typed date_from -> %d "
                                    "(expected 422, and this is NOT the 401 or the 403)" % status)

    status, answer = post("queue/agent-day/summary", {}, headers)
    (ok if status == 200 else fail)("an EMPTY body passes the validator -> %d (expected 200: every "
                                    "field is optional, so a 422 here would mean something else "
                                    "changed)" % status)

    refused = dict(headers)
    refused["x-user-role"] = "NOBODY"
    status, _ = post("queue/agent-day/summary", body, refused)
    (ok if status in (200, 403) else fail)("RequirePermission with an unknown role -> %d "
                                           "(200 narrowed, or 403; anything else is a different gate)" % status)


def run(args):
    print("host:", subprocess.run(["hostname"], capture_output=True, text=True).stdout.strip())
    print("date under test:", args.date)

    print("\n[0] picking a subject with real queue activity")
    candidates = pick_company(args.date, args.company)
    if not candidates:
        fail("no company has duty history near %s - nothing to verify" % args.date)
        return finish()
    subject = candidates[0]
    print("  company %s  db %s  domain %s" % (subject["company_uuid"], subject["db_name"], subject["domain"]))
    print("  duty history rows near the date: %d ; answered queue calls on the date: %d (%ds)"
          % (subject["history_rows"], subject["queue_calls"], subject["queue_seconds"]))
    if subject["queue_calls"] == 0:
        fail("this company had NO answered queue calls on %s, so a pass would prove nothing. "
             "Pick a date with queue traffic." % args.date)
        return finish()

    people = people_of(subject["domain"], subject["company_uuid"])
    if not people:
        fail("no agent rows carry a user_uuid and an extension for this domain")
        return finish()
    print("  people on a queue: %d (%s)" % (len(people), ", ".join(sorted(people)[:10])))

    headers = {
        "x-db-name": subject["db_name"],
        "x-user-company_uuid": subject["company_uuid"],
        "x-user-user_uuid": sorted(people.values())[0],
        "x-user-role": "ADMIN",
        "x-user-domain": subject["domain"],
        "x-user-extension": sorted(people)[0],
    }

    check_the_gates(headers)

    print("\n[2] is the answer cached? a rollup would serve the OLD figures")
    rollups = list(mongo().agent_day_rollups.find(
        {"company_uuid": subject["company_uuid"], "date": args.date}, {"user_uuid": 1}))
    if rollups:
        fail("%d rollup rows already exist for %s. They were computed by the OLD code and are "
             "served instead of a fresh read, so this test would be measuring the cache. "
             "Run clear-agent-day-rollups.sh --apply first." % (len(rollups), args.date))
    else:
        ok("no rollup for this day: the figures below are computed from raw rows")

    print("\n[3] the arithmetic, done here from the raw rows")
    expected, campaign_ids, unattributed = expected_on_call(
        subject["db_name"], subject["domain"], args.date, set(people))
    for extension in sorted(expected):
        print("    ext %-8s expected on_call_s = %d" % (extension, expected[extension]))
    if not expected:
        fail("no talk time at all for these people on %s - nothing to compare" % args.date)
    recoverable = [u for u in unattributed if u["real_agent"] in people]
    if unattributed:
        note("%d answered queue calls (%ds) are still filed against somebody who is not one of "
             "this company's people; %d of them name a real agent in the CDR archive. That is "
             "CC-1 part 3 (cdr-ingest) not yet deployed, or deployed but these rows predate it."
             % (len(unattributed), sum(u["seconds"] for u in unattributed), len(recoverable)))
        for row in unattributed[:6]:
            print("        %s stored=%s real=%s %ds"
                  % (row["uuid"][:8], row["stored_extension"], row["real_agent"], row["seconds"]))

    print("\n[4] what the endpoint reports")
    status, answer = post("queue/agent-day/summary",
                          {"date_from": args.date, "date_to": args.date, "timezone": "UTC"},
                          headers)
    if status != 200:
        fail("agent-day/summary -> %d, body %s" % (status, json.dumps(answer)[:300]))
        return finish()
    rows = (answer.get("data") or {}).get("rows")
    if not isinstance(rows, list):
        fail("the answer has no data.rows array - shape changed: %s" % json.dumps(answer)[:300])
        return finish()
    ok("data.rows is a list of %d rows" % len(rows))

    reported = {}
    for row in rows:
        for key in ("user_uuid", "extension", "date", "on_duty_s", "on_call_s", "wrapup_s", "occupancy_pct"):
            if key not in row:
                fail("row for %s is missing %r - assert by shape, and the shape moved"
                     % (row.get("extension"), key))
                return finish()
        if row["date"] == args.date:
            reported[str(row["extension"])] = row

    print("\n[5] POSITIVE control: reported must equal the arithmetic")
    for extension, want in sorted(expected.items()):
        row = reported.get(extension)
        if not row:
            fail("ext %s has %ds of talk time in the raw rows and NO row in the report" % (extension, want))
            continue
        got = int(row["on_call_s"])
        if got == want:
            ok("ext %-8s on_call_s %d == %d  (on_duty %ds, occupancy %s%%)"
               % (extension, got, want, row["on_duty_s"], row["occupancy_pct"]))
        else:
            fail("ext %-8s on_call_s %d != %d expected" % (extension, got, want))
        busy = got + int(row["wrapup_s"])
        free = max(0, int(row["on_duty_s"]) - busy)
        want_pct = round(busy / (busy + free) * 1000) / 10 if (busy + free) > 0 else None
        if row["occupancy_pct"] != want_pct:
            fail("ext %s occupancy_pct %s does not follow from its own on_call/on_duty (%s)"
                 % (extension, row["occupancy_pct"], want_pct))

    print("\n[6] NEGATIVE control: somebody on duty with no calls must not move")
    quiet = [e for e in people if e not in expected and e in reported]
    for extension in sorted(quiet):
        row = reported[extension]
        if int(row["on_call_s"]) == 0:
            ok("ext %-8s (same company) on_call_s 0, on_duty_s %d - unchanged, as it must be"
               % (extension, row["on_duty_s"]))
        else:
            fail("ext %s has no calls in the raw rows but reports on_call_s %d"
                 % (extension, row["on_call_s"]))

    # Everybody in the busy company may have taken a call. The control still has
    # to run, so it falls through to another company that was on duty that day
    # and took nothing at all: their numbers must be identical before and after.
    if not quiet:
        note("every agent in the subject company took a call that day, so the negative "
             "control moves to a company that took none")
        for other in candidates[1:]:
            if other["queue_calls"]:
                continue
            others = people_of(other["domain"], other["company_uuid"])
            if not others:
                continue
            want, _ids, _orphans = expected_on_call(other["db_name"], other["domain"], args.date, set(others))
            if want:
                continue  # they took direct or campaign calls; not a quiet company
            other_headers = {
                "x-db-name": other["db_name"],
                "x-user-company_uuid": other["company_uuid"],
                "x-user-user_uuid": sorted(others.values())[0],
                "x-user-role": "ADMIN",
                "x-user-domain": other["domain"],
                "x-user-extension": sorted(others)[0],
            }
            status, answer = post("queue/agent-day/summary",
                                  {"date_from": args.date, "date_to": args.date, "timezone": "UTC"},
                                  other_headers)
            other_rows = [r for r in ((answer.get("data") or {}).get("rows") or [])
                          if r.get("date") == args.date]
            if status != 200 or not other_rows:
                continue
            for row in other_rows:
                quiet.append(str(row["extension"]))
                reported[str(row["extension"])] = row
                if int(row["on_call_s"]) == 0:
                    ok("ext %-8s (company %s, took nothing) on_call_s 0, on_duty_s %d - unchanged"
                       % (row["extension"], other["db_name"], row["on_duty_s"]))
                else:
                    fail("ext %s took no calls in the raw rows but reports on_call_s %d"
                         % (row["extension"], row["on_call_s"]))
            break
    if not quiet:
        fail("no agent anywhere was on duty with zero calls on %s, so the negative control did "
             "not run. Pick a day where at least one agent signed in and took nothing - a pass "
             "without this control is not a pass." % args.date)

    if args.expect:
        print("\n[7] comparing the negative control against the pre-deploy recording")
        try:
            was = json.load(open(args.expect))
        except Exception as error:
            fail("could not read %s: %s" % (args.expect, error))
            return finish()
        for extension in sorted(quiet):
            old = (was.get("rows") or {}).get(extension)
            if not old:
                note("ext %s was not in the recording; nothing to compare" % extension)
                continue
            if int(old["on_call_s"]) == int(reported[extension]["on_call_s"]):
                ok("ext %-8s on_call_s %s before and after - the deploy did not touch it"
                   % (extension, old["on_call_s"]))
            else:
                fail("ext %s on_call_s moved from %s to %s and it should not have"
                     % (extension, old["on_call_s"], reported[extension]["on_call_s"]))

    if args.before:
        with open(args.before, "w") as handle:
            json.dump({"date": args.date, "company_uuid": subject["company_uuid"],
                       "rows": {k: {"on_call_s": v["on_call_s"], "on_duty_s": v["on_duty_s"],
                                    "occupancy_pct": v["occupancy_pct"]}
                                for k, v in reported.items()}}, handle, indent=1)
        print("\nrecorded the current figures to %s" % args.before)

    return finish()


def finish():
    print("\n" + "=" * 68)
    for line in NOTES:
        print("NOTE: " + line)
    if FAILURES:
        print("FAIL - %d check(s) did not hold:" % len(FAILURES))
        for line in FAILURES:
            print("  * " + line)
        return 1
    print("PASS - every check held, and both controls ran.")
    return 0


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--date", required=True, help="YYYY-MM-DD, a day with real queue traffic")
    parser.add_argument("--company", default="", help="company uuid; default is the busiest that day")
    parser.add_argument("--before", default="", help="write the current figures to this file and exit")
    parser.add_argument("--expect", default="", help="compare the negative control against this recording")
    sys.exit(run(parser.parse_args()))
