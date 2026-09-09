#!/usr/bin/env python3
"""End-to-end test of queue routing against the LIVE picker on this host.

Seeds throwaway queues (company "ZZ-ROUTING-TEST", domain routingtest.local)
with fake agents on extensions no real person owns and no phone registers,
drives every routing rule through the running service on 127.0.0.1:9006, then
deletes everything it created. Touches no existing queue, agent or tier row.

Isolation matters and is deliberate:
  * each scenario gets its own extensions, so only the priority scenario
    shares a person between queues;
  * the skill scenarios ring together, so nobody is recorded as "already
    tried" and each round shows exactly who is eligible;
  * scenarios are separated by more than the 8 s a waiting caller stays
    alive, so an earlier test caller cannot hold anybody in a later one.
"""
import json
import sys
import time
import urllib.request
from bson import ObjectId
import pymongo

BASE = "http://127.0.0.1:9006/api/callcenter/queues"
DOMAIN = "routingtest.local"
CO = "ZZ-ROUTING-TEST"
ACC, SPA = "6aa0ed852a09c9ea8585d467", "6aa0ed852a09c9ea8585d470"

env = {}
for line in open("/opt/queue-agent-service/.env"):
    line = line.strip()
    if "=" in line and not line.startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip().strip('"').strip("'")
db = pymongo.MongoClient(env["MONGODB_URI"], serverSelectionTimeoutMS=8000)[env["MONGODB_DATABASE"]]

fail = 0
def ok(cond, msg):
    global fail
    print(("PASS  " if cond else "FAIL  ") + msg)
    if not cond:
        fail += 1

def member(ext, stars=None, tier=1):
    m = {"user_uuid": "u-" + ext, "extension": ext, "value": ext, "name": "Test " + ext, "tier": tier}
    if stars:
        m["skills"] = list(stars); m["skill_stars"] = dict(stars)
        m["skill_names"] = {ACC: "Accounting", SPA: "Spanish"}
    return m

def seed(name, ext, members, settings):
    qid = ObjectId()
    db.queues.insert_one({"_id": qid, "company_uuid": CO, "name": name, "extension": ext, "domain": DOMAIN,
                          "type": "QUEUE", "members": members, "settings": settings})
    for i, m in enumerate(members):
        detail = {"name": m["name"], "extension": m["extension"], "user_uuid": m["user_uuid"]}
        for key in ("skills", "skill_stars", "skill_names"):
            if key in m:
                detail[key] = m[key]
        db.agents.insert_one({"queue_uuid": qid, "name": "%s@%s" % (m["extension"], DOMAIN),
                              "contact": "user/%s@%s" % (m["extension"], DOMAIN), "type": "callback",
                              "user_detail": detail, "status": "Available", "state": "Waiting",
                              "last_bridge_end": 0, "talk_time": 0, "calls_answered": 0,
                              "last_offered_call": 0, "max_no_answer": 0, "wrap_up_time": 0})
        db.tiers.insert_one({"queue": str(qid), "agent": "%s@%s" % (m["extension"], DOMAIN),
                             "level": int(m.get("tier", 1)), "position": i, "state": "Ready"})
    return qid

def ask(qid, call_uuid, strategy="ring-all", skill=None):
    url = "%s/%s/agents?strategy=%s&call_uuid=%s&call_timeout=30" % (BASE, qid, strategy, call_uuid)
    if skill:
        url += "&skill=" + skill
    with urllib.request.urlopen(url, timeout=10) as r:
        return json.loads(r.read().decode())

def names(a):
    return sorted(x["name"].split("@")[0] for x in a.get("agents", []))

def order(a):
    return [x["name"].split("@")[0] for x in a.get("agents", [])]

