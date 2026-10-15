#!/usr/bin/env bash
# Call Park, round 4 (MCM_PARK_ROUND4_*): park any call the browser is on,
# never the wrong party, survive an esl-manager restart, record every park.
#
#   bash server/services-104/apply-park-round4.sh                    # = --check
#   bash server/services-104/apply-park-round4.sh --check [--star70=facts|remove]
#   bash server/services-104/apply-park-round4.sh --apply [--star70=facts|remove] [--yes]
#   bash server/services-104/apply-park-round4.sh --restore <STAMP>
#
# --check copies the live files into a scratch directory, patches and builds
# the COPY, runs every test, compares the new build with the running one
# module for module, and reports. Nothing live is read for writing, nothing is
# restarted. --apply does the same first, then backs up (*.bak-park4-<STAMP>),
# installs, restarts esl-manager (and fs-xml-api only when --star70 is given),
# checks itself and puts everything back if a check fails.
#
# What changes (details: server/services-104/park-round4/README.md):
#   1. esl-manager (/opt/esl-manager, pm2 esl-manager)
#      - a leg index by SIP Call-ID / X-cid, so calls the switch placed to the
#        browser (inbound, internal received, queue, campaign) can be parked;
#        rebuilt on start and on every ESL reconnect
#      - Park's own resolver: index -> side test -> .invalid -> refuse (the
#        blind "either side" fallback is gone from Park; Merge is unchanged)
#      - the owner check is mandatory and reads the leg's OWN identity
#      - one suffix normaliser (_web, _hw, _pN); tenant compare normalised
#      - ring-back timers rebuilt after a restart / reconnect (+ a 30 s sweep)
#      - first, two fixes that are in the running build but not in its source
#        (merge of a received call, 7 Oct; conference room domain, 5 Oct) are
#        written into the source, and the build must then equal the running
#        one module for module - otherwise nothing is done.
#   2. CDR loader (/opt/cdr_park.py, /opt/cdr-ingest.py; cdr-ingest.timer)
#      - every transfer_history / transfer_source element is read (a park
#        after an earlier transfer, and a re-park, were missed)
#      - a *70 park with facts is recorded (only matters with --star70=facts)
#   3. *70, ONLY when chosen (/opt/fs-xml-api-1.2.5/dialplan_service.py):
#        --star70=facts   *70 stamps who/when, gets the 430 s last resort, the
#                         ring-back and a call_park_events row
#        --star70=remove  *70 says "cannot be completed" and hangs up (on a
#                         blind transfer that hangs up the CUSTOMER)
#      Without --star70, *70 is left exactly as it is.
#
# The loader backfill is NOT run by this script. After --apply, if wanted:
#   python3 /opt/cdr_park.py --backfill            # dry run: lists what it would write
#   python3 /opt/cdr_park.py --backfill --apply
set -euo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
KIT="$HERE/park-round4"
ESL=/opt/esl-manager
PARK_PY=/opt/cdr_park.py
INGEST_PY=/opt/cdr-ingest.py
DP_DIR=/opt/fs-xml-api-1.2.5
DP_PY="$DP_DIR/dialplan_service.py"
CDR_DONE=/opt/call-recordings/cdr/processed
ESL_LOG=/root/.pm2/logs/esl-manager-out.log
DP_LOG=/root/.pm2/logs/fs-xml-api-out.log
TAG=park4
EXPECT_DIFF="CallController,ESLController,LegIndex"

MODE=check
STAR70=""
YES=0
RESTORE_STAMP=""
while [ $# -gt 0 ]; do
  case "$1" in
    --check|check) MODE=check ;;
    --apply) MODE=apply ;;
    --restore) MODE=restore; if [ $# -ge 2 ]; then RESTORE_STAMP="$2"; shift; fi ;;
    --star70=facts) STAR70=facts ;;
    --star70=remove) STAR70=remove ;;
    --yes) YES=1 ;;
    *) echo "usage: $0 [--check|--apply] [--star70=facts|remove] [--yes] | --restore <STAMP>" >&2; exit 2 ;;
  esac
  shift
done

