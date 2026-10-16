#!/usr/bin/env bash
# MCM_SIP_CALL_AUTH_V1 - make SIP calls authenticated on 695 (45.58.113.194).
#
# THE HOLE: every INVITE a user sends goes Kamailio -> FreeSWITCH profile
# "internal" (127.0.0.1:5066). That profile has auth-calls=true, but also
# apply-inbound-acl=sipcore, and acl "sipcore" allows 127.0.0.1 - the address
# Kamailio relays from. FreeSWITCH logs "IP 127.0.0.1 Approved by acl sipcore.
# Access Granted." and never challenges. Anyone on the internet who puts
# <ext>@<company-id>.mycountrymobile.com in From can place calls as that person
# (proven in the lab: no password, wrong password, made-up credentials and a
# SUSPENDED person all got 200 OK).
#
# MODES
#   interim  (FreeSWITCH + directory, no Kamailio restart, no FreeSWITCH restart)
#     1. fs-directory-manager: for an INVITE challenge only, answer with the same
#        password check as REGISTER but publish one variable, user_context=internal
#        (otherwise every authenticated call moves to context "default" and
#        esl-manager / cdr-ingest, which test context == "internal", mis-handle it).
#        Restart: pm2 restart fs-directory-manager (about 1 s).
#     2. FreeSWITCH: profile "internal" gets its own ACL "mcm_users_digest"
#        (default deny) -> every initial INVITE is answered 407 and must carry
#        the user's password. Carriers (profile "inbound", list "sipcore") untouched.
#        Applied with: reloadacl + "sofia profile internal rescan" (calls and
#        registrations stay up - lab: 3 registrations before, 3 after).
#   proper   (interim + Kamailio edge checks; needs a Kamailio restart)
#     3. Kamailio include/routing.cfg: credentials must belong to the From caller
#        (realm == From domain, same extension before "_"), FreeSWITCH's auth 403
#        on an INVITE is logged as "SIPAUTHFAIL from <real ip>", a client's own
#        X-Domain header is removed. --bind log (default) only logs a mismatch,
#        --bind enforce refuses it with 403. Without this a valid login of
#        company A can still answer the challenge while From says company B
#        (lab T8: accepted in interim, refused in proper-enforce).
#
# COMMANDS
#   check   [--mode interim|proper] [--bind log|enforce]  (default; changes nothing)
#           copies the live files to a temp dir, patches the copies, runs
#           kamailio -c on the copy, XML well-formedness + py_compile, shows diffs
#   apply   --mode interim|proper [--bind log|enforce] [--yes]
#   set-bind log|enforce [--yes]    flip the Kamailio binding mode (restart)
#   probe                           send one unauthenticated test INVITE through
#                                   the live Kamailio (From/To callauth-probe@
#                                   callauth-probe.mycountrymobile.com, a domain no
#                                   company has): 407 = protected; 404 = hole open
#   restore STAMP [--yes]           put back exactly the files this kit changed
#   status                          markers, profile state, recent auth-fail lines
#   lab     [--keep]                rerun the isolated docker lab (102 checks)
#
# Backups (apply): /etc/kamailio.bak-callauth-STAMP (whole dir),
#   /etc/freeswitch/autoload_configs/{sofia,acl}.conf.xml.bak-callauth-STAMP,
#   /opt/fs-directory-manager/directory_service.py.bak-callauth-STAMP,
#   manifest /root/backups/sip-call-auth-STAMP.manifest
# Any failed self-probe during apply restores automatically.
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIT="$HERE/sip-call-auth"
MARK="MCM_SIP_CALL_AUTH_V1"
KAM_DIR=/etc/kamailio
KAM_CFG="$( (. /etc/default/kamailio 2>/dev/null; echo "${CFGFILE:-/etc/kamailio/main.cfg}") )"
ROUTING="$KAM_DIR/include/routing.cfg"
FS_AC=/etc/freeswitch/autoload_configs          # bind-mounted into mcm-freeswitch
FS_CT=mcm-freeswitch
DS=/opt/fs-directory-manager/directory_service.py
DS_PM2=fs-directory-manager
PUBLIC_SIP="${CALLAUTH_PROXY:-45.58.113.194:5060}"   # override only for a lab test
BKROOT=/root/backups

