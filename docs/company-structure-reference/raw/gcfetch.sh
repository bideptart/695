#!/bin/bash
# Fetch a Genesys Cloud Resource Center article and extract visible text.
slug="$1"
out="/tmp/gchelp/$slug.txt"
if [ ! -s "$out" ]; then
  timeout 60 curl -sSL -A "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/120 Safari/537.36" \
    -o "/tmp/gchelp/$slug.html" "https://help.genesys.cloud/articles/$slug/" || exit 1
  python3 - "$slug" <<'PY' > "$out"
import re,html,sys
s=sys.argv[1]
h=open(f'/tmp/gchelp/{s}.html',encoding='utf-8',errors='replace').read()
t=re.sub(r'<script.*?</script>','',h,flags=re.S)
t=re.sub(r'<style.*?</style>','',t,flags=re.S)
t=re.sub(r'</(p|li|h[1-6]|tr|div)>','\n',t)
t=re.sub(r'<[^>]+>',' ',t)
t=html.unescape(t)
t='\n'.join(l.strip() for l in t.split('\n') if l.strip())
print(re.sub(r'[ \t]+',' ',t))
PY
fi
cat "$out"
