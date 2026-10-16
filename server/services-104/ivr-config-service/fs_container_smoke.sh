#!/usr/bin/env bash
# Loads the rendered menus into a throwaway FreeSWITCH - the same image the live
# switch runs - with NO network at all, and drives calls through them on a
# loopback channel: the menu loads, the prompts play, a key press transfers,
# a wrong key plays the invalid prompt. Nothing here can reach the live switch:
# --network none, read-only mounts, removed by exact name at the end.
#
#   fs_container_smoke.sh <scratch-dir-with-ivr.conf.xml-index.json-sounds> <stamp>
set -uo pipefail
S=$1; STAMP=$2
C=ivrfix-fs-smoke-$STAMP
IMAGE_ID=$(docker inspect mcm-freeswitch --format '{{.Image}}' 2>/dev/null || true)
[ -n "$IMAGE_ID" ] || { echo "   SKIP: cannot read the live switch's image id"; exit 0; }
cleanup() { docker rm -fv "$C" >"$S/fs-smoke-rm.log" 2>&1 || true; }
trap cleanup EXIT

docker run -d --name "$C" --network none --memory 512m --cpus 1 \
  -v "$S/ivr.conf.xml:/etc/freeswitch/autoload_configs/ivr.conf.xml:ro" \
  -v "$S/sounds:$S/sounds:ro" \
  -v /etc/freeswitch/sounds/en:/etc/freeswitch/sounds/en:ro \
  "$IMAGE_ID" >"$S/fs-smoke.cid" || { echo "   FAIL: test switch did not start"; exit 1; }
for _ in $(seq 1 60); do
  docker exec "$C" fs_cli -x status 2>/dev/null | grep -q "is ready" && break
  sleep 2
done
docker exec "$C" fs_cli -x status 2>/dev/null | grep -q "is ready" || { echo "   FAIL: test switch not ready"; exit 1; }
docker exec "$C" fs_cli -x 'load mod_shout' >"$S/fs-smoke-shout.log" 2>&1

fs() { docker exec "$C" fs_cli -x "$1"; }
run() {  # run <menu> <digits...>; prints the call's log lines
  local menu=$1; shift
  local uuid
  uuid=$(fs "originate {origination_caller_id_number=15550001111}loopback/9196/default &ivr($menu)" | awk '/^\+OK/{print $2}')
  [ -n "$uuid" ] || return 1
  sleep 2
  # A wrong key costs the 3 s inter-digit wait, the invalid prompt and the menu
  # prompt again. On this loopback test channel a key injected while those
  # replay was not picked up, so the next key waits until the menu listens
  # again. (Barge-in on a real phone is part of the window's test calls.)
  local n=$#
  for d in "$@"; do
    fs "uuid_recv_dtmf $uuid $d" >"$S/fs-smoke-dtmf.log"
    n=$((n-1)); if [ $n -gt 0 ]; then sleep 10; else sleep 4; fi
  done
  sleep 1; fs "uuid_kill $uuid" >"$S/fs-smoke-kill.log" 2>&1
  docker exec "$C" sh -c "grep -F '$uuid' /var/log/freeswitch/freeswitch.log"
}

PLAN=$(python3 -I - "$S/index.json" <<'PY'
import json, sys
ix = json.load(open(sys.argv[1]))
def key_with_transfer(m):
    for d, p in sorted(m["entries"].items()):
        if len(d) == 1 and d.isdigit() and "transfer:" in p:
            return d
def free_digit(m):
    for d in "9876543210":
        if d not in m["entries"]:
            return d
picks = []
for tag, test in (("welcome", lambda m: m["greet_long"].startswith("file_string://")),
                  ("stock", lambda m: "mcm-default" in m["greet_long"]),
                  ("silence", lambda m: m["greet_long"].startswith("silence_stream://")),
                  ("plain", lambda m: m["greet_long"].startswith("/"))):
    for m in ix:
        if test(m) and key_with_transfer(m):
            picks.append((tag, m["menu"], key_with_transfer(m), free_digit(m) or ""))
            break
for p in picks:
    print(" ".join(p))
PY
)
fails=0
while read -r tag menu key bad; do
  [ -n "$tag" ] || continue
  log=$(run "$menu" ${bad:+$bad} "$key")
  ok=1
  echo "$log" | grep -q "Executing IVR menu" || ok=0
  echo "$log" | grep -q "done playing file" || ok=0
  echo "$log" | grep -q "Transfer .* to XML\[" || ok=0
  if [ -n "$bad" ]; then echo "$log" | grep -q "caught invalid input $bad" || ok=0; fi
  echo "$log" | grep -q -E "\[ERR\].*(Can't open|Invalid file|cannot open)" && ok=0
  if [ $ok = 1 ]; then
    echo "   PASS  $tag menu ${menu:0:8}: prompt played, wrong key '$bad' -> invalid prompt, key $key -> transfer"
  else
    echo "   FAIL  $tag menu ${menu:0:8}"; fails=$((fails+1))
    echo "$log" | grep -E "ERR|WARNING|Executing IVR|done playing|Transfer|invalid" | sed -E 's/[0-9a-f]{8}-[0-9a-f-]{27}/<id>/g' | cut -c1-200 | head -12
  fi
done <<<"$PLAN"
[ -n "$PLAN" ] || { echo "   FAIL: no menu suitable for the smoke test"; exit 1; }
exit $fails