CMD="${1:-check}"; [ $# -gt 0 ] && shift
MODE=""; BIND=log; YES=0; KEEP=0; ARG=""
while [ $# -gt 0 ]; do
  case "$1" in
    --mode) MODE="$2"; shift 2 ;;
    --bind) BIND="$2"; shift 2 ;;
    --yes|-y) YES=1; shift ;;
    --keep) KEEP=1; shift ;;
    -h|--help) sed -n '2,60p' "$0"; exit 0 ;;
    *) ARG="$1"; shift ;;
  esac
done
case "$BIND" in log|enforce) ;; *) echo "--bind must be log or enforce"; exit 2 ;; esac

say()  { printf '%s\n' "$*"; }
hr()   { printf -- '----- %s\n' "$*"; }
die()  { printf 'FAIL: %s\n' "$*" >&2; exit 1; }
fsx()  { docker exec "$FS_CT" fs_cli -x "$1" 2>&1; }
confirm() {
  [ "$YES" = 1 ] && return 0
  read -r -p "$1 [y/N] " a; [ "${a:-N}" = y ] || { say "aborted, nothing (more) changed"; exit 0; }
}

need() {
  for c in python3 docker kamailio; do command -v "$c" >/dev/null || die "missing command: $c"; done
  [ -f "$KAM_CFG" ] && [ -f "$ROUTING" ] || die "kamailio config not where expected ($KAM_CFG, $ROUTING)"
  [ -f "$FS_AC/sofia.conf.xml" ] && [ -f "$FS_AC/acl.conf.xml" ] || die "FreeSWITCH files not in $FS_AC"
  [ -f "$DS" ] || die "directory service not at $DS"
  docker inspect -f '{{.State.Running}}' "$FS_CT" 2>/dev/null | grep -q true || die "$FS_CT is not running"
  # the host files must be the ones the container reads (bind mount)
  [ "$(md5sum < "$FS_AC/sofia.conf.xml")" = "$(docker exec "$FS_CT" sh -c 'md5sum < /etc/freeswitch/autoload_configs/sofia.conf.xml')" ] \
    || die "$FS_AC/sofia.conf.xml is not the file $FS_CT reads"
}

state() {   # what is installed right now
  local f k d
  grep -q "$MARK" "$FS_AC/sofia.conf.xml" && f=yes || f=no
  grep -q "$MARK" "$DS" && d=yes || d=no
  grep -q "$MARK" "$ROUTING" && k=yes || k=no
  echo "fs=$f directory=$d kamailio=$k"
}

# ---------------------------------------------------------------- patch into a dir
build() {   # $1 = output dir; builds patched copies of every file the mode touches
  local out="$1"
  mkdir -p "$out/fs" "$out/kamailio" "$out/directory"
  rsync -a --exclude 'privkey.pem' --exclude '*.bak*' --exclude '*.dpkg-dist' "$KAM_DIR/" "$out/kamailio.orig/"
  cp -a "$out/kamailio.orig/." "$out/kamailio/"
  cp "$FS_AC/sofia.conf.xml" "$FS_AC/acl.conf.xml" "$out/fs/"
  cp "$DS" "$out/directory/directory_service.py.orig"
  python3 "$KIT/patch_fs.py" --sofia "$out/fs/sofia.conf.xml" --acl "$out/fs/acl.conf.xml" \
    --sofia-out "$out/fs/sofia.conf.xml.new" --acl-out "$out/fs/acl.conf.xml.new" || return 1
  python3 "$KIT/patch_directory.py" --in "$DS" --out "$out/directory/directory_service.py.new" || return 1
  if [ "$MODE" = proper ]; then
    python3 "$KIT/patch_kamailio.py" --in "$ROUTING" --out "$out/kamailio/include/routing.cfg" --bind "$BIND" || return 1
    # kamailio -c on the COPY: parses the whole config and loads modules, binds nothing
    if ! ( cd / && kamailio -c -f "$out/kamailio/$(basename "$KAM_CFG")" ) >"$out/kamailio-check.txt" 2>&1; then
      grep -E 'ERROR|CRITICAL' "$out/kamailio-check.txt" | head -5 >&2
      return 1
    fi
    say "  kamailio -c on the patched copy: OK"
  fi
}

