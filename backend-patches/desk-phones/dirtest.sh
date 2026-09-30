#!/usr/bin/env bash
# Exercise a directory service instance the way FreeSWITCH does, and print
# what matters: the password prefix and the caller name each login gets.
#   dirtest.sh <port>
set -u
PORT="${1:-9001}"
D="1785851118409.mycountrymobile.com"     # Anu's company (has a Yealink on 1000, room 2002)
T="1785312032037.mycountrymobile.com"     # TestersCompany2 (has person 1000, no devices)

ask() { # label domain user action [extra]
  local label="$1" dom="$2" user="$3" action="$4" extra="${5:-}"
  local out
  out=$(curl -s -X POST "http://127.0.0.1:$PORT/" \
      --data-urlencode "section=directory" --data-urlencode "action=$action" \
      --data-urlencode "domain=$dom" --data-urlencode "user=$user" \
      --data-urlencode "sip_auth_username=$user" --data-urlencode "key_value=$dom" $extra)
  local pw name found
  pw=$(printf '%s' "$out" | grep -o 'name="password" value="[^"]*"' | sed 's/.*value="//;s/"$//')
  name=$(printf '%s' "$out" | grep -o 'caller_id_name" value="[^"]*"' | sed 's/.*value="//;s/"$//')
  if [ -z "$out" ]; then found="NO ANSWER"; elif printf '%s' "$out" | grep -q 'status="not found"'; then found="NOT FOUND"; else found="found"; fi
  printf '%-34s %-9s pw=%-6s len=%-3s name=%s\n' "$label" "$found" "${pw:0:4}" "${#pw}" "$name"
}

ask "browser 1000_web (person, bcrypt)" "$D" "1000_web" sip_auth
ask "handset 1000 (device secret)"     "$D" "1000"     sip_auth "--data-urlencode sip_user_agent=Yealink_SIP-T46U_108.86.0.45 --data-urlencode ip=203.0.113.9"
ask "room 2002 (device, no person)"    "$D" "2002"     sip_auth
ask "dialplan user_call 2002"          "$D" "2002"     user_call
ask "mobile 1000_mobile (person)"      "$D" "1000_mobile" sip_auth
ask "no device: 1000 in other company" "$T" "1000"     sip_auth
ask "unknown 9999"                     "$D" "9999"     sip_auth
ask "unknown room 2003"                "$D" "2003"     sip_auth
