#!/usr/bin/env bash
#
# MCM_BROWSER_LEGS_V2 (19 Oct 2026) - an inbound campaign call rings EVERY
# registration row of the agent's browser token, so a dead leftover row can no
# longer hide the live one.
#
# Evidence (19 Oct 2026, agent 1000 / hamza, domain
# 1788355756574.mycountrymobile.com): inbound campaign calls failed at once with
# NUMBER_CHANGED (SIP 410) and went to voicemail on 4 of 6 calls; Kamailio
# logged "TCP/TLS connection for WebSocket could not be found" each time. The
# browser uses one SIP token (sip:j9lg1t16mp@j9lg1t16mp.invalid;transport=ws);
# when a tab hands over or reloads, FreeSWITCH (multiple-registrations=true)
# holds two or more rows with the SAME user@host and different
# ;alias=<ip>~<port>~6 (different websocket connections), one of them dead.
# cc_agent_leg.lua browser_legs() kept the FIRST row per identity - often the
# dead one ("Browser legs for [1000_web@...]: fanout (1 leg(s))", then alias
# port 51889, closed).
#
# One file, one part: /etc/freeswitch/scripts/cc_agent_leg.lua (host path,
# mounted into container mcm-freeswitch at the same path).
#   - rows are kept by their FULL contact (alias included); only an identical
#     string is dropped;
#   - targeted: ALL rows of the wanted identity; fanout: all distinct rows;
#   - a stored ring_contact that carries alias= is looked up in the live table
#     first (current rows win); it is dialled as stored only when the lookup
#     finds no rows or fails;
#   - M.VERSION -> 2026-10-19-browser-legs-v2.
# callcenter-queue.lua is NOT touched: it already makes each returned url its
# own "[headers]url" leg and joins legs with commas (simultaneous bridge), so a
# leg that fails at once leaves the others ringing; its two other uses of the
# module (identity of each leg, identity of the answering endpoint) accept
# several legs of one identity. No restart: mod_lua requires the module again
# for each new call's script; calls in progress keep what they loaded. The file
# is replaced atomically (rename).
#
#   ./apply-browser-legs-v2.sh               dry run (default): tests on copies,
#                                            checks the live file, changes nothing
#   ./apply-browser-legs-v2.sh --apply       back up, patch, check, install
#   ./apply-browser-legs-v2.sh --rollback    take the edits out again
#
# Backup: cc_agent_leg.lua.bak-browserlegs-<stamp> (and
# ...bak-browserlegs-before-rollback-<stamp> on rollback).
set -euo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
KIT="$HERE/browser-legs-v2"
MARK=MCM_BROWSER_LEGS_V2
EXPECT_VERSION="2026-10-19-browser-legs-v2"
STAMP=$(date -u +%Y%m%d-%H%M%S)
BAK=bak-browserlegs

LUA_DIR=/etc/freeswitch/scripts
LUA="$LUA_DIR/cc_agent_leg.lua"
FS_CT=mcm-freeswitch
LIBLUA_CT=/usr/lib/x86_64-linux-gnu/liblua5.3.so.0

MODE=""
case "${1:-}" in
  --apply|--rollback) MODE=$1 ;;
  "") ;;
  -h|--help) sed -n '2,45p' "$0"; exit 0 ;;
  *) echo "Usage: $0 [--apply|--rollback]" >&2; exit 2 ;;
esac

[ "$(id -u)" = 0 ] || { echo "Run as root." >&2; exit 1; }
for f in patch_cc_agent_leg.py lua_check.py; do
  [ -f "$KIT/$f" ] || { echo "Kit file missing: $KIT/$f" >&2; exit 1; }
done
[ -f "$LUA" ] || { echo "No $LUA" >&2; exit 1; }

WORK=$(mktemp -d "${TMPDIR:-/tmp}/mcm-browserlegs.XXXXXX")
trap 'rm -rf "$WORK"' EXIT

