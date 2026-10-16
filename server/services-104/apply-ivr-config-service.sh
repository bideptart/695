#!/usr/bin/env bash
# Makes IVR menus work again on 695: runs the FreeSWITCH configuration service
# (fs-configuration-manager) that answers ivr.conf, which nothing has run since
# this host was built on 26 Sep 2026.
#
# WHY IVRS ARE DEAD
#
#   FreeSWITCH loads a menu with `ivr <menu-uuid>`. The menu is not a file: the
#   switch asks mod_xml_curl's configuration binding, http://localhost:9002 -
#   callcenter-config-shim - which answers callcenter.conf itself and passes
#   everything else to http://localhost:9012, fs-configuration-manager. Nothing
#   listens on 9012. The binary sits in /opt/fs-configuration-manager with its
#   .env and templates, but it is in neither pm2 nor systemd, so it has never
#   run here. The shim answers "not found", the switch logs
#   "Open of ivr.conf failed" and hangs up: every IVR number, every queue or
#   after-ring exit to an IVR, and every key that goes to another IVR.
#
# WHAT THIS DOES
#
#   1. Installs a rebuilt fs-configuration-manager (source in
#      ivr-config-service/src, reproducible build pinned in SHA256SUMS) with
#      fixes found while proving it: it answers ONLY ivr.conf and says "not found"
#      for every other section (the old binary sent an empty 200 for sofia.conf
#      and the rest, and an HTTP 400 for any miss), renders the saved Welcome
#      prompt, falls back to the stock recordings folder, plays a short silence
#      instead of hanging up when a menu's recording is gone, escapes labels for
#      XML, refuses path-traversal and SQL-shaped ids, and binds to loopback only.
#   2. A static ffmpeg for the 8 kHz prompt conversion the service does: the
#      BtbN/FFmpeg-Builds release pinned in ivr-config-service/ffmpeg-pin.env,
#      installed only if the archive matches the publisher's checksums.sha256
#      and the extracted binary matches our pinned sha256. No package is installed.
#   3. A systemd unit, fs-configuration-manager.service, on 127.0.0.1:9012. It
#      reads /opt/fs-configuration-manager/.env itself (the binary does not) and
#      a non-secret service.env after it.
#   4. Fetches every menu once so all prompts are cached before the first caller.
#
#   NOT touched: the shim, fs-xml-api, FreeSWITCH, its configuration, any other
#   pm2 process. NO reload of FreeSWITCH is needed: the switch asks for ivr.conf
#   every time a call enters a menu, so the first IVR call after the service is
#   up gets its menu. Calls in progress are not affected.
#
# USAGE
#
#   bash server/services-104/apply-ivr-config-service.sh                # --check (default)
#   bash server/services-104/apply-ivr-config-service.sh --check [--no-fs-smoke]
#   bash server/services-104/apply-ivr-config-service.sh --apply [--no-fs-smoke]
#   bash server/services-104/apply-ivr-config-service.sh --restore <STAMP>
#
#   --check   copies only. Runs the new service on 127.0.0.1:19012 against the
#             live databases READ-ONLY (it only SELECTs; checked in the source),
#             prompts cached in a scratch folder, asks it for every menu the way
#             FreeSWITCH does and validates each answer; then loads the menus into
#             a throwaway FreeSWITCH container (same image, --network none) and
#             drives a call through a few of them. Changes nothing.
#   --apply   --check, then install, start, probe; rolls itself back on failure.
#   --restore puts back what --apply replaced, using the backups it made
#             (*.bak-ivrfix-<STAMP> in /opt/fs-configuration-manager).
set -euo pipefail

