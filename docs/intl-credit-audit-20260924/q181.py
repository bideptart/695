# Read-only query runner, executed ON 181 via ssh stdin. Refuses anything but SELECT/SHOW.
import json, re, sys, os, datetime, decimal
import pymysql
dsn = [l.split("=",1)[1].strip() for l in open("/opt/fs-xml-api-1.2.5/.env") if l.startswith("MYSQL_DSN=")][0]
m = re.match(r'^(\w+):(.+)@tcp\(([^)]+)\)/([^?]+)', dsn)
h, p = m.group(3).split(":")
import base64
sqls = json.loads(base64.b64decode(sys.argv[1]))
db = sqls.pop(0)
c = pymysql.connect(host=h, port=int(p), user=m.group(1), password=m.group(2), database=db or m.group(4),
                    cursorclass=pymysql.cursors.DictCursor, autocommit=True, read_timeout=60)
def conv(o):
    if isinstance(o, (datetime.datetime, datetime.date)): return str(o)
    if isinstance(o, decimal.Decimal): return str(o)
    if isinstance(o, bytes): return o.decode("utf8","replace")
    return str(o)
out = []
with c.cursor() as cur:
    cur.execute("SET SESSION TRANSACTION READ ONLY")
    for s in sqls:
        assert re.match(r"^\s*(select|show|explain)\b", s, re.I), s
        cur.execute(s)
        out.append(cur.fetchall())
print(json.dumps(out, default=conv))
