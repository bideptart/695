import json, sys, pymysql
S = sys.argv[1]
c = pymysql.connect(host="127.0.0.1", port=33997, user="root", password="auditpw", database="mcmdp", autocommit=True)
plans, companies, ledger = json.load(open(S + "/meta.json"))
rates = json.load(open(S + "/rates.json"))[0]
cur = c.cursor()
cur.execute("SET SESSION sql_mode=''")
for t in ("call_rates", "plans", "companies", "users", "providers", "company_addons", "usage_meter"):
    cur.execute("DELETE FROM " + t)
for p in plans:
    cur.execute("INSERT INTO plans (uuid, plan_name, outbound_ratecard_uuid, call_countries, intl_pool_minutes, intl_pool_countries) VALUES (%s,%s,%s,%s,%s,%s)",
                (p["uuid"], p["plan_name"], p["outbound_ratecard_uuid"], p["call_countries"], p["intl_pool_minutes"], p["intl_pool_countries"]))
batch = [(r["id"], r["ratecard_uuid"], r["dialprefix"], r["alpha2code"], r["type"], r["rate"], r["status"], r["billingblock"], r["progressiveblock"]) for r in rates]
for i in range(0, len(batch), 5000):
    cur.executemany("INSERT INTO call_rates (id, ratecard_uuid, dialprefix, alpha2code, type, rate, status, billingblock, progressiveblock) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s)", batch[i:i+5000])
cur.execute("INSERT INTO providers (uuid, name, host_ip_outbound, add_prefix, remove_prefix, status, type, providerID) VALUES "
            "('60bde841-28fd-4356-b056-906e57d93ec8','Ucaas Callcenter','38.147.130.91','77701','','A','CALL',1)")
pid = {p["plan_name"]: p["uuid"] for p in plans}
# Synthetic audit companies only (no customer rows copied)
T = [("AUD-ZERO", "0", "0", "Ultimate"), ("AUD-RICH", "20", "5", "Ultimate"), ("AUD-NULL", None, None, "Ultimate"),
     ("AUD-WALLET", "0", "3", "Ultimate"), ("AUD-NEGCRED", "-4", "5", "Ultimate"), ("AUD-NEGSUM", "-4", "2", "Ultimate"),
     ("AUD-POOL0", "0", "0", "Business phone Standard"), ("AUD-POOLLEFT", "0", "0", "Business phone Standard")]
for i, (u, cr, am, plan) in enumerate(T):
    cur.execute("INSERT INTO companies (uuid, name, db_name, plan_uuid, credits, amount, licenses, plan_start_date) VALUES (%s,%s,%s,%s,%s,%s,1,'2026-09-01')",
                (u, u, "mcm_90000%02d" % i, pid[plan], cr, am))
    cur.execute("INSERT INTO users (uuid, extension, first_name, last_name, caller_id, company_uuid, status) VALUES (%s,'1000','Audit','User','16465551234',%s,'ACTIVE')",
                ("U-" + u, u))
cur.execute("INSERT INTO usage_meter (db_name, call_history_id, company_uuid, start_stamp, klass, covered_min) VALUES ('mcm_9000006', 1, 'AUD-POOL0', '2026-09-10', 'POOL', 2000.00)")
cur.execute("INSERT INTO usage_meter (db_name, call_history_id, company_uuid, start_stamp, klass, covered_min) VALUES ('mcm_9000007', 1, 'AUD-POOLLEFT', '2026-09-10', 'POOL', 1999.00)")
cur.execute("SELECT count(*) FROM call_rates"); print("rates", cur.fetchone())
cur.execute("SELECT uuid, db_name, credits, amount FROM companies"); print(cur.fetchall())
