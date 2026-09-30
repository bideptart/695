#!/usr/bin/env python3
"""The queue report's new counts, run against the real database.

Read-only. Two checks: the expressions tenant-api now sends run on a real
tenant's call_history under this server's sql_mode, and they count correctly
over a synthetic set of records supplied as literals."""
import pymysql, sys

env = {}
for line in open("/var/www/prod/default-api/.env"):
    line = line.strip()
    if "=" in line and not line.startswith("#"):
        k, v = line.split("=", 1)
        env[k.strip()] = v.strip().strip('"').strip("'")
c = pymysql.connect(host=env.get("DB_HOST"), user=env.get("DB_USER") or env.get("DB_USERNAME"),
                    password=env.get("DB_PASSWORD"), port=int(env.get("DB_PORT") or 3306),
                    connect_timeout=8, cursorclass=pymysql.cursors.DictCursor)
cur = c.cursor()
fail = 0
def ok(cond, msg):
    global fail
    print(("PASS  " if cond else "FAIL  ") + msg)
    if not cond: fail += 1

cur.execute("SELECT @@sql_mode AS m"); print("   sql_mode:", cur.fetchone()["m"][:60], "...")
cur.execute("SELECT VERSION() AS v"); print("   mysql:", cur.fetchone()["v"])

ROUTED = "call_flow IS NOT NULL AND call_flow != '' AND JSON_VALID(call_flow)"
EXPR = """
  COUNT(DISTINCT CASE WHEN {r} THEN sipcall_id END) AS routed_calls,
  COUNT(DISTINCT CASE WHEN {r} AND bridge_uuid IS NOT NULL AND bridge_uuid != '' AND CAST(JSON_EXTRACT(call_flow, '$.round') AS UNSIGNED) = 1 THEN sipcall_id END) AS answered_first_round,
  COUNT(DISTINCT CASE WHEN {r} AND JSON_EXTRACT(call_flow, '$.dropped') = true THEN sipcall_id END) AS skill_dropped,
  COUNT(DISTINCT CASE WHEN {r} AND CAST(JSON_EXTRACT(call_flow, '$.held') AS UNSIGNED) > 0 THEN sipcall_id END) AS held_for_priority
""".format(r=ROUTED)

# 1. it runs on a real tenant table
cur.execute("SELECT table_schema AS s FROM information_schema.tables WHERE table_name = 'call_history' LIMIT 1")
db = cur.fetchone()["s"]
cur.execute("SELECT forward_value AS queue_uuid, %s FROM `%s`.call_history WHERE forward_type = 'QUEUE' GROUP BY forward_value LIMIT 5"
            % (EXPR, db))
rows = cur.fetchall()
ok(True, "runs on a real tenant table (%s): %d queue row(s), e.g. %s" % (db, len(rows), rows[0] if rows else "none yet"))
ok(all(r["routed_calls"] == 0 for r in rows), "no existing call is miscounted as routed (records start from now)")

# 2. it counts correctly over known records
sample = """
SELECT * FROM (
  SELECT 'c1' AS sipcall_id, 'b' AS bridge_uuid, '{"round":1,"dropped":false,"held":0}' AS call_flow
  UNION ALL SELECT 'c2', 'b', '{"round":2,"dropped":false,"held":1}'
  UNION ALL SELECT 'c3', 'b', '{"round":3,"dropped":true,"held":0}'
  UNION ALL SELECT 'c4', '',  '{"round":1,"dropped":false,"held":0}'
  UNION ALL SELECT 'c5', 'b', NULL
  UNION ALL SELECT 'c6', 'b', 'not json'
) t
"""
cur.execute("SELECT %s FROM (%s) x" % (EXPR, sample))
r = cur.fetchone()
ok(r["routed_calls"] == 4, "routed_calls counts only valid records, ignoring NULL and broken JSON (%s)" % r["routed_calls"])
ok(r["answered_first_round"] == 1, "answered_first_round counts round 1 that actually bridged, not the unanswered one (%s)" % r["answered_first_round"])
ok(r["skill_dropped"] == 1, "skill_dropped counts the widened-past call (%s)" % r["skill_dropped"])
ok(r["held_for_priority"] == 1, "held_for_priority counts the call that waited for a person (%s)" % r["held_for_priority"])

print("FAILURES: %d" % fail if fail else "ALL PASS")
sys.exit(1 if fail else 0)