newest_backup_without_mark() {
  local f
  for f in $(ls -t "$LUA".$BAK-2* 2>/dev/null); do
    grep -q "$MARK" "$f" || { echo "$f"; return 0; }
  done
  return 1
}
atomic_install() { # src dest
  local tmp="$2.tmp-browserlegs-$STAMP"
  cp "$1" "$tmp"
  chown --reference="$2" "$tmp"; chmod --reference="$2" "$tmp"
  mv -f "$tmp" "$2"
}
calls_up() { docker exec "$FS_CT" fs_cli -x 'show calls count' 2>/dev/null | grep -oE '^[0-9]+ total' || echo unknown; }

LIBLUA=""
get_liblua() {
  [ -n "$LIBLUA" ] && return 0
  if docker exec "$FS_CT" cat "$LIBLUA_CT" >"$WORK/liblua.so" 2>/dev/null && [ -s "$WORK/liblua.so" ] \
     && python3 -c "import ctypes,sys; ctypes.CDLL(sys.argv[1]).luaL_newstate" "$WORK/liblua.so" 2>/dev/null; then
    LIBLUA="$WORK/liblua.so"; return 0
  fi
  echo "   cannot copy/load $LIBLUA_CT from $FS_CT - the Lua script cannot be checked"
  return 1
}
lua_compile() { python3 "$KIT/lua_check.py" "$LIBLUA" compile "$1"; }

test_module() {
  echo "== cc_agent_leg: tests (on copies)"
  get_liblua || return 1
  local base="$LUA"
  if grep -q "$MARK" "$LUA"; then
    base=$(newest_backup_without_mark) || { echo "   live is already patched and no pre-patch backup was found"; return 1; }
    echo "   live is already patched; testing from $base"
  fi
  cp -p "$base" "$WORK/m-before.lua"; cp -p "$base" "$WORK/m-after.lua"
  python3 "$KIT/patch_cc_agent_leg.py" "$WORK/m-after.lua" --apply | sed 's/^ */   /' || return 1
  grep -q "$MARK" "$WORK/m-after.lua" || return 1
  lua_compile "$WORK/m-before.lua" | sed 's/compile/compile (before)/' || return 1
  lua_compile "$WORK/m-after.lua" | sed 's/compile/compile (after)/' || return 1
  python3 "$KIT/lua_check.py" "$LIBLUA" tests "$WORK/m-after.lua" "$EXPECT_VERSION" || { echo "   tests FAILED - nothing changed"; return 1; }
  echo "   (the same tests on today's file are expected to fail on the 19 Oct cases:)"
  python3 "$KIT/lua_check.py" "$LIBLUA" tests "$WORK/m-before.lua" "2026-09-10" | sed 's/^/   /' | head -6 || true
  cp -p "$WORK/m-after.lua" "$WORK/m-rev.lua"
  python3 "$KIT/patch_cc_agent_leg.py" "$WORK/m-rev.lua" --revert >/dev/null
  cmp -s "$WORK/m-rev.lua" "$base" && echo "   --revert restores the original byte for byte" || { echo "   --revert does NOT restore the original"; return 1; }
  cp -p "$WORK/m-after.lua" "$WORK/m-twice.lua"
  python3 "$KIT/patch_cc_agent_leg.py" "$WORK/m-twice.lua" --apply >/dev/null
  cmp -s "$WORK/m-twice.lua" "$WORK/m-after.lua" && echo "   a second --apply changes nothing" || { echo "   a second --apply changed the file"; return 1; }
  echo "   what changes in the live file (code lines):"
  diff -u "$base" "$WORK/m-after.lua" | grep -E '^[+-][^+-]' | grep -vE '^\+\s*--' | head -14 | sed 's/^/     /'
  echo "     ... ($(diff "$base" "$WORK/m-after.lua" | grep -c '^>') lines added, $(diff "$base" "$WORK/m-after.lua" | grep -c '^<') removed)"
}

