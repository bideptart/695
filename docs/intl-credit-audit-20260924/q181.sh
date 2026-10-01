#!/bin/bash
# usage: q181.sh <db or ''> <sql>...   read-only, runs on 181
A=$(python3 -c 'import json,sys,base64; print(base64.b64encode(json.dumps(sys.argv[1:]).encode()).decode())' "$@")
P=$(base64 -w0 $SCRATCH/q181.py)
ssh mcm-api-new "python3 -c 'import base64,sys;exec(base64.b64decode(\"$P\"))' $A"