do_check() {
  need
  [ -n "$MODE" ] || MODE=proper
  local W; W="$(mktemp -d /tmp/mcm-callauth-check.XXXXXX)"; chmod 700 "$W"
  trap 'rm -rf "'"$W"'"' EXIT
  say "=== check ($MODE, bind=$BIND) - nothing live is changed; work dir $W"
  say "installed now: $(state)"
  build "$W" || die "patching the copies failed (see above); nothing changed"
  hr "FreeSWITCH acl.conf.xml";   diff -u "$W/fs/acl.conf.xml" "$W/fs/acl.conf.xml.new" || true
  hr "FreeSWITCH sofia.conf.xml"; diff -u "$W/fs/sofia.conf.xml" "$W/fs/sofia.conf.xml.new" || true
  hr "fs-directory-manager";      diff -u "$W/directory/directory_service.py.orig" "$W/directory/directory_service.py.new" || true
  if [ "$MODE" = proper ]; then
    hr "Kamailio include/routing.cfg"; diff -u "$W/kamailio.orig/include/routing.cfg" "$W/kamailio/include/routing.cfg" || true
  fi
  say "=== check passed. Apply with: bash $0 apply --mode $MODE$( [ "$MODE" = proper ] && echo " --bind $BIND")"
  rm -rf "$W"
}

# ---------------------------------------------------------------- live probes
probe_invite() {   # prints final code + reason; extra args go to sipua.py
  python3 "$KIT/sipua.py" call --proxy "$PUBLIC_SIP" --from-user callauth-probe \
    --from-domain callauth-probe.mycountrymobile.com --to callauth-probe "$@" \
    | python3 -c 'import json,sys; r=json.loads(sys.stdin.read().strip().splitlines()[-1]); print(r.get("final"), r.get("reason") or r.get("why") or "")'
}
regs_count() { fsx "show registrations count" | grep -oE '^[0-9]+' | head -1 || echo "?"; }
profile_up() { fsx "sofia status" | grep -E '^ *internal[[:space:]]+profile' | grep -q RUNNING; }

do_probe() {
  local r; r="$(probe_invite --no-auth)"
  say "unauthenticated INVITE through Kamailio -> $r"
  case "$r" in 407*) say "PROTECTED: FreeSWITCH challenges calls" ;; *) say "NOT protected: the call was not challenged" ;; esac
}

# ---------------------------------------------------------------- restore
restore_fs() {   # $1 stamp
  local s="$1" ok=0
  for f in sofia.conf.xml acl.conf.xml; do
    if [ -f "$FS_AC/$f.bak-callauth-$s" ]; then cp -p "$FS_AC/$f.bak-callauth-$s" "$FS_AC/$f"; ok=1; fi
  done
  if [ "$ok" = 1 ]; then
    say "  FreeSWITCH files restored; $(fsx reloadacl | tr '\n' ' ')"
    say "  $(fsx 'sofia profile internal rescan' | tr '\n' ' ')"
  fi
}
restore_ds() {
  local s="$1"
  if [ -f "$DS.bak-callauth-$s" ]; then
    cp -p "$DS.bak-callauth-$s" "$DS"; pm2 restart "$DS_PM2" >/dev/null 2>&1 || true
    say "  directory service restored and restarted"
  fi
}
restore_kam() {
  local s="$1" b="/etc/kamailio.bak-callauth-$1"
  [ -d "$b" ] || return 0
  if ! cmp -s "$b/include/routing.cfg" "$ROUTING"; then
    cp -p "$b/include/routing.cfg" "$ROUTING"
    ( cd / && kamailio -c -f "$KAM_CFG" ) >/tmp/mcm-callauth-kamcheck.txt 2>&1 || say "  WARNING: kamailio -c failed on the restored file, see /tmp/mcm-callauth-kamcheck.txt"
    systemctl restart kamailio; sleep 3
    say "  Kamailio routing.cfg restored, kamailio: $(systemctl is-active kamailio)"
  fi
}
do_restore() {
  local s="$1"; [ -n "$s" ] || die "usage: restore STAMP (see ls $BKROOT/sip-call-auth-*.manifest)"
  need
  say "=== restore $s"
  restore_fs "$s"; restore_ds "$s"; restore_kam "$s"   # FreeSWITCH first: stop challenging before the directory changes back
  say "now: $(state)"; do_probe || true
}

