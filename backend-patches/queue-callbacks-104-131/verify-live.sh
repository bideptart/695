#!/usr/bin/env bash
# Probes for mcm:queue-callbacks:v1 on the backend host. Run ON the host.
# Every probe carries no credentials, so nothing is read or written: a route that
# exists answers its auth refusal (401), a route that does not answers 404.
#
#   bash verify-live.sh           # exits 0 when both halves are live
#   bash verify-live.sh campaign  # only the campaign-api half
#   bash verify-live.sh gateway   # only the default-api half
set -u
WHICH="${1:-both}"
CAMP="http://127.0.0.1:3008/api/v1/campaign"
GATE="http://127.0.0.1:3000/api/call-queue"
fails=0

probe() { # label url expected-code expected-body-fragment [auth header]
  local label="$1" url="$2" want="$3" frag="$4" auth="${5:-}"
  local out code body
  out=$(curl -s -m 8 -X POST -H "Content-Type: application/json" ${auth:+-H "$auth"} -d '{}' -w $'\n%{http_code}' "$url")
  code="${out##*$'\n'}"; body="${out%$'\n'*}"
  if [ "$code" = "$want" ] && [[ "$body" == *"$frag"* ]]; then
    printf "  PASS  %-46s %s\n" "$label" "$code"
  else
    printf "  FAIL  %-46s %s %s\n" "$label" "$code" "$(echo "$body" | tr -s "\n" " " | cut -c1-90)"; fails=$((fails+1))
  fi
}

if [ "$WHICH" != "gateway" ]; then
  echo "campaign-api (:3008)"
  probe "existing route still answers (control)"     "$CAMP/queue/agent/duty/list"  401 "Missing required headers"
  probe "queue/callbacks/list is routed"             "$CAMP/queue/callbacks/list"   401 "Missing required headers"
  probe "queue/callbacks/cancel is routed"           "$CAMP/queue/callbacks/cancel" 401 "Missing required headers"
fi
if [ "$WHICH" != "campaign" ]; then
  echo "default-api (:3000)"
  probe "existing route still answers (control)"     "$GATE/queue-involvement" 401 "" "Authorization: Bearer a.b.c"
  probe "/api/call-queue/callbacks/list is routed"   "$GATE/callbacks/list"    401 "" "Authorization: Bearer a.b.c"
  probe "/api/call-queue/callbacks/cancel is routed" "$GATE/callbacks/cancel"  401 "" "Authorization: Bearer a.b.c"
fi
[ "$fails" -eq 0 ] && echo "ALL PASS" || echo "$fails FAILED"
exit "$fails"
