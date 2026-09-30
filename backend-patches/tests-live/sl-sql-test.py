#!/usr/bin/env python3
"""The per-queue service-level SQL, run on the production database (read-only).
Proves the CASE the patch builds is valid MySQL under ANSI_QUOTES, is injection
safe by construction, and counts correctly for two queues with different targets."""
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

# the exact expression the patch builds, including a hostile "uuid"
levels = {"qA": 20, "qB": 45, "q';DROP TABLE call_history;--": 30, "qC": 9999, "qD": 0}
pairs = [[re.sub(r"[^A-Za-z0-9_-]", "", str(u)), int(s or 0)] for u, s in levels.items()]
pairs = [[u, max(1, min(600, s))] for u, s in pairs if u and s > 0]
case = "CASE forward_value " + " ".join("WHEN '%s' THEN %d" % (u, s) for u, s in pairs) + " ELSE 20 END"
print("   built CASE:", case)
ok("DROP TABLE" not in case and ";" not in case, "a hostile queue id cannot reach the SQL (%s)" % [p[0] for p in pairs])
ok(any(p == ["qC", 600] for p in pairs) and all(p[0] != "qD" for p in pairs), "targets are clamped to 1-600 and zero is ignored")

sample = """
SELECT * FROM (
  SELECT 'qA' AS forward_value, 'c1' AS sipcall_id, 10 AS billsec, '12' AS waitsec
  UNION ALL SELECT 'qA','c2',10,'25'
  UNION ALL SELECT 'qA','c3',0,'5'
  UNION ALL SELECT 'qB','c4',10,'30'
  UNION ALL SELECT 'qB','c5',10,'50'
  UNION ALL SELECT 'qZ','c6',10,'19'
) t"""
cur.execute("""SELECT forward_value AS queue_uuid,
  MAX({case}) AS service_level_seconds,
  COUNT(DISTINCT CASE WHEN COALESCE(billsec,0) > 0 THEN sipcall_id END) AS answered_calls,
  COUNT(DISTINCT CASE WHEN COALESCE(billsec,0) > 0 AND waitsec IS NOT NULL AND waitsec != '' AND CAST(waitsec AS UNSIGNED) <= ({case}) THEN sipcall_id END) AS answered_within_target
  FROM ({s}) x GROUP BY forward_value ORDER BY forward_value""".format(case=case, s=sample))
rows = {r["queue_uuid"]: r for r in cur.fetchall()}
ok(rows["qA"]["service_level_seconds"] == 20 and rows["qA"]["answered_within_target"] == 1 and rows["qA"]["answered_calls"] == 2,
   "queue A (20s target): 1 of 2 answered calls inside it, the unanswered one ignored (%s)" % rows["qA"])
ok(rows["qB"]["service_level_seconds"] == 45 and rows["qB"]["answered_within_target"] == 1,
   "queue B (45s target): the 30s call counts, the 50s call does not (%s)" % rows["qB"])
ok(rows["qZ"]["service_level_seconds"] == 20 and rows["qZ"]["answered_within_target"] == 1,
   "a queue with no target keeps the platform's 20 seconds (%s)" % rows["qZ"])
print("   percentages: qA %.1f%%  qB %.1f%%" % (rows["qA"]["answered_within_target"]/rows["qA"]["answered_calls"]*100,
                                                rows["qB"]["answered_within_target"]/rows["qB"]["answered_calls"]*100))
print("FAILURES: %d" % fail if fail else "ALL PASS")
sys.exit(1 if fail else 0)
