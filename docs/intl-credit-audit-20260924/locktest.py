import sys, time, threading, pymysql
sys.path.insert(0, ".")
from http_sweep import req
table = sys.argv[1]; dest = sys.argv[2]; dom = sys.argv[3]
c = pymysql.connect(host="127.0.0.1", port=33997, user="root", password="auditpw", database="mcmdp", autocommit=True)
cur = c.cursor()
cur.execute("LOCK TABLES %s WRITE" % table)
for port in (19102, 19101):
    t = time.time()
    try:
        b, _ = req(port, dest, dom, "dialled")
        out = "refused" if b"INSUFFICIENT_INTL_CREDIT" in b else ("carrier" if b"external-carrier" in b else "other:" + b[:80].decode())
    except Exception as e:
        out = "ERROR %s" % e
    print("lock=%s port=%d dest=%s -> %s in %.2fs" % (table, port, dest, out, time.time() - t))
cur.execute("UNLOCK TABLES")
