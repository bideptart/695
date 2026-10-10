#!/usr/bin/env bash
# Auto-recovery for the "one unanswerable 401 kills the whole external-carrier
# profile" lockup on mcm-new (see /root/AGENT-SYNC/46LABS-401-AUTH-20260910.md).
#
# This trunk is IP-authenticated by 46 Labs - no username/password exists or
# should exist. When their proxy occasionally challenges an INVITE anyway,
# FreeSWITCH's sofia_reg logs:
#   "Cannot locate any authentication credentials to complete an
#    authentication request for realm 'mcm'"
# and every subsequent outbound call on that profile - any destination, US or
# India - fails locally before a packet reaches the wire, until the container
# is restarted. Confirmed twice on 10 Sep 2026 with a fresh, never-dialed
# number: zero wire traffic while this state holds.
#
# Run every 30s by systemd timer. Policy, chosen over "restart on first
# sighting":
#   - A single stray challenge is normal carrier behaviour and self-clears -
#     restarting on every occurrence would itself cause repeated short
#     outages. Only act once the warning has shown up on CONSECUTIVE_BAD
#     back-to-back runs (~90s of continuous failure) with zero clean outbound
#     calls in between.
#   - Never restart with active channels - matches the documented safe
#     procedure (docker restart only at "show channels count" == 0, see
#     switch-ops-lessons-10sep). Busy channels just defer to the next tick.
#   - A cooldown after any restart prevents flapping.
#
# This does not fix the root cause - it stops one bad challenge from turning
# into a silent multi-hour outage. The real fixes are tracked in the
# AGENT-SYNC doc above.

set -euo pipefail

LOG=/var/log/freeswitch/freeswitch.log
STATE_DIR=/var/lib/carrier-trunk-watchdog
STREAK_FILE="$STATE_DIR/bad_streak"
LAST_RESTART_FILE="$STATE_DIR/last_restart"
WINDOW_SECONDS=30       # "recent" means within this many seconds of now
CONSECUTIVE_BAD=3       # this many back-to-back bad ticks (~90s) before acting
COOLDOWN_SECONDS=300    # minimum gap between automatic restarts

mkdir -p "$STATE_DIR"
now=$(date +%s)

last_restart=0
[ -f "$LAST_RESTART_FILE" ] && last_restart=$(cat "$LAST_RESTART_FILE")
if [ $((now - last_restart)) -lt "$COOLDOWN_SECONDS" ]; then
    echo "$(date -u +%FT%TZ) cooldown active ($(( COOLDOWN_SECONDS - (now - last_restart) ))s left), skipping"
    exit 0
fi

# Timestamp of the most recent lockup warning, and of the most recent call
# that actually reached "calling" on the wire (proof the profile is not
# stuck). Whichever is more recent tells us the true current state.
last_warn_ts=$(docker exec mcm-freeswitch sh -lc \
    "grep 'Cannot locate any authentication credentials' '$LOG' | tail -1" 2>/dev/null \
    | grep -oE '[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}' || true)
last_ok_ts=$(docker exec mcm-freeswitch sh -lc \
    "grep 'external-carrier.*entering state \[calling\]' '$LOG' | tail -1" 2>/dev/null \
    | grep -oE '[0-9]{4}-[0-9]{2}-[0-9]{2} [0-9]{2}:[0-9]{2}:[0-9]{2}' || true)

warn_epoch=0
[ -n "$last_warn_ts" ] && warn_epoch=$(date -u -d "$last_warn_ts" +%s 2>/dev/null || echo 0)
ok_epoch=0
[ -n "$last_ok_ts" ] && ok_epoch=$(date -u -d "$last_ok_ts" +%s 2>/dev/null || echo 0)

bad_tick=0
if [ "$warn_epoch" -gt 0 ] && [ $((now - warn_epoch)) -le "$WINDOW_SECONDS" ] && [ "$warn_epoch" -ge "$ok_epoch" ]; then
    bad_tick=1
fi

if [ "$bad_tick" = "0" ]; then
    echo "$(date -u +%FT%TZ) healthy (no recent unanswered warning, or a call has gone through since)"
    echo 0 > "$STREAK_FILE"
    exit 0
fi

streak=0
[ -f "$STREAK_FILE" ] && streak=$(cat "$STREAK_FILE")
streak=$((streak + 1))
echo "$streak" > "$STREAK_FILE"
echo "$(date -u +%FT%TZ) bad tick $streak/$CONSECUTIVE_BAD (last warning: $last_warn_ts)"

if [ "$streak" -lt "$CONSECUTIVE_BAD" ]; then
    exit 0
fi

count=$(docker exec mcm-freeswitch fs_cli -x 'show channels count' 2>/dev/null | grep -oE '^[0-9]+' || echo 999)
if [ "$count" != "0" ]; then
    echo "$(date -u +%FT%TZ) lockup confirmed but $count channel(s) active, deferring to next tick"
    exit 0
fi

echo "$(date -u +%FT%TZ) lockup confirmed for ${CONSECUTIVE_BAD} ticks, 0 channels, restarting mcm-freeswitch"
docker restart mcm-freeswitch
date +%s > "$LAST_RESTART_FILE"
echo 0 > "$STREAK_FILE"
