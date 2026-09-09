#!/usr/bin/env python3
import json, sys
d=json.load(open('/tmp/gc-swagger.json'))
for name in sys.argv[1:]:
    if name not in d['definitions']:
        cand=[k for k in d['definitions'] if name.lower() in k.lower()]
        print(f"## {name}: NOT FOUND. candidates: {cand[:20]}"); continue
    m=d['definitions'][name]
    print(f"## {name} — {m.get('description','')[:120]}")
    for k,v in (m.get('properties') or {}).items():
        t=v.get('type') or (v.get('$ref','').split('/')[-1])
        if t=='array': t='array<'+(v['items'].get('$ref','').split('/')[-1] or v['items'].get('type',''))+'>'
        print(f"  {k}: {t} — {v.get('description','')[:110]}")
    print()
