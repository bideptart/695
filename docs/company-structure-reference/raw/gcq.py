#!/usr/bin/env python3
"""Query the Genesys Cloud public swagger for operations matching a path regex."""
import json, re, sys, functools

@functools.lru_cache(maxsize=1)
def spec():
    return json.load(open('/tmp/gc-swagger.json'))

def main():
    pat = re.compile(sys.argv[1], re.I)
    show_desc = '-d' in sys.argv
    d = spec()
    n = 0
    for path, ops in sorted(d['paths'].items()):
        if not pat.search(path):
            continue
        for verb, op in ops.items():
            if verb not in ('get','post','put','patch','delete'):
                continue
            n += 1
            print(f"{verb.upper():6} {path}\n       opId={op.get('operationId')}  perms={[p for p in op.get('x-inin-requires-permissions',{}).get('permissions',[])] if isinstance(op.get('x-genesys-requires-permissions'),dict) else ''}")
            if show_desc:
                s = (op.get('summary') or '').strip()
                if s: print(f"       :: {s}")
    print(f"--- {n} operations ---", file=sys.stderr)

main()