t = int(time.time())
try:
    before = db.queues.count_documents({}), db.agents.count_documents({}), db.tiers.count_documents({})

    # ---------- steps 2, 3, 6: skills, best first, widening, the record ----------
    q1 = seed("ZZ Test Skills", "99900", [
        member("99101", {ACC: 5}, 1), member("99102", {ACC: 2}, 1),
        member("99103", None, 1), member("99104", {ACC: 4}, 2)],
        {"ring_strategy": {"value": {"value": "ring-all"}},
         "routing": {"required_skills": [ACC], "min_stars": 3, "evaluation": "ALL", "priority": 5},
         "escalation": {"enabled": True, "widen_after_seconds": 15}})

    a = ask(q1, "zz-a-%d" % t)
    ok(names(a) == ["99101"], "step 2: round 1 rings only the 3+ star holder in tier 1 (%s)" % names(a))
    ok("at 3+ stars" in a["reason"], "step 2: the reason names the bar")
    ok((a["routing"]["skills"], a["routing"]["bar"], a["routing"]["round"], a["routing"]["rounds"]) ==
       (["Accounting"], 3, 1, 3), "step 6: record says round 1 of 3 at 3+ stars (%s)" % a["routing"])
    ok(a["changes_in_seconds"] == 15, "step 3: the next round is announced 15s ahead")

    print("   ... waiting 16s for the first widening")
    time.sleep(16)
    b = ask(q1, "zz-a-%d" % t)
    ok(names(b) == ["99101", "99102", "99104"], "step 3: round 2 adds tier 2 and lowers the bar to 1 star (%s)" % names(b))
    ok(order(b)[0] == "99101", "step 3: still best rated first (%s)" % order(b))
    ok(b["routing"]["round"] == 2 and b["routing"]["bar"] == 1, "step 6: round 2 recorded")

    print("   ... waiting 16s for the requirement to drop")
    time.sleep(16)
    c = ask(q1, "zz-a-%d" % t)
    ok(names(c) == ["99101", "99102", "99103", "99104"], "step 3: round 3 drops the requirement (%s)" % names(c))
    ok(c["routing"]["dropped"] is True and "dropped" in c["reason"], "step 6: dropped recorded and explained")

    # ---------- step 4: the caller's own choice ----------
    q2 = seed("ZZ Test Language", "99901", [
        member("99201", {ACC: 5, SPA: 2}), member("99202", {SPA: 5}), member("99203", None)],
        {"ring_strategy": {"value": {"value": "ring-all"}}, "routing": {"priority": 5}})
    d = ask(q2, "zz-b-%d" % t, skill=SPA)
    ok(order(d) == ["99202", "99201"], "step 4: best Spanish first, the non-speaker held back (%s)" % order(d))
    ok(d["routing"]["caller"] == ["Spanish"], "step 6: the caller's choice is recorded")
    e = ask(q2, "zz-c-%d" % t)
    ok(names(e) == ["99201", "99202", "99203"], "step 4: no choice rings everybody, unchanged (%s)" % names(e))

    # the fix found by this test: only the caller's choice is dropped
    q3 = seed("ZZ Test Waive", "99902", [member("99301", {ACC: 5}), member("99302", {ACC: 2}), member("99303", None)],
              {"ring_strategy": {"value": {"value": "ring-all"}},
               "routing": {"required_skills": [ACC], "min_stars": 1, "evaluation": "ALL", "priority": 5}})
    f = ask(q3, "zz-d-%d" % t, skill=SPA)
    ok(names(f) == ["99301", "99302"], "step 4 fix: nobody speaks Spanish, so only that is dropped - Accounting still required (%s)" % names(f))
    ok(f["routing"]["caller_waived"] is True and f["routing"]["waived"] is False, "step 4 fix: recorded as the caller's choice waived, not the whole requirement")
    ok(f["routing"]["caller"] == ["Spanish"], "step 4 fix: the record still says what the caller asked for")
    q4 = seed("ZZ Test WaiveAll", "99903", [member("99401"), member("99402")],
              {"ring_strategy": {"value": {"value": "ring-all"}},
               "routing": {"required_skills": [ACC], "min_stars": 1, "evaluation": "ALL", "priority": 5}})
    g = ask(q4, "zz-e-%d" % t, skill=SPA)
    ok(names(g) == ["99401", "99402"] and g["routing"]["waived"] is True,
       "step 4 fix: when the queue's own skill is unheld too, everything is waived (%s)" % names(g))

    # ---------- step 5: priority between queues ----------
    print("   ... waiting 10s so the earlier test callers stop counting")
    time.sleep(10)
    vip = seed("ZZ Test VIP", "99904", [member("99501"), member("99502")],
               {"ring_strategy": {"value": {"value": "ring-all"}}, "routing": {"priority": 10}})
    sales = seed("ZZ Test Sales", "99905", [member("99501"), member("99503")],
                 {"ring_strategy": {"value": {"value": "ring-all"}}, "routing": {"priority": 1}})
    h = ask(sales, "zz-s1-%d" % t)
    ok(names(h) == ["99501", "99503"], "step 5: with nobody else waiting, Sales gets the shared person (%s)" % names(h))
    i = ask(vip, "zz-v1-%d" % t)
    ok(names(i) == ["99501", "99502"], "step 5: VIP is not held back by the lower-priority caller (%s)" % names(i))
    j = ask(sales, "zz-s2-%d" % t)
    ok(names(j) == ["99503"], "step 5: a new Sales caller is kept off the person VIP is ringing (%s)" % names(j))
    ok("held for a higher-priority caller in ZZ Test VIP" in j["reason"], "step 5: the reason says who it was kept for")
    ok(j["routing"]["held"] == 1 and j["routing"]["priority"] == 1, "step 6: the hold and the priority are recorded (%s)" % j["routing"])

    after = db.queues.count_documents({}), db.agents.count_documents({}), db.tiers.count_documents({})
    ok(after[0] - before[0] == 6, "only my 6 queues were added (%d -> %d)" % (before[0], after[0]))
finally:
    q = db.queues.delete_many({"company_uuid": CO}).deleted_count
    ag = db.agents.delete_many({"name": {"$regex": "@routingtest\\.local$"}}).deleted_count
    ti = db.tiers.delete_many({"agent": {"$regex": "@routingtest\\.local$"}}).deleted_count
    left = db.queues.count_documents({"company_uuid": CO}) + db.agents.count_documents({"name": {"$regex": "routingtest"}}) + db.tiers.count_documents({"agent": {"$regex": "routingtest"}})
    print("cleanup: removed %d queue(s), %d agent row(s), %d tier row(s); left behind %d (must be 0)" % (q, ag, ti, left))

print("FAILURES: %d" % fail if fail else "ALL PASS")
sys.exit(1 if fail else 0)