# ---------------------------------------------------------------- apply
backup() {
  STAMP="$(date +%Y%m%d-%H%M%S)"
  mkdir -p "$BKROOT"
  cp -a "$KAM_DIR" "/etc/kamailio.bak-callauth-$STAMP"
  cp -p "$FS_AC/sofia.conf.xml" "$FS_AC/sofia.conf.xml.bak-callauth-$STAMP"
  cp -p "$FS_AC/acl.conf.xml"   "$FS_AC/acl.conf.xml.bak-callauth-$STAMP"
  cp -p "$DS" "$DS.bak-callauth-$STAMP"
  { echo "stamp=$STAMP mode=$MODE bind=$BIND by=$(id -un) at=$(date -u +%FT%TZ)"
    echo "/etc/kamailio.bak-callauth-$STAMP"
    echo "$FS_AC/sofia.conf.xml.bak-callauth-$STAMP"
    echo "$FS_AC/acl.conf.xml.bak-callauth-$STAMP"
    echo "$DS.bak-callauth-$STAMP"
    echo "restore: bash $0 restore $STAMP"; } > "$BKROOT/sip-call-auth-$STAMP.manifest"
  say "backup stamp: $STAMP  (manifest $BKROOT/sip-call-auth-$STAMP.manifest)"
}

rollback_and_die() {
  say "!!! $1 - restoring $STAMP"
  restore_fs "$STAMP"; restore_ds "$STAMP"; restore_kam "$STAMP"
  die "$1 (restored to $STAMP; nothing of this kit is active)"
}

install_interim() {   # directory first (inert until FreeSWITCH challenges), then FreeSWITCH
  local W="$1" r before after
  if ! grep -q "$MARK" "$DS"; then
    install -m "$(stat -c %a "$DS")" "$W/directory/directory_service.py.new" "$DS"
    pm2 restart "$DS_PM2" >/dev/null || rollback_and_die "pm2 restart $DS_PM2 failed"
    sleep 2
    r="$(curl -s -m 5 -o /dev/stdout -w ' HTTP%{http_code}' -d 'purpose=gateways' http://127.0.0.1:9001/v1/directory | tail -c 12)"
    case "$r" in *HTTP200) say "  directory service restarted, answering" ;; *) rollback_and_die "directory service not answering after restart ($r)" ;; esac
  else
    say "  directory service already patched"
  fi
  if ! grep -q "$MARK" "$FS_AC/sofia.conf.xml"; then
    before="$(regs_count)"
    cp "$W/fs/acl.conf.xml.new" "$FS_AC/acl.conf.xml"
    cp "$W/fs/sofia.conf.xml.new" "$FS_AC/sofia.conf.xml"
    r="$(fsx reloadacl)"; say "  reloadacl: $(echo "$r" | tr '\n' ' ')"
    echo "$r" | grep -q '+OK' || rollback_and_die "reloadacl did not return +OK"
    r="$(fsx 'sofia profile internal rescan')"; say "  rescan: $(echo "$r" | tr '\n' ' ')"
    echo "$r" | grep -qi 'scan complete' || rollback_and_die "sofia rescan did not complete"
    sleep 2
    profile_up || rollback_and_die "profile internal is not RUNNING after rescan"
    after="$(regs_count)"; say "  registrations before/after rescan: $before -> $after"
    if [ "$before" != "?" ] && [ "${before:-0}" -gt 0 ] && [ "${after:-0}" = 0 ]; then
      rollback_and_die "all registrations disappeared after the rescan"
    fi
  else
    say "  FreeSWITCH already patched"
  fi
  r="$(probe_invite --no-auth)"; say "  probe (unauthenticated INVITE): $r"
  case "$r" in 407*) ;; *) rollback_and_die "INVITE was not challenged after the change" ;; esac
}

