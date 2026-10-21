#!/usr/bin/env python3
"""MCM_INBOUND_CAMPAIGN_STRATEGY_V1 - read-only look at the live data.

    python3 live_probe.py [/opt/queue-agent-service/.env]

For every campaign queue whose campaign takes calls IN (dialMethod INBOUND or
BLENDED): its ring strategy, who is Available on the queue, and who is on the
campaign's join list (campaign_event_logs). After the patch a customer ringing
in is offered only people who are in BOTH; somebody Available on the queue but
not on the join list is left out. Nothing is written.
"""
import os
import sys

ENV = sys.argv[1] if len(sys.argv) > 1 else "/opt/queue-agent-service/.env"


def read_env(path):
    out = {}
    try:
        with open(path) as fh:
            for line in fh:
                line = line.strip()
                if line and not line.startswith("#") and "=" in line:
                    k, v = line.split("=", 1)
                    out[k.strip()] = v.strip().strip('"').strip("'")
    except OSError as e:
        print("   probe: cannot read %s (%s)" % (path, e))
    return out


def main():
    env = read_env(ENV)
    uri = env.get("MONGODB_URI") or os.environ.get("MONGODB_URI")
    if not uri:
        print("   probe: MONGODB_URI not found - skipped")
        return 0
    try:
        import pymongo
        from bson import ObjectId
    except ImportError:
        print("   probe: pymongo not installed - skipped")
        return 0
    db = pymongo.MongoClient(uri, serverSelectionTimeoutMS=3000)[env.get("MONGODB_DATABASE", "mycountrymobile_db")]
    camps = {str(c["_id"]): c for c in db.campaigns.find(
        {"dialMethod": {"$in": ["INBOUND", "BLENDED", "Inbound", "Blended"]}}, {"name": 1, "dialMethod": 1, "status": 1})}
    if not camps:
        print("   probe: no Inbound / Blended campaigns")
        return 0
    queues = list(db.queues.find({"type": "CAMPAIGN", "campaign_uuid": {"$in": list(camps)}},
                                 {"name": 1, "campaign_uuid": 1, "settings.ring_strategy": 1}))
    for q in queues:
        cid = str(q.get("campaign_uuid") or "")
        rs = ((q.get("settings") or {}).get("ring_strategy") or {})
        strategy = rs.get("value") if isinstance(rs, dict) else rs
        avail = []
        for a in db.agents.find({"queue_uuid": {"$in": [str(q["_id"]), q["_id"]]}},
                                {"name": 1, "status": 1, "user_detail.user_uuid": 1}):
            if str(a.get("status") or "") == "Available":
                avail.append((str(a.get("name") or "").split("@")[0], str((a.get("user_detail") or {}).get("user_uuid") or "")))
        joined = set()
        for doc in db.campaign_event_logs.find({"campaignDetail.campaignId": cid}, {"userDetail.user_uuid": 1}):
            for p in doc.get("userDetail") or []:
                if isinstance(p, dict) and p.get("user_uuid"):
                    joined.add(str(p["user_uuid"]))
        both = [ext for ext, u in avail if u in joined]
        left = [ext for ext, u in avail if u not in joined]
        print("   probe: %s (%s, %s) queue %s strategy=%s: Available %s, joined+Available %s%s" % (
            camps[cid].get("name"), camps[cid].get("dialMethod"), camps[cid].get("status") or "-", q["_id"], strategy,
            [e for e, _ in avail] or "nobody", both or "nobody",
            (" - LEFT OUT after the patch (not on the join list): %s" % left) if left else ""))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main())
    except Exception as e:  # a probe never fails the kit
        print("   probe: could not read the database (%s) - skipped" % str(e)[:200])
        sys.exit(0)