say() { printf '%s\n' "$*"; }
die() { say "STOPPED: $*"; exit 1; }
pm2_status() {
  pm2 jlist 2>/dev/null | python3 -c "import json,sys; print(next((p['pm2_env']['status'] for p in json.load(sys.stdin) if p['name']=='$1'),'missing'))"
}
transpile_only() {
  # /opt/esl-manager cannot type-check-build in place (fork-ts-checker plugin
  # missing); every park kit builds a copy with ts-loader transpileOnly, which
  # reproduces the running bundle module for module.
  python3 - "$1" <<'PY'
import re, sys
path = sys.argv[1]
text = open(path).read()
text = text.replace("const ForkTsCheckerWebpackPlugin = require('fork-ts-checker-webpack-plugin');\n", "")
text = re.sub(r"new ForkTsCheckerWebpackPlugin\([^)]*\),?", "", text, flags=re.S)
if "transpileOnly" not in text:
    text = text.replace("loader: 'ts-loader',\n", "loader: 'ts-loader',\n        options: { transpileOnly: true },\n", 1)
open(path, "w").write(text)
PY
}
build() { (cd "$1" && npx webpack --mode=production >"$1.build.log" 2>&1) || { tail -20 "$1.build.log"; return 1; }; }

# ------------------------------------------------------------------ prepare --
# Everything below runs on COPIES in $WORK. Used by --check and by --apply.
prepare() {
  local fail=0
  say "=== live state"
  if grep -q MCM_PARK_ROUND4_RESOLVE "$ESL/src/controllers/CallController.ts" 2>/dev/null; then say "  esl-manager: round 4 already installed"; fi
  grep -q MCM_PARK_RETURN "$ESL/src/controllers/CallController.ts" || die "park round 3 is not installed in $ESL - install it first"
  if grep -q MCM_PARK_ROUND4_LOADER "$PARK_PY" 2>/dev/null; then say "  loader: round 4 already installed"; fi
  say "  pm2: esl-manager $(pm2_status esl-manager), fs-xml-api $(pm2_status fs-xml-api)"

  say
  say "=== 1. esl-manager, built in a copy"
  local base="$WORK/esl-base" r4="$WORK/esl-r4" parity="$WORK/esl-parity"
  for d in "$parity" "$base"; do
    mkdir -p "$d" || die "cannot create $d"
    cp -a "$ESL/src" "$ESL/package.json" "$ESL/tsconfig.json" "$ESL/webpack.config.js" "$d/" || die "cannot copy esl-manager"
    find "$d/src" -name '*.bak*' -delete
    ln -s "$ESL/node_modules" "$d/node_modules" || die "cannot link node_modules"
    transpile_only "$d/webpack.config.js" || die "cannot prepare the build config"
  done
  build "$parity" || die "the unpatched source does not build - nothing changed"
  say "  a) the running source, unpatched, vs the running build:"
  node "$KIT/module_compare.cjs" "$parity/lib/index.js" "$ESL/lib/index.js" | sed 's/^/     /' || true
  say "     (CallController is expected to differ here: two fixes were made to the build only)"
  python3 "$KIT/patch_esl_baseline.py" "$base" | sed 's/^/  /' || die "baseline patch refused - nothing changed"
  build "$base" || die "the baseline source does not build - nothing changed"
  say "  b) source + baseline (merge-incoming, conference room) vs the running build:"
  if ! node "$KIT/module_compare.cjs" "$base/lib/index.js" "$ESL/lib/index.js" | sed 's/^/     /'; then :; fi
  node "$KIT/module_compare.cjs" "$base/lib/index.js" "$ESL/lib/index.js" >/dev/null \
    || die "the running esl-manager has changes its source (+ baseline) does not - NOT safe to rebuild; nothing changed"
  cp -a "$base" "$r4" || die "cannot copy the baseline tree"
  rm -f "$r4/node_modules" "$r4.build.log" && ln -s "$ESL/node_modules" "$r4/node_modules" || die "cannot link node_modules"
  python3 "$KIT/patch_esl_round4.py" "$r4" | sed 's/^/  /' || die "round 4 patch refused - nothing changed"
  build "$r4" || die "the round 4 source does not build - nothing changed"
  node --check "$r4/lib/index.js" || die "the round 4 bundle does not parse"
  say "  c) round 4 build vs the running build (only $EXPECT_DIFF may differ):"
  node "$KIT/module_compare.cjs" "$r4/lib/index.js" "$ESL/lib/index.js" --expect "$EXPECT_DIFF" | sed 's/^/     /'
  node "$KIT/module_compare.cjs" "$r4/lib/index.js" "$ESL/lib/index.js" --expect "$EXPECT_DIFF" >/dev/null || fail=1
  local tsc="$ESL/node_modules/.bin/tsc" e_base e_r4
  e_base=$(cd "$base" && "$tsc" --noEmit -p tsconfig.json 2>&1 | grep -c 'error TS' || true)
  e_r4=$(cd "$r4" && "$tsc" --noEmit -p tsconfig.json 2>&1 | grep -c 'error TS' || true)
  say "  d) type check: $e_base errors before (pre-existing), $e_r4 after"
  [ "$e_base" = "$e_r4" ] || fail=1
  say "  e) LegIndex unit tests:"
  node "$KIT/test/legindex.test.cjs" "$KIT/LegIndex.ts" "$ESL/node_modules/typescript" | tail -1 | sed 's/^/     /'
  node "$KIT/test/legindex.test.cjs" "$KIT/LegIndex.ts" "$ESL/node_modules/typescript" >/dev/null || fail=1
  say "  f) the round 4 bundle against a fake switch (17 scenarios):"
  if ! timeout 120 node "$KIT/test/park_harness.cjs" "$r4/lib/index.js" "$ESL/node_modules" --expect-new >"$WORK/harness-new.txt" 2>&1; then fail=1; fi
  grep -E '^(PASS|FAIL)|as round 4 requires' "$WORK/harness-new.txt" | cut -c1-140 | sed 's/^/     /'
  say "  g) the RUNNING bundle against the same fake switch (for comparison):"
  timeout 120 node "$KIT/test/park_harness.cjs" "$ESL/lib/index.js" "$ESL/node_modules" --report-only >"$WORK/harness-live.txt" 2>&1 || true
  grep -E '^FAIL|as round 4 requires' "$WORK/harness-live.txt" | cut -c1-140 | sed 's/^/     /'

  say
  say "=== 2. CDR loader, patched in a copy"
  mkdir -p "$WORK/loader-new" "$WORK/loader-old" "$WORK/cdr-copies"
  cp -p "$PARK_PY" "$INGEST_PY" "$WORK/loader-new/" || die "cannot copy the loader"
  cp -p "$PARK_PY" "$INGEST_PY" "$WORK/loader-old/" || die "cannot copy the loader"
  python3 "$KIT/patch_loader.py" "$WORK/loader-new" | sed 's/^/  /' || die "loader patch refused - nothing changed"
  python3 -m py_compile "$WORK/loader-new/cdr_park.py" "$WORK/loader-new/cdr-ingest.py" || fail=1
  say "  a) synthetic CDRs:"
  python3 -I "$KIT/test/test_loader.py" "$WORK/loader-new" "$WORK/loader-old" >"$WORK/loader-test.txt" 2>&1 || fail=1
  grep -E '^(ok|FAIL)|passed' "$WORK/loader-test.txt" | sed 's/^/     /'
  if [ -d "$CDR_DONE" ]; then
    (cd "$CDR_DONE" && grep -l -e 'valet_park' -e 'park_log' -- *.cdr.xml 2>/dev/null | head -2000 | xargs -r -I{} cp -p {} "$WORK/cdr-copies/") || true
    say "  b) old vs new loader on copies of the real park CDRs (read-only):"
    python3 -I "$KIT/test/compare_real_cdrs.py" "$WORK/loader-new" "$WORK/loader-old" "$WORK/cdr-copies" | sed 's/^/     /' || fail=1
    say "  c) backfill, dry run, offline, on the copies:"
    (cd "$WORK" && python3 "$WORK/loader-new/cdr_park.py" --backfill --offline --dir "$WORK/cdr-copies" --ingest "$WORK/loader-new/cdr-ingest.py" | tail -1 | sed 's/^/     /')
  fi

  say
  say "=== 3. *70 options, on a copy of the dialplan service"
  mkdir -p "$WORK/fsxml"
  cp -p "$DP_DIR"/*.py "$WORK/fsxml/" || die "cannot copy the dialplan service"
  (cd "$WORK" && timeout 120 python3 "$KIT/test/test_dialplan_star70.py" "$WORK/fsxml" "$KIT/patch_dialplan_star70.py") >"$WORK/star70.txt" 2>&1 || fail=1
  grep -E '^(ok|FAIL)|passed' "$WORK/star70.txt" | sed 's/^/     /'
  if [ -n "$STAR70" ]; then
    python3 "$KIT/patch_dialplan_star70.py" "$WORK/fsxml/dialplan_service.py" "$STAR70" | sed 's/^/  /' || die "*70 patch refused - nothing changed"
    python3 -m py_compile "$WORK/fsxml/dialplan_service.py" || fail=1
    say "  chosen: --star70=$STAR70 (patched copy compiles)"
  else
    say "  no --star70 given: *70 stays as it is"
  fi
  say
  return $fail
}

# ------------------------------------------------------------------ restore --
restore() {
  local stamp="$1" any=0
  if [ -f "$ESL/lib/index.js.bak-$TAG-$stamp" ]; then
    cp -p "$ESL/lib/index.js.bak-$TAG-$stamp" "$ESL/lib/index.js"; any=1
  fi
  if [ -d "$ESL/src.bak-$TAG-$stamp" ]; then
    rm -rf "$ESL/src" && cp -a "$ESL/src.bak-$TAG-$stamp" "$ESL/src"; any=1
  fi
  for f in "$PARK_PY" "$INGEST_PY" "$DP_PY"; do
    if [ -f "$f.bak-$TAG-$stamp" ]; then cp -p "$f.bak-$TAG-$stamp" "$f"; any=1; fi
  done
  [ $any = 1 ] || { say "no backups with stamp $stamp"; return 1; }
  pm2 restart esl-manager >/dev/null
  if [ -f "$DP_PY.bak-$TAG-$stamp" ]; then pm2 restart fs-xml-api >/dev/null; fi
  sleep 8
  say "restored $stamp: esl-manager $(pm2_status esl-manager), fs-xml-api $(pm2_status fs-xml-api)"
}

# ------------------------------------------------------------------ install --
install_all() {
  local owner group f
  owner="$(stat -c %u "$ESL/src/controllers/CallController.ts")" || return 1
  group="$(stat -c %g "$ESL/src/controllers/CallController.ts")" || return 1
  # esl-manager: the tested source files and the tested build
  for f in CallController.ts ESLController.ts LegIndex.ts; do
    install -m 644 -o "$owner" -g "$group" "$WORK/esl-r4/src/controllers/$f" "$ESL/src/controllers/$f" || return 1
  done
  install -m 644 -o "$(stat -c %u "$ESL/lib/index.js")" -g "$(stat -c %g "$ESL/lib/index.js")" \
    "$WORK/esl-r4/lib/index.js" "$ESL/lib/index.js.new-$TAG" || return 1
  mv -f "$ESL/lib/index.js.new-$TAG" "$ESL/lib/index.js" || return 1
  # loader: replaced atomically (cdr-ingest.timer may start at any minute)
  install -m "$(stat -c %a "$PARK_PY")" "$WORK/loader-new/cdr_park.py" "$PARK_PY.new-$TAG" || return 1
  mv -f "$PARK_PY.new-$TAG" "$PARK_PY" || return 1
  install -m "$(stat -c %a "$INGEST_PY")" "$WORK/loader-new/cdr-ingest.py" "$INGEST_PY.new-$TAG" || return 1
  mv -f "$INGEST_PY.new-$TAG" "$INGEST_PY" || return 1
  python3 -m py_compile "$PARK_PY" "$INGEST_PY" || return 1
  if [ -n "$STAR70" ]; then
    install -m "$(stat -c %a "$DP_PY")" "$WORK/fsxml/dialplan_service.py" "$DP_PY.new-$TAG" || return 1
    mv -f "$DP_PY.new-$TAG" "$DP_PY" || return 1
  fi
  return 0
}

# --------------------------------------------------------------- self-check --
verify() {
  local esl_from="$1" dp_from="$2"
  local _
  for _ in $(seq 1 20); do
    if [ "$(pm2_status esl-manager)" = online ] && tail -c +"$esl_from" "$ESL_LOG" 2>/dev/null | grep -q "Park: leg index rebuilt"; then break; fi
    sleep 1
  done
  [ "$(pm2_status esl-manager)" = online ] || { say "  esl-manager is not online"; return 1; }
  tail -c +"$esl_from" "$ESL_LOG" | grep -a "Park: leg index rebuilt\|Park: ring-back timers rebuilt" | tail -2 | sed 's/^/  log: /' || true
  tail -c +"$esl_from" "$ESL_LOG" | grep -aq "Park: leg index rebuilt" || { say "  esl-manager did not log 'Park: leg index rebuilt'"; return 1; }
  node "$KIT/test/nats_park_lots_probe.cjs" "$ESL/.env" "$ESL/node_modules" | sed 's/^/  /' || { say "  callcenter.park.lots is not answered"; return 1; }
  if [ -n "$dp_from" ]; then
    for _ in $(seq 1 20); do
      if [ "$(pm2_status fs-xml-api)" = online ] && tail -c +"$dp_from" "$DP_LOG" 2>/dev/null | grep -q "Dialplan service listening"; then break; fi
      sleep 1
    done
    [ "$(pm2_status fs-xml-api)" = online ] || { say "  fs-xml-api is not online"; return 1; }
    tail -c +"$dp_from" "$DP_LOG" | grep -q "Dialplan service listening" || { say "  fs-xml-api did not log that it is listening"; return 1; }
    say "  fs-xml-api: online and listening"
  fi
  return 0
}

case "$MODE" in
  check)
    WORK="$(mktemp -d "${TMPDIR:-/tmp}/park-round4-check.XXXXXX")"
    trap 'rm -rf "$WORK"' EXIT
    if prepare; then
      say "CHECK OK - copies patched, built and tested. Nothing live was changed."
      say "To install: bash $0 --apply${STAR70:+ --star70=$STAR70}"
    else
      say "CHECK FAILED - see above. Nothing live was changed."
      exit 1
    fi
    ;;

  apply)
    grep -q MCM_PARK_ROUND4_RESOLVE "$ESL/src/controllers/CallController.ts" && die "round 4 is already installed in esl-manager"
    grep -q MCM_PARK_ROUND4_LOADER "$PARK_PY" && die "the round 4 loader is already installed"
    if [ -n "$STAR70" ] && grep -q "MCM_PARK_ROUND4_STAR70" "$DP_PY"; then die "*70 was already changed by round 4"; fi
    WORK="$(mktemp -d "${TMPDIR:-/tmp}/park-round4-apply.XXXXXX")"
    trap 'rm -rf "$WORK"' EXIT
    prepare || die "a check failed - nothing live was changed"
    say "=== calls in progress right now"
    docker exec mcm-freeswitch fs_cli -x "show calls count" 2>/dev/null | tail -2 || say "  (could not ask FreeSWITCH)"
    if [ "$YES" != 1 ]; then
      read -r -p "Install round 4${STAR70:+ with *70=$STAR70} and restart esl-manager${STAR70:+ and fs-xml-api}? [y/N] " ans
      case "${ans:-N}" in y|Y|yes|YES) ;; *) say "nothing changed"; exit 0 ;; esac
    fi
    STAMP="$(date -u +%Y%m%dT%H%M%SZ)"
    cp -p "$ESL/lib/index.js" "$ESL/lib/index.js.bak-$TAG-$STAMP"
    cp -a "$ESL/src" "$ESL/src.bak-$TAG-$STAMP"
    cp -p "$PARK_PY" "$PARK_PY.bak-$TAG-$STAMP"
    cp -p "$INGEST_PY" "$INGEST_PY.bak-$TAG-$STAMP"
    if [ -n "$STAR70" ]; then cp -p "$DP_PY" "$DP_PY.bak-$TAG-$STAMP"; fi
    say "backups: *.bak-$TAG-$STAMP"
    failed=0
    install_all || failed=1
    if [ $failed = 1 ]; then
      say "INSTALL STEP FAILED - restoring $STAMP"; restore "$STAMP"; exit 1
    fi
    esl_from=$(( $(stat -c %s "$ESL_LOG" 2>/dev/null || echo 0) + 1 ))
    dp_from=""
    pm2 restart esl-manager >/dev/null
    if [ -n "$STAR70" ]; then
      dp_from=$(( $(stat -c %s "$DP_LOG" 2>/dev/null || echo 0) + 1 ))
      pm2 restart fs-xml-api >/dev/null
    fi
    if verify "$esl_from" "$dp_from"; then
      say "INSTALLED $STAMP${STAR70:+ (*70=$STAR70)}."
      say "Undo: bash $0 --restore $STAMP"
      say "Backfill (optional, dry run first): python3 $PARK_PY --backfill ; then add --apply"
      say "Test plan: $KIT/TEST-PLAN.md"
    else
      say "SELF-CHECK FAILED - restoring $STAMP"
      restore "$STAMP" || true
      exit 1
    fi
    ;;

  restore)
    [ -n "$RESTORE_STAMP" ] || { say "usage: $0 --restore <STAMP printed by --apply>"; exit 2; }
    restore "$RESTORE_STAMP"
    ;;
esac