rollback_module() {
  echo "== cc_agent_leg: rollback"
  if ! grep -q "$MARK" "$LUA"; then echo "   not patched - nothing to do"; return 0; fi
  get_liblua || return 1
  cp -p "$LUA" "$LUA.$BAK-before-rollback-$STAMP"
  cp -p "$LUA" "$WORK/m-live.lua"
  if python3 "$KIT/patch_cc_agent_leg.py" "$WORK/m-live.lua" --revert && lua_compile "$WORK/m-live.lua"; then
    atomic_install "$WORK/m-live.lua" "$LUA"
    echo "   took the 2 edits out (previous file kept as $LUA.$BAK-before-rollback-$STAMP)"
  else
    local b
    b=$(newest_backup_without_mark) || { echo "   cannot take the edits out and no clean backup - nothing changed"; return 1; }
    atomic_install "$b" "$LUA"; echo "   restored $b"
  fi
  lua_compile "$LUA" && ! grep -q "$MARK" "$LUA" || { echo "   the restored file does not check out - putting the patched one back"; atomic_install "$LUA.$BAK-before-rollback-$STAMP" "$LUA"; return 1; }
  echo "   $MARK rolled back - takes effect on the next call, no restart"
}

if [ "$MODE" = "--rollback" ]; then
  rollback_module
  exit $?
fi

OK=1
test_module || { OK=0; echo "   cc_agent_leg: tests FAILED"; }

echo "== checks against the live file (read only)"
if grep -q "$MARK" "$LUA"; then echo "   already patched"
else python3 "$KIT/patch_cc_agent_leg.py" "$LUA" --check | sed 's/^ */   /' || OK=0; fi
[ -n "$LIBLUA" ] && lua_compile "$LUA" | sed 's/^ */   live /' || true
echo "   callcenter-queue.lua is not touched; it carries: $(grep -oE 'MCM_[A-Z0-9_]+' "$LUA_DIR/callcenter-queue.lua" | sort -u | tr '\n' ' ')"
echo "   calls up right now: $(calls_up) (safe either way: each call loads the module when it enters the queue)"

if [ "$MODE" != "--apply" ]; then
  echo
  if [ $OK = 1 ]; then echo "Dry run passed - nothing changed. Re-run with --apply."
  else echo "Dry run FAILED - nothing changed."; exit 1; fi
  exit 0
fi

[ $OK = 1 ] || { echo "Not applying: the checks above failed."; exit 1; }
echo "== cc_agent_leg: install"
if grep -q "$MARK" "$LUA"; then echo "   already patched - nothing to do"; exit 0; fi
cp -p "$LUA" "$LUA.$BAK-$STAMP"; echo "   backup: $LUA.$BAK-$STAMP"
cp -p "$LUA" "$WORK/m-live.lua"
python3 "$KIT/patch_cc_agent_leg.py" "$WORK/m-live.lua" --apply | sed 's/^ */   /'
lua_compile "$WORK/m-live.lua" >/dev/null || { echo "   the patched live copy does not compile - nothing changed"; exit 1; }
python3 "$KIT/lua_check.py" "$LIBLUA" tests "$WORK/m-live.lua" "$EXPECT_VERSION" >/dev/null || { echo "   the patched live copy fails its tests - nothing changed"; exit 1; }
atomic_install "$WORK/m-live.lua" "$LUA"
if lua_compile "$LUA" && grep -q "$MARK" "$LUA" && cmp -s "$LUA" "$WORK/m-live.lua" \
   && docker exec "$FS_CT" grep -q "$MARK" "$LUA"; then
  echo "   installed; the container sees it. Takes effect on the next call into a queue (no restart)."
  echo "   rollback: $0 --rollback"
  exit 0
fi
echo "   post-install check failed - restoring the backup"
atomic_install "$LUA.$BAK-$STAMP" "$LUA"
exit 1
