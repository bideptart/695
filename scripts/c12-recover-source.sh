#!/bin/bash
# Prepare default-api's source so it can be built again, then try to build C12.
#
# Run ON the backend server (104.131.68.96) as root. It is SAFE: it works in a
# git worktree and never writes to /var/www/prod or restarts anything.
#
# Background: eight modules the running code imports exist only as compiled
# JavaScript - their TypeScript was lost with server 181. Until they are ported
# back, no build of default-api is usable, and C12 cannot ship.
#
#   ./c12-recover-source.sh prepare   set up the worktree, extract the 8 modules
#   ./c12-recover-source.sh build     try to build, list what is still missing
#   ./c12-recover-source.sh status    what is done and what remains
set -uo pipefail

REPO=/opt/mcm-repos/default-api
DIST=/var/www/prod/default-api/dist
WT=/root/wt-c12-recover
BRANCH=build/c12-deployable-20260921
OUT=/root/c12-recovery

# All 14, found by building and reading what the compiler could not resolve.
# Every one exists as compiled JS in the deployed tree.
MODULES="services/AuditLogService services/PermissionTreeService services/AdminScopeService services/PersonRemovalHooks helpers/permissionTree lib/companySection lib/blockReach lib/eslRegistrations lib/provisioningTemplates middlewares/RoleGuard middlewares/WorkdayPermissionGuard middlewares/CompanyPolicyLock middlewares/VoicemailPinPolicy middlewares/SignupTokenAuth"

say() { printf '%s\n' "$*"; }

prepare() {
  git config --global --add safe.directory '*' 2>/dev/null
  cd "$REPO" || { say "no repo at $REPO"; exit 1; }

  say "--- worktree on the C12 branch (your main checkout is untouched) ---"
  git worktree remove --force "$WT" 2>/dev/null
  git worktree add -f "$WT" "$BRANCH" || exit 1
  ln -sfn "$REPO/node_modules" "$WT/node_modules"
  say "    $WT  @ $(git -C "$WT" log -1 --format='%h %s' | cut -c1-60)"

  say ""
  say "--- the compiled modules you need to port back to TypeScript ---"
  mkdir -p "$OUT/compiled"
  for m in $MODULES; do
    f=$(find "$DIST" -path "*${m}.js" ! -name '*.bak*' | head -1)
    if [ -n "$f" ]; then
      mkdir -p "$OUT/compiled/$(dirname "$m")"
      cp "$f" "$OUT/compiled/$m.js"
      printf '    %-40s %6s bytes   exports: %s\n' "$m.js" "$(stat -c%s "$f")" \
        "$(grep -ohE 'exports\.[A-Za-z_]+ =' "$f" | sed 's/exports\.//;s/ =//' | sort -u | tr '\n' ' ')"
    else
      printf '    %-40s NOT FOUND in dist\n' "$m.js"
    fi
  done
  say ""
  say "    copies are in $OUT/compiled/ - port each to $WT/src/<same path>.ts"

  say ""
  say "--- interface fields the live database has but the types do not ---"
  for pair in companies:caller_id_name did_numbers:caller_id_name sites:extension_prefix; do
    t=${pair%%:*}; c=${pair#*:}
    n=$(mysql -N -B -e "SELECT COUNT(*) FROM information_schema.columns WHERE table_schema='mycountrymobile_db' AND table_name='$t' AND column_name='$c'" 2>/dev/null)
    printf '    %-34s in database: %s\n' "$t.$c" "${n:-?}"
  done
  say "    add these to ICompany / IDid / ISite, and to IPlan:"
  say "      sort_order, billing_model, product_line, tier_rank, show_on_pricing, pool_size"
}

build() {
  [ -d "$WT" ] || { say "run 'prepare' first"; exit 1; }
  cd "$WT" || exit 1
  say "--- building (nothing is deployed) ---"
  if npm run build >/tmp/c12-build.log 2>&1 && [ -d dist ]; then
    say "    BUILD OK"
    say ""
    say "--- C12 artefacts produced ---"
    find dist -iname '*c12*' | sed 's/^/      /'
    say ""
    say "    Next: transplant ONLY these into $DIST."
    say "    Do NOT copy the whole dist - the live one carries 27 hand-patches"
    say "    from other sessions, including three features that exist nowhere else."
  else
    say "    BUILD FAILED. What is still missing:"
    say ""
    grep -oE "Cannot find module '[^']+'" /tmp/c12-build.log | sort -u | sed 's/^/      missing module: /'
    grep -oE "Property '[a-z_]+' does not exist on type '[A-Za-z]+'" /tmp/c12-build.log | sort -u | sed 's/^/      missing field:  /'
    say ""
    say "      total errors: $(grep -c 'error TS' /tmp/c12-build.log)"
    say "      full log: /tmp/c12-build.log"
  fi
}

status() {
  say "--- modules still absent from TypeScript ---"
  cd "$REPO" 2>/dev/null || exit 1
  local missing=0
  for m in $MODULES; do
    if [ -f "$WT/src/$m.ts" ]; then
      printf '    %-40s ported\n' "$(basename "$m")"
    else
      printf '    %-40s STILL MISSING\n' "$(basename "$m")"; missing=$((missing+1))
    fi
  done
  say ""
  say "    $missing of 14 still to port"
  say ""
  say "--- already done, do not redo ---"
  say "    C12 database migrations: $(mysql -N -B -e "SELECT COUNT(*) FROM mycountrymobile_db.SequelizeMeta WHERE name LIKE '%c12%'" 2>/dev/null) of 3 recorded as run"
}

case "${1:-status}" in
  prepare) prepare ;;
  build)   build ;;
  status)  status ;;
  *) say "usage: $0 {prepare|build|status}"; exit 2 ;;
esac
