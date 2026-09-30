#!/usr/bin/env python3
"""The short-abandon floor and the client's own formula, on the production database (read-only)."""
import pymysql, re, sys
env = {}
for line in open("/var/www/prod/default-api/.env"):
    line = line.strip()
    if "=" in line and not line.startswith("#"):
        k, v = line.split("=", 1); env[k.strip()] = v.strip().strip('"').strip("'")
c = pymysql.connect(host=env.get("DB_HOST"), user=env.get("DB_USER") or env.get("DB_USERNAME"),
                    password=env.get("DB_PASSWORD"), port=int(env.get("DB_PORT") or 3306),
                    connect_timeout=8, cursorclass=pymysql.cursors.DictCursor)
cur = c.cursor(); fail = 0
def ok(cond, msg):
    global fail
    print(("PASS  " if cond else "FAIL  ") + msg)
    if not cond: fail += 1

sa = "CASE forward_value WHEN 'qA' THEN 5 WHEN 'qB' THEN 0 ELSE 5 END"
sl = "CASE forward_value WHEN 'qA' THEN 20 WHEN 'qB' THEN 20 ELSE 20 END"
short = "direction = 'Inbound' AND is_voicemail = 0 AND COALESCE(billsec, 0) = 0 AND CAST(COALESCE(NULLIF(waitsec, ''), '0') AS UNSIGNED) < (%s)" % sa
sample = """SELECT * FROM (
  SELECT 'qA' AS forward_value, 'c1' AS sipcall_id, 'Inbound' AS direction, 0 AS is_voicemail, 30 AS billsec, '10' AS waitsec, 'b' AS bridge_uuid
  UNION ALL SELECT 'qA','c2','Inbound',0,30,'25','b'
  UNION ALL SELECT 'qA','c3','Inbound',0,0,'3',''
  UNION ALL SELECT 'qA','c4','Inbound',0,0,'40',''
  UNION ALL SELECT 'qA','c5','Inbound',0,0,'',''
  UNION ALL SELECT 'qB','c6','Inbound',0,0,'2',''
  UNION ALL SELECT 'qB','c7','Inbound',0,30,'15','b'
) t"""
cur.execute("""SELECT forward_value AS queue_uuid,
  COUNT(DISTINCT sipcall_id) AS total_calls,
  COUNT(DISTINCT CASE WHEN billsec = 0 AND direction = 'Inbound' AND is_voicemail = 0 AND NOT ({short}) THEN sipcall_id END) AS missed_calls,
  COUNT(DISTINCT CASE WHEN {short} THEN sipcall_id END) AS short_abandons,
  COUNT(DISTINCT CASE WHEN direction = 'Inbound' AND is_voicemail = 0 AND billsec > 0 THEN sipcall_id END) AS answered_calls,
  COUNT(DISTINCT CASE WHEN COALESCE(billsec,0) > 0 AND waitsec IS NOT NULL AND waitsec != '' AND CAST(waitsec AS UNSIGNED) <= ({sl}) THEN sipcall_id END) AS answered_within_target
  FROM ({s}) x GROUP BY forward_value ORDER BY forward_value""".format(short=short, sl=sl, s=sample))
rows = {r["queue_uuid"]: r for r in cur.fetchall()}
a = rows["qA"]
ok((a["total_calls"], a["answered_calls"], a["missed_calls"], a["short_abandons"]) == (5, 2, 1, 2),
   "queue A (5s floor): 5 offered, 2 answered, 1 real abandon (40s), 2 short (3s and blank) - %s" % a)
counted = a["answered_calls"] + a["missed_calls"]
ok(counted == 3 and round(a["answered_within_target"] / counted * 1000) / 10 == 33.3,
   "service level over the calls genuinely offered: 1 within 20s of 3 counted = 33.3%%, exactly the client's formula")
ok(round(a["missed_calls"] / counted * 1000) / 10 == 33.3, "abandon rate 33.3%% over the same base")
b = rows["qB"]
ok((b["missed_calls"], b["short_abandons"]) == (1, 0), "queue B (floor 0 = count everything): the 2s hang-up is a real abandon - %s" % b)
cur.execute("SELECT table_schema AS s FROM information_schema.tables WHERE table_name='call_history' LIMIT 1"); db = cur.fetchone()["s"]
cur.execute("SELECT COUNT(DISTINCT CASE WHEN %s THEN sipcall_id END) AS n FROM `%s`.call_history WHERE forward_type='QUEUE'" % (short, db))
ok(True, "runs on a real tenant table (%s): %s short hang-ups on record" % (db, cur.fetchone()["n"]))
print("FAILURES: %d" % fail if fail else "ALL PASS"); sys.exit(1 if fail else 0)