install_proper() {
  local W="$1" r
  cp -p "$W/kamailio/include/routing.cfg" "$ROUTING"
  if ! ( cd / && kamailio -c -f "$KAM_CFG" ) >/tmp/mcm-callauth-kamcheck.txt 2>&1; then
    cp -p "/etc/kamailio.bak-callauth-$STAMP/include/routing.cfg" "$ROUTING"
    die "kamailio -c failed on the live path - routing.cfg put back, Kamailio NOT restarted (FreeSWITCH part stays applied)"
  fi
  say "  calls up right now: $(fsx 'show calls count' | grep -oE '^[0-9]+' | head -1)"
  say "  browsers registered: $(regs_count)  (a Kamailio restart closes every WebSocket; JsSIP reconnects"
  say "  and re-registers by itself within seconds; a browser mid-call loses that call's signalling)"
  confirm "Restart Kamailio now?"
  systemctl restart kamailio; sleep 4
  systemctl is-active --quiet kamailio || rollback_and_die "kamailio did not come back"
  r="$(python3 "$KIT/sipua.py" options --proxy "$PUBLIC_SIP" | python3 -c 'import json,sys; print(json.loads(sys.stdin.read().strip().splitlines()[-1]).get("final"))')"
  [ "$r" = 200 ] || rollback_and_die "Kamailio does not answer OPTIONS ($r)"
  r="$(probe_invite --no-auth)"; say "  probe (unauthenticated INVITE): $r"
  case "$r" in 407*) ;; *) rollback_and_die "INVITE not challenged after the Kamailio restart" ;; esac
  r="$(probe_invite --bogus-auth --auth-user callauth-other --auth-realm other.mycountrymobile.com --auth-pass x)"
  say "  probe (credentials of someone else): $r"
  if [ "$BIND" = enforce ]; then
    case "$r" in "403 Credentials do not match caller"*) ;; *) rollback_and_die "identity binding did not refuse" ;; esac
  else
    case "$r" in 2*) rollback_and_die "made-up credentials were accepted" ;; esac
    journalctl -u kamailio --since '-1min' --no-pager | grep -q 'MCM_CALLAUTH identity mismatch' \
      && say "  identity mismatch logged (bind=log)" || say "  WARNING: no 'MCM_CALLAUTH identity mismatch' line seen in the journal"
  fi
}

do_apply() {
  need
  case "$MODE" in interim|proper) ;; *) die "apply needs --mode interim or --mode proper" ;; esac
  local W; W="$(mktemp -d /tmp/mcm-callauth-apply.XXXXXX)"; chmod 700 "$W"
  trap 'rm -rf "'"$W"'"' EXIT
  say "=== apply $MODE (bind=$BIND)   installed now: $(state)"
  build "$W" || die "patching failed; nothing changed"
  say "calls up: $(fsx 'show calls count' | grep -oE '^[0-9]+' | head -1)   registrations: $(regs_count)"
  say "before: $(probe_invite --no-auth)   (404/other = hole open, 407 = already protected)"
  confirm "Install $MODE now?"
  backup
  install_interim "$W"
  [ "$MODE" = proper ] && install_proper "$W"
  rm -rf "$W"
  say "=== done. installed: $(state). Roll back: bash $0 restore $STAMP"
  say "Watch now (first 30 min):"
  say "  journalctl -u kamailio -f | grep -E 'SIPAUTHFAIL|MCM_CALLAUTH'"
  say "  docker exec $FS_CT fs_cli -x 'sofia status profile internal' | grep -E 'CALLS-IN|FAILED-CALLS-IN'"
  say "  pm2 logs $DS_PM2 --lines 50 | grep -iE 'refus|not found|error'"
}