MARKER_TAG=MCM_IVR_CONFIG_SERVICE_V1
HERE=$(cd "$(dirname "$0")" && pwd)
KIT=$HERE/ivr-config-service
SVC_DIR=/opt/fs-configuration-manager
ENV_FILE=$SVC_DIR/.env
UNIT=fs-configuration-manager.service
UNIT_FILE=/etc/systemd/system/$UNIT
ART=${IVRFIX_ARTIFACT_DIR:-/root/UCAAS/ivr-fix-artifacts}
LIVE_ADDR=127.0.0.1:9012
LIVE_PROBE=127.0.0.1:9013
TEST_ADDR=127.0.0.1:19012
TEST_PROBE=127.0.0.1:19334
SHIM_URL=http://127.0.0.1:9002/v1/configuration
SOUNDS=/etc/freeswitch/sounds/ivr
STOCK_INVALID=/etc/freeswitch/sounds/en/us/callie/ivr/8000/ivr-that_was_an_invalid_entry.wav
STOCK_EXIT=/etc/freeswitch/sounds/en/us/callie/voicemail/8000/vm-goodbye.wav
MARKER=$SVC_DIR/.ivrfix-applied
FS=mcm-freeswitch
STAMP=$(date -u +%Y%m%dT%H%M%SZ)
BAK=.bak-ivrfix-$STAMP

die() { echo "STOPPING: $*" >&2; exit 1; }
say() { echo; echo "== $*"; }
warn() { echo "   WARNING: $*"; }

MODE=check; FS_SMOKE=1; RESTORE_STAMP=""
case "${1:-}" in
  ""|--check) MODE=check ;;
  --apply)    MODE=apply ;;
  --restore)  MODE=restore; RESTORE_STAMP=${2:-}
              [ -n "$RESTORE_STAMP" ] || die "--restore needs the STAMP that --apply printed (see $MARKER)" ;;
  *) echo "STOPPING: unknown argument '$1'. Use --check, --apply or --restore <STAMP>." >&2; exit 2 ;;
