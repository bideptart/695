#!/usr/bin/env bash
# nginx -t against a full COPY of /etc/nginx with the interim guard applied.
# All paths in the copy (includes, logs, pid, symlinks) point into the copy, so
# the test reads the live tree once and writes nothing outside the temp dir.
# usage: nginx-copy-t.sh <kit dir> <out dir for the patched 695-api.conf + diff>
set -euo pipefail
KIT="$1"; OUT="$2"
T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
cp -a /etc/nginx "$T/nginx"; mkdir -p "$T/log"
# sites-enabled symlinks point at /etc/nginx/...; re-point them into the copy
for l in "$T"/nginx/sites-enabled/*; do
  if [ -L "$l" ]; then tgt="$(readlink "$l")"; rm "$l"; ln -s "${tgt/#\/etc\/nginx/$T/nginx}" "$l"; fi
done
grep -rlZ -e /etc/nginx -e /var/log/nginx -e /run/nginx.pid "$T/nginx" | xargs -0 -r sed -i \
  -e "s#/etc/nginx/#$T/nginx/#g" -e "s#/var/log/nginx/#$T/log/#g" -e "s#/run/nginx.pid#$T/nginx.pid#g"
cp "$KIT/nginx/695-media-path-guard.conf" "$T/nginx/snippets/695-media-path-guard.conf"
cp "$T/nginx/sites-available/695-api.conf" "$T/before.conf"
if grep -q MCM_MEDIA_PATH_FIX_V1 "$T/nginx/sites-available/695-api.conf"; then
  echo "  live 695-api.conf is ALREADY patched (nginx-interim is installed) - validating the live config as-is"
  nginx -t -q -e "$T/log/error.log" -p "$T/" -c "$T/nginx/nginx.conf" 2>"$T/q.err" \
    || { echo "FAIL: nginx -t on the live (already-patched) copy"; cat "$T/q.err"; exit 1; }
  mkdir -p "$OUT"
  sed "s#$T/nginx/snippets/#/etc/nginx/snippets/#" "$T/nginx/sites-available/695-api.conf" > "$OUT/695-api.conf.patched"
  : > "$OUT/695-api.conf.diff"
  echo "  host nginx -t on the already-patched live copy: ok"
  exit 0
fi
python3 "$KIT/nginx/patch_nginx.py" "$T/nginx/sites-available/695-api.conf" "$T/nginx/snippets/695-media-path-guard.conf"
# second run must refuse (already patched)
if python3 "$KIT/nginx/patch_nginx.py" "$T/nginx/sites-available/695-api.conf" "$T/nginx/snippets/695-media-path-guard.conf" 2>"$T/second.err"; then
  echo "FAIL: patcher did not refuse an already-patched file"; exit 1
fi
echo "  patcher refuses a second run: ok ($(cat "$T/second.err"))"
nginx -t -e "$T/log/error.log" -p "$T/" -c "$T/nginx/nginx.conf" 2>&1 | sed "s#$T#<copy>#g; s/^/  [host nginx -t on copy] /"
nginx -t -q -e "$T/log/error.log" -p "$T/" -c "$T/nginx/nginx.conf" 2>"$T/q.err" || { echo "FAIL: nginx -t on the copy"; exit 1; }
mkdir -p "$OUT"
# the version that goes live names the live snippet path
sed "s#$T/nginx/snippets/#/etc/nginx/snippets/#" "$T/nginx/sites-available/695-api.conf" > "$OUT/695-api.conf.patched"
diff -u --label 695-api.conf --label 695-api.conf.patched "$T/before.conf" "$OUT/695-api.conf.patched" > "$OUT/695-api.conf.diff" || true
echo "  host nginx -t on copy: ok"
