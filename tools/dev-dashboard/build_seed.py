#!/usr/bin/env python3
"""Builds seed.json for the dashboard from an audit folder and items.py."""
import json,sys,os,glob
here=os.path.dirname(os.path.abspath(__file__))
audit_dir=sys.argv[1] if len(sys.argv)>1 else os.path.join(here,"audit-2026-09-26")
audit_date=sys.argv[2] if len(sys.argv)>2 else "2026-09-26"
MODS=[]
def mod(key,name,ready,purpose,readywhy,short,rows,p0,p1,group="product"):
    MODS.append(dict(key=key,name=name,ready=ready,purpose=purpose,why=readywhy,short=short,group=group,p0=p0,p1=p1,
        features=[dict(name=r[0],fe=r[1],be=r[2],w=r[3],state=r[4],missing=r[5],change=r[6] if len(r)>6 else "") for r in rows]))
for f in sorted(glob.glob(os.path.join(audit_dir,"g*.py"))): exec(open(f).read(),{"mod":mod,"N":None})
sys.path.insert(0,audit_dir); from sec_findings import SEC
sys.path.insert(0,here); from items import I
order=["onb","co","ppl","rbac","pbx","num","camp","cc","crm","inbox","ai","sms","notif","bill","meet","rep","dash","mob","sa","sec","hostsec","data","rel","relia","comp"]
MODS.sort(key=lambda m: order.index(m["key"]) if m["key"] in order else 99)
items=[dict(id=a,module=b,priority=c,title=d,todo=e,proof=f,status=g,note=h) for a,b,c,d,e,f,g,h in I]
keys={m["key"] for m in MODS}; bad=[i["id"] for i in items if i["module"] not in keys]
assert not bad, bad
ids=[i["id"] for i in items]; assert len(ids)==len(set(ids))
seed=dict(audit=dict(date=audit_date,modules=MODS,security=[dict(sev=s[0],title=s[1],detail=s[2],change=s[3],fix=s[4]) for s in SEC]),items=items)
json.dump(seed,open(os.path.join(here,"seed.json"),"w"),indent=1)
print(len(MODS),"modules",sum(len(m["features"]) for m in MODS),"features",len(items),"items")