esac
if [ "$MODE" != restore ]; then
  case "${2:-}" in
    "") ;;
    --no-fs-smoke) FS_SMOKE=0 ;;
    *) echo "STOPPING: unexpected argument '$2'. Nothing was changed." >&2; exit 2 ;;
  esac
  [ $# -le 2 ] || die "unexpected extra arguments. Nothing was changed."
else
  [ $# -le 2 ] || die "unexpected extra arguments. Nothing was changed."
fi
[ "$(id -u)" = 0 ] || die "run as root"

# -- helpers -----------------------------------------------------------------

# Key NAMES and host names only; values never leave this function.
env_value() { python3 -I - "$ENV_FILE" "$1" <<'PY'
import sys
k = sys.argv[2]
for line in open(sys.argv[1]):
    line = line.strip()
    if line.startswith(k + "="):
        print(line.split("=", 1)[1].strip().strip('"').strip("'"))
PY
}
host_of() { python3 -I -c '
import re,sys
v=sys.argv[1]
m=re.search(r"@(?:tcp\()?\[?([^)/?\]]+)", v) or re.search(r"//([^/?]+)", v)
h=m.group(1) if m else ""
print(h.rsplit(":",1)[0] if h.count(":")==1 else h)' "$1"; }
is_local() { case "$1" in 127.0.0.1|localhost|::1) return 0 ;; *) return 1 ;; esac; }
port_owner() { ss -ltnp 2>/dev/null | awk -v a="$1" '$4==a {print $0}' | grep -o 'pid=[0-9]*' | head -1 | cut -d= -f2; }
port_busy() { ss -ltn 2>/dev/null | awk '{print $4}' | grep -qx "$1"; }
wait_port() { local _; for _ in $(seq 1 "${2:-30}"); do port_busy "$1" && return 0; sleep 0.5; done; return 1; }

# Exports .env into the current shell without letting a shell parse it (the DSN
# has parentheses, which `source` chokes on), then the given overrides.
load_env_for_copy() {
  local line k v
  while IFS= read -r line || [ -n "$line" ]; do
    case "$line" in ''|'#'*) continue ;; esac
    k=${line%%=*}; v=${line#*=}
    [[ $k =~ ^[A-Za-z_][A-Za-z0-9_]*$ ]] || continue
    v=${v%$'\r'}; v=${v#\"}; v=${v%\"}; v=${v#\'}; v=${v%\'}
    export "$k=$v"
  done < "$ENV_FILE"
}

verify_artifacts() {
  local pin=$KIT/ffmpeg-pin.env
  [ -f "$pin" ] && [ -x "$KIT/verify-ffmpeg.sh" ] || die "ffmpeg pin files missing from $KIT"
  # Only a MISSING file is fetched/built. A file that is there and fails its check
  # is never replaced behind your back: the check below stops with the reason.
  local need=0 f
  for f in fs-configuration-manager ffmpeg "$(sed -n 's/^FFMPEG_ARCHIVE=//p' "$pin")" "$(sed -n 's/^FFMPEG_CHECKSUMS_FILE=//p' "$pin")"; do
    [ -f "$ART/$f" ] || need=1
  done
  if [ "$need" = 1 ]; then
    echo "   artifacts missing in $ART - building/fetching them (docker pinned image; ffmpeg from the pinned BtbN release, checksum-verified)"
    bash "$KIT/build.sh" "$ART" || die "could not build the artifacts; see the output above"
  fi
  (cd "$ART" && sha256sum --quiet -c "$KIT/SHA256SUMS") || die "artifacts in $ART do not match SHA256SUMS (delete the file that fails and re-run to rebuild it)"
  echo "   $ART/fs-configuration-manager and ffmpeg match SHA256SUMS"
  bash "$KIT/verify-ffmpeg.sh" "$ART" all || die "the ffmpeg archive or binary in $ART fails the supply-chain check; nothing was installed"
}

preflight() {
  say "1. Preflight (read-only)"
  [ -d "$SVC_DIR" ] || die "$SVC_DIR not found"
  [ -f "$ENV_FILE" ] || die "$ENV_FILE not found"
  local k
  for k in MYSQL_DSN HTTP_MEDIA_ADDR PRIVATE_CALL_SECRET; do
    [ -n "$(env_value $k)" ] || die "$k is missing or empty in $ENV_FILE"
  done
  echo "   .env has MYSQL_DSN, HTTP_MEDIA_ADDR, PRIVATE_CALL_SECRET (values not shown)"
  local mh gh ah
  mh=$(host_of "$(env_value MYSQL_DSN)"); gh=$(host_of "$(env_value MONGODB_URI)"); ah=$(host_of "$(env_value HTTP_MEDIA_ADDR)")
  # Separation rule: this host's own databases only. On the sister host the same
  # file pointed at a deleted DigitalOcean cluster.
  is_local "$mh" || die "MYSQL_DSN points at '$mh', not this host's own MySQL. Fix .env first."
  [ -z "$gh" ] || is_local "$gh" || die "MONGODB_URI points at '$gh', not this host's own MongoDB. Fix .env first."
  is_local "$ah" || die "HTTP_MEDIA_ADDR points at '$ah', not this host."
  echo "   database hosts: MySQL $mh, MongoDB ${gh:-unset}; media API $ah - all local"
  [ -f "$KIT/SHA256SUMS" ] && [ -d "$KIT/src/templates" ] || die "kit folder $KIT incomplete"
  python3 -I -c 'import pymysql' 2>/dev/null || die "python3 pymysql missing (the checker needs it)"
  docker ps --format '{{.Names}}' | grep -qx "$FS" || die "FreeSWITCH container $FS not running"
  docker exec "$FS" grep -q 'localhost:9002/v1/configuration' /etc/freeswitch/autoload_configs/xml_curl.conf.xml \
    || die "FreeSWITCH's configuration binding no longer points at the shim on :9002 - the chain changed; stop"
  [ "$(docker exec "$FS" fs_cli -x 'module_exists mod_shout' 2>/dev/null | tr -d '\r\n')" = true ] || warn "mod_shout not loaded: mp3 prompts need the ffmpeg conversion"
  [ -f "$STOCK_INVALID" ] && [ -f "$STOCK_EXIT" ] || die "stock invalid/goodbye prompts missing under /etc/freeswitch/sounds/en"
  local shim
  shim=$(pm2 jlist 2>/dev/null | python3 -I -c '
import json,sys
for p in json.load(sys.stdin):
    if p["name"]=="callcenter-config-shim":
        e=p["pm2_env"]; print(e["status"], e.get("env",{}).get("SHIM_UPSTREAM", e.get("SHIM_UPSTREAM","default")))' || true)
  case "$shim" in
    "online default"|"online http://localhost:9012"|"online http://127.0.0.1:9012") echo "   shim online, upstream :9012" ;;
    *) die "callcenter-config-shim not online with upstream :9012 (got '$shim')" ;;
  esac
  if docker exec "$FS" test -f /etc/freeswitch/autoload_configs/ivr.conf.xml; then
    warn "a static ivr.conf.xml exists in the switch; the service's answer takes precedence over it"
  fi
  # The trap on the sister host: a value that is only right because pm2 holds it.
  local trap_line
  trap_line=$(pm2 jlist 2>/dev/null | python3 -I -c '
import json,sys
f={}
try:
    for l in open("/opt/fs-xml-api-1.2.5/.env"):
        l=l.strip()
        if "=" in l and not l.startswith("#"): k,v=l.split("=",1); f[k]=v.strip().strip("\"\x27")
except Exception: pass
for p in json.load(sys.stdin):
    if p["name"]=="fs-xml-api":
        e=p["pm2_env"].get("env",{})
        if e.get("SERVER_IP") and f.get("SERVER_IP") and e["SERVER_IP"]!=f["SERVER_IP"]:
            print("SERVER_IP pm2=%s .env=%s" % (e["SERVER_IP"], f["SERVER_IP"]))' || true)
  if [ -n "$trap_line" ]; then
    warn "fs-xml-api: $trap_line. Its running value is right only because pm2 holds it;"
    warn "anything that re-reads /opt/fs-xml-api-1.2.5/.env would send the wrong address. This kit does NOT restart fs-xml-api."
  fi
}

# -- check -------------------------------------------------------------------

COPY_PID=""
stop_copy() {
  if [ -n "$COPY_PID" ] && kill -0 "$COPY_PID" 2>/dev/null; then
    kill "$COPY_PID" 2>/dev/null || true
    wait "$COPY_PID" 2>/dev/null || true
  fi
  COPY_PID=""
}

run_check() {
  local scratch=/tmp/ivrfix-check-$STAMP
  say "2. Artifacts"
  verify_artifacts
  say "3. Scratch copy of the service on $TEST_ADDR (live databases read-only, prompts in $scratch/sounds)"
  port_busy "$TEST_ADDR" && die "$TEST_ADDR is in use"
  port_busy "$TEST_PROBE" && die "$TEST_PROBE is in use"
  mkdir -p "$scratch/sounds" "$scratch/templates" "$scratch/xml"
  cp "$KIT/src/templates/"*.xml "$scratch/templates/"
  (
    load_env_for_copy
    export HTTP_LISTEN_ADDR=$TEST_ADDR PROBE_ADDR=$TEST_PROBE IVR_SOUNDS_DIR=$scratch/sounds \
           TEMPLATES_DIRECTORY=$scratch/templates FFMPEG_PATH=$ART/ffmpeg LOG_LEVEL=info DATASTORE_MODE=mysql
    exec "$ART/fs-configuration-manager"
  ) >"$scratch/service.log" 2>&1 &
  COPY_PID=$!
  trap stop_copy EXIT
  wait_port "$TEST_ADDR" 30 || { tail -5 "$scratch/service.log"; die "the copy did not start"; }
  echo "   copy up (pid $COPY_PID)"

  say "4. Every menu, asked for the way FreeSWITCH asks (ids shortened)"
  local rc=0
  python3 -I "$KIT/check_ivr_xml.py" check --url "http://$TEST_ADDR/v1/configuration" \
      --json "$scratch/check.json" --save-dir "$scratch/xml" || rc=$?
  # Second pass: any prompt the media API was slow to hand over is finished in
  # the background by the service; this shows it is then served.
  sleep 3
  python3 -I "$KIT/check_ivr_xml.py" check --url "http://$TEST_ADDR/v1/configuration" \
      --json "$scratch/check2.json" | tail -3 || rc=$?
  echo "   service log: $(grep -c '"level":"error"' "$scratch/service.log" || true) error lines (missing recordings are logged as errors)"

  if [ "$FS_SMOKE" = 1 ] && [ $rc = 0 ]; then
    say "5. Throwaway FreeSWITCH (same image as the live switch, --network none)"
    python3 -I "$KIT/check_ivr_xml.py" combine --url "http://$TEST_ADDR/v1/configuration" \
        --out-conf "$scratch/ivr.conf.xml" --out-index "$scratch/index.json" >"$scratch/combine.log" || rc=1
    bash "$KIT/fs_container_smoke.sh" "$scratch" "$STAMP" || rc=1
  elif [ "$FS_SMOKE" = 0 ]; then
    say "5. Throwaway FreeSWITCH smoke test skipped (--no-fs-smoke)"
  fi
  stop_copy
  trap - EXIT
  echo "   scratch kept for inspection: $scratch"
  return $rc
}

# -- apply / restore ---------------------------------------------------------

restore_from() {  # restore_from <stamp>
  local s=$1 b=.bak-ivrfix-$1 man=$SVC_DIR/.ivrfix-$1.manifest
  [ -f "$man" ] || die "no manifest $man - nothing to restore for $s"
  say "Restoring the state before $s"
  systemctl disable --now "$UNIT" >/tmp/ivrfix-restore-$s.log 2>&1 || true
  if grep -qx 'unit=absent' "$man"; then rm -f "$UNIT_FILE"; else cp -a "$SVC_DIR/unit$b" "$UNIT_FILE"; fi
  systemctl daemon-reload
  [ -f "$SVC_DIR/fs-configuration-manager$b" ] && cp -a "$SVC_DIR/fs-configuration-manager$b" "$SVC_DIR/fs-configuration-manager"
  if [ -d "$SVC_DIR/templates$b" ]; then rm -rf "$SVC_DIR/templates"; cp -a "$SVC_DIR/templates$b" "$SVC_DIR/templates"; fi
  [ -f "$SVC_DIR/.env$b.mode" ] && chmod "$(cat "$SVC_DIR/.env$b.mode")" "$ENV_FILE"
  if grep -qx 'service_env=absent' "$man"; then rm -f "$SVC_DIR/service.env"; else cp -a "$SVC_DIR/service.env$b" "$SVC_DIR/service.env"; fi
  if grep -qx 'ffmpeg=absent' "$man"; then rm -f "$SVC_DIR/bin/ffmpeg"; rmdir "$SVC_DIR/bin" 2>/dev/null || true; fi
  rm -f "$MARKER"
  sleep 1
  if port_busy "$LIVE_ADDR"; then warn "something still listens on $LIVE_ADDR (pid $(port_owner "$LIVE_ADDR"))"; else echo "   nothing listens on $LIVE_ADDR - IVR menus are back to failing as before"; fi
  echo "   prompt cache in $SOUNDS left in place ($(find "$SOUNDS" -type f | wc -l) files; harmless, uuid-named)"
  echo "   restored."
}

ROLLBACK_ARMED=0
on_apply_fail() {
  local rc=$?
  if [ "$ROLLBACK_ARMED" = 1 ] && [ $rc != 0 ]; then
    echo; echo "!! --apply failed (exit $rc) - rolling back automatically"
    ROLLBACK_ARMED=0
    restore_from "$STAMP" || echo "!! ROLLBACK INCOMPLETE - run: bash $0 --restore $STAMP"
  fi
}

do_apply() {
  if [ -f "$MARKER" ] && systemctl is-active --quiet "$UNIT"; then
    echo "   already applied ($(cat "$MARKER")); re-running the probes only"
  else
    port_busy "$LIVE_ADDR" && die "$LIVE_ADDR is already in use by pid $(port_owner "$LIVE_ADDR") - not ours; stop"
    port_busy "$LIVE_PROBE" && die "$LIVE_PROBE is already in use - pick another PROBE_ADDR in service.env"
    say "6. Backups (*$BAK in $SVC_DIR) and manifest"
    local man=$SVC_DIR/.ivrfix-$STAMP.manifest
    : >"$man"
    cp -a "$SVC_DIR/fs-configuration-manager" "$SVC_DIR/fs-configuration-manager$BAK"
    cp -a "$SVC_DIR/templates" "$SVC_DIR/templates$BAK"
    cp -a "$ENV_FILE" "$SVC_DIR/.env$BAK"; chmod 600 "$SVC_DIR/.env$BAK"
    # keep the original mode recorded separately (the backup itself is 600)
    stat -c '%a' "$ENV_FILE" >"$SVC_DIR/.env$BAK.mode"
    if [ -f "$UNIT_FILE" ]; then cp -a "$UNIT_FILE" "$SVC_DIR/unit$BAK"; echo unit=present >>"$man"; else echo unit=absent >>"$man"; fi
    if [ -f "$SVC_DIR/service.env" ]; then cp -a "$SVC_DIR/service.env" "$SVC_DIR/service.env$BAK"; echo service_env=present >>"$man"; else echo service_env=absent >>"$man"; fi
    if [ -f "$SVC_DIR/bin/ffmpeg" ]; then echo ffmpeg=present >>"$man"; else echo ffmpeg=absent >>"$man"; fi
    { ls -lad "$SVC_DIR"/*"$BAK"* "$SVC_DIR"/.*"$BAK"* "$SVC_DIR/.ivrfix-$STAMP.manifest" 2>/dev/null | sed 's/^/   /'; } || true
    ROLLBACK_ARMED=1
    trap on_apply_fail EXIT

    say "7. Install"
    install -m 0755 "$ART/fs-configuration-manager" "$SVC_DIR/.fs-configuration-manager.new"
    mv -f "$SVC_DIR/.fs-configuration-manager.new" "$SVC_DIR/fs-configuration-manager"
    mkdir -p "$SVC_DIR/bin"
    # No binary goes live without its pinned sha256: check the staged copy, not just the source.
    install -m 0755 "$ART/ffmpeg" "$SVC_DIR/bin/.ffmpeg.new"
    [ "$(sha256sum "$SVC_DIR/bin/.ffmpeg.new" | cut -d' ' -f1)" = "$(sed -n 's/^FFMPEG_BIN_SHA256=//p' "$KIT/ffmpeg-pin.env")" ] \
      || { rm -f "$SVC_DIR/bin/.ffmpeg.new"; die "staged ffmpeg does not match the pinned sha256; not installed"; }
    mv -f "$SVC_DIR/bin/.ffmpeg.new" "$SVC_DIR/bin/ffmpeg"
    install -m 0644 "$KIT/src/templates/ivr.conf.xml" "$SVC_DIR/templates/ivr.conf.xml"
    install -m 0644 "$KIT/src/templates/notfound.xml" "$SVC_DIR/templates/notfound.xml"
    install -m 0644 "$KIT/service.env" "$SVC_DIR/service.env"
    chmod 600 "$ENV_FILE"        # it holds database credentials; was world-readable
    mkdir -p "$SOUNDS"
    install -m 0644 "$KIT/fs-configuration-manager.service" "$UNIT_FILE"
    systemd-analyze verify "$UNIT_FILE" || die "unit file does not verify"
    echo "$MARKER_TAG $STAMP $(sha256sum "$SVC_DIR/fs-configuration-manager" | cut -c1-16)" >"$MARKER"
    systemctl daemon-reload
    START_ISO=$(date -u +%Y-%m-%dT%H:%M:%S)
    START_PM2=$(date '+%Y-%m-%dT%H:%M:%S')   # pm2 log lines start with local time in this form
    systemctl enable --now "$UNIT"
    wait_port "$LIVE_ADDR" 30 || { journalctl -u "$UNIT" -n 20 --no-pager; die "service did not start listening on $LIVE_ADDR"; }
    local main owner
    main=$(systemctl show -p MainPID --value "$UNIT"); owner=$(port_owner "$LIVE_ADDR")
    [ "$main" = "$owner" ] || die "$LIVE_ADDR is held by pid $owner, not by the unit (pid $main)"
    echo "   $UNIT active, pid $main on $LIVE_ADDR"
  fi

  say "8. Probes"
  curl -fsS -m 3 "http://$LIVE_PROBE/liveness" >/tmp/ivrfix-live-$STAMP.txt && echo "   liveness on $LIVE_PROBE: $(cat /tmp/ivrfix-live-$STAMP.txt)" || die "no liveness answer on $LIVE_PROBE"
  python3 -I "$KIT/check_ivr_xml.py" probe --url "http://$LIVE_ADDR/v1/configuration" || die "direct probe on $LIVE_ADDR failed"
  python3 -I "$KIT/check_ivr_xml.py" probe --via-shim --url "$SHIM_URL" || die "probe through the shim on :9002 failed"

  say "9. Pre-warm: every menu once, so every prompt is cached before the first caller"
  python3 -I "$KIT/check_ivr_xml.py" prewarm --url "http://$LIVE_ADDR/v1/configuration" | tail -3 || true
  sleep 5
  python3 -I "$KIT/check_ivr_xml.py" prewarm --url "http://$LIVE_ADDR/v1/configuration" | tail -3 || die "second pass found invalid menus"

  say "10. Self-probe"
  local unreach errs
  unreach=$(awk -v t="${START_PM2:-9999}" 'substr($0,1,19) >= t' /root/.pm2/logs/callcenter-config-shim-out.log 2>/dev/null | grep -c 'upstream unreachable' || true)
  echo "   shim 'upstream unreachable' lines since start: $unreach (want 0)"
  [ "${unreach:-0}" = 0 ] || die "the shim still cannot reach the service"
  errs=$( { journalctl -u "$UNIT" --since "${START_ISO:-today}" --no-pager -o cat 2>/dev/null | grep '"level":"error"' | grep -v -E 'failed to download media|bad response: 404'; } | wc -l || true)
  echo "   service errors other than missing recordings since start: $errs (want 0)"
  [ "$errs" = 0 ] || { journalctl -u "$UNIT" --since "${START_ISO:-today}" --no-pager -o cat | grep '"level":"error"' | grep -v 'failed to download media' | head -5 || true; die "unexpected service errors"; }
  echo "   FreeSWITCH: no reload was done or is needed. Active calls now: $(docker exec "$FS" fs_cli -x 'show calls count' 2>/dev/null | grep -o '[0-9]* total' || echo '?')"
  ROLLBACK_ARMED=0
  trap - EXIT
  echo
  echo "APPLIED ($STAMP). IVR menus are served from now on; place the test calls in docs/IVR-FIX.md."
  echo "To undo:  bash $0 --restore $STAMP"
}

# -- main --------------------------------------------------------------------

case "$MODE" in
  check)
    preflight
    run_check && { echo; echo "CHECK PASSED. Nothing was changed. To install: bash $0 --apply"; } \
              || { echo; echo "CHECK FAILED. Nothing was changed."; exit 1; }
    ;;
  apply)
    preflight
    run_check || die "--check failed; nothing was installed"
    do_apply
    ;;
  restore)
    restore_from "$RESTORE_STAMP"
    ;;
esac