do_set_bind() {
  need
  case "$ARG" in log|enforce) BIND="$ARG" ;; *) die "usage: set-bind log|enforce" ;; esac
  grep -q "$MARK" "$ROUTING" || die "Kamailio part is not installed (apply --mode proper first)"
  MODE=proper; STAMP="$(date +%Y%m%d-%H%M%S)"
  cp -a "$KAM_DIR" "/etc/kamailio.bak-callauth-$STAMP"
  python3 "$KIT/patch_kamailio.py" --in "$ROUTING" --out "$ROUTING.callauth-new" --bind "$BIND"
  mv "$ROUTING.callauth-new" "$ROUTING"
  ( cd / && kamailio -c -f "$KAM_CFG" ) >/dev/null 2>&1 || { cp -p "/etc/kamailio.bak-callauth-$STAMP/include/routing.cfg" "$ROUTING"; die "kamailio -c failed; put back"; }
  confirm "Restart Kamailio to switch binding to $BIND?"
  systemctl restart kamailio; sleep 4
  systemctl is-active --quiet kamailio || rollback_and_die "kamailio did not come back"
  say "binding now $BIND; backup /etc/kamailio.bak-callauth-$STAMP"
}

do_status() {
  need
  say "installed: $(state)"
  say "kamailio: $(systemctl is-active kamailio); binding: $(grep -oE '^#?#!define MCM_CALLAUTH_BIND_ENFORCE' "$ROUTING" 2>/dev/null | sed 's/^##.*/log/; s/^#!.*/enforce/' || echo n/a)"
  say "internal profile: $(fsx 'sofia status' | grep -E '^ *internal[[:space:]]+profile' | awk -F'\t' '{print $4}')"
  fsx 'sofia status profile internal' | grep -E 'CALLS-IN|FAILED-CALLS-IN|REGISTRATIONS' || true
  say "last hour: SIPAUTHFAIL INVITE=$(journalctl -u kamailio --since '-1h' --no-pager | grep -c '\[INVITE\]: SIPAUTHFAIL' || true)" \
      " REGISTER=$(journalctl -u kamailio --since '-1h' --no-pager | grep -c '\[REGISTER\]: SIPAUTHFAIL' || true)" \
      " identity-mismatch=$(journalctl -u kamailio --since '-1h' --no-pager | grep -c 'MCM_CALLAUTH identity mismatch' || true)"
  ls -1 "$BKROOT"/sip-call-auth-*.manifest 2>/dev/null | tail -3 || true
}

do_lab() {
  command -v docker >/dev/null || die "docker needed"
  local L="$KIT/lab" W; W="$(mktemp -d /tmp/mcm-callauth-lab.XXXXXX)"; chmod 755 "$W"
  if ! docker image inspect callauth-lab-kamailio:5.8.8 >/dev/null 2>&1; then
    mkdir -p "$W/img/debs"
    for p in kamailio kamailio-sqlite-modules kamailio-tls-modules kamailio-websocket-modules kamailio-extra-modules; do
      cp /var/cache/apt/archives/${p}_5.8.8+ubuntu24.04_amd64.deb "$W/img/debs/" 2>/dev/null \
        || ( cd "$W/img/debs" && apt-get download "$p=5.8.8+ubuntu24.04" )
    done
    cp "$L/Dockerfile.kamailio" "$W/img/Dockerfile"
    docker build -q -t callauth-lab-kamailio:5.8.8 "$W/img"
  fi
  mkdir -p "$W/src/fs" "$W/src/directory"
  rsync -a --exclude 'privkey.pem' --exclude '*.bak*' --exclude '*.dpkg-dist' "$KAM_DIR/" "$W/src/kamailio/"
  cp "$FS_AC/sofia.conf.xml" "$FS_AC/acl.conf.xml" "$W/src/fs/"
  cp "$DS" "$W/src/directory/"
  # T17 runs the web phone's own JsSIP when a node_modules with jssip + ws is around
  local NM="${CALLAUTH_JSSIP_NM:-/home/695-web/node_modules}" J=""
  [ -f "$NM/jssip/package.json" ] && [ -f "$NM/ws/package.json" ] && command -v node >/dev/null && J="--jssip-nm $NM"
  python3 "$L/lab.py" --src "$W/src" --work "$W/work" $J $( [ "$KEEP" = 1 ] && echo --keep )
  say "lab results: $W/work/results.json"
}

case "$CMD" in
  check)    do_check ;;
  apply)    do_apply ;;
  probe)    do_probe ;;
  restore)  do_restore "$ARG" ;;
  set-bind) do_set_bind ;;
  status)   do_status ;;
  lab)      do_lab ;;
  *) sed -n '2,60p' "$0"; exit 2 ;;
esac
