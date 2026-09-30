#!/bin/bash
# C4-a.2: are the refusal controls real? A control that cannot fail proves
# nothing, so this runs the proof three more times against MUTANT copies of the
# live SitePolicyService.js with one refusal removed each time. Each mutant must
# make its own control FAIL and leave the others alone.
#
# Nothing here touches 181. The mutants are copies made outside the repo.
set -u
REPO=${REPO:-$(cd "$(dirname "$0")/../../.." && pwd)}
PROOF=$REPO/backend-patches/default-api/c4-office-policy-save/prove-office-policy-save.cjs
RESCUED=$REPO/backend-patches/default-api/rescued-dist-only-source/default-api-dist
BASE=${BASE:-$(mktemp -d)}
LOG=$BASE/mutants
rm -rf "$LOG"; mkdir -p "$LOG"
URI=${URI:-'mysql://root:proofpw@127.0.0.1:33399/c4repro_mycountrymobile_db'}
# A node_modules carrying the same sequelize the live API runs (6.37.8).
MODULES=${MODULES:-/home/ucaas/UCAAS/mcm-repos/default-api/node_modules}

reset_db() {
  docker exec -i c4repro-mysql mysql -uroot -pproofpw -e \
    "drop database if exists c4repro_mycountrymobile_db; create database c4repro_mycountrymobile_db;" 2>/dev/null
  docker exec -i c4repro-mysql mysql -uroot -pproofpw c4repro_mycountrymobile_db \
    < "$REPO/backend-patches/default-api/c4-office-policy-save/schema-from-181.sql" 2>/dev/null
}

build() {  # build <name>; caller then mutates $LOG/<name>/dist/services/SitePolicyService.js
  local name=$1
  rm -rf "$LOG/$name"
  mkdir -p "$LOG/$name/dist/services" "$LOG/$name/dist/controllers" "$LOG/$name/dist/helpers"
  cp "$RESCUED"/services/*.js "$LOG/$name/dist/services/"
  cp "$RESCUED"/controllers/*.js "$LOG/$name/dist/controllers/"
  cp "$RESCUED"/helpers/*.js "$LOG/$name/dist/helpers/"
  ln -s "$MODULES" "$LOG/$name/node_modules"
}

run() {  # run <name> -> prints the result lines
  reset_db
  node "$PROOF" --dist "$LOG/$1/dist" --modules "$LOG/$1" --mysql "$URI" > "$LOG/$1.txt" 2>&1
  echo $? > "$LOG/$1.exit"
}

echo "=== 0 BASELINE: the unmutated live bytes ==="
build baseline
run baseline
echo "  exit $(cat $LOG/baseline.exit)"
grep -c PASS "$LOG/baseline.txt" | sed 's/^/  PASS lines: /'
grep "FAIL" "$LOG/baseline.txt" | sed 's/^/  /'
tail -2 "$LOG/baseline.txt" | head -1 | sed 's/^/ /'

echo
echo "=== 1 MUTANT: the version check removed (control 3 must fail) ==="
build m_version
python3 - "$LOG/m_version/dist/services/SitePolicyService.js" <<'PY'
import io, re, sys
p = sys.argv[1]; s = io.open(p, encoding="utf-8").read()
# Neutralise the optimistic-lock refusal.
n = len(re.findall(r'409', s))
s = s.replace('409', '200')
io.open(p, "w", encoding="utf-8").write(s)
print("  mutated %d occurrences of 409" % n)
PY
run m_version
echo "  exit $(cat $LOG/m_version.exit)"
grep "FAIL" "$LOG/m_version.txt" | sed 's/^/  /'

echo
echo "=== 2 MUTANT: the office-ownership check removed (control 4 must fail) ==="
build m_office
python3 - "$LOG/m_office/dist/services/SitePolicyService.js" <<'PY'
import io, sys
p = sys.argv[1]; s = io.open(p, encoding="utf-8").read()
old = 'throw new SitePolicyError("Office could not be found in your company.", 404);'
assert s.count(old) == 1, s.count(old)
# A statement, not a comment: the throw is the body of an unbraced `if`.
io.open(p, "w", encoding="utf-8").write(s.replace(old, 'void 0; /* mutant: refusal removed */'))
print("  removed the 404 refusal")
PY
run m_office
echo "  exit $(cat $LOG/m_office.exit)"
grep "FAIL" "$LOG/m_office.txt" | sed 's/^/  /'

echo
echo "=== 3 MUTANT: the contract validation removed (control 5 must fail) ==="
build m_contract
python3 - "$LOG/m_contract/dist/services/policyRegistry.js" <<'PY'
import io, sys
p = sys.argv[1]; s = io.open(p, encoding="utf-8").read()
old = "const validateOfficePolicySettings = (section, settings) => {"
assert s.count(old) == 1
io.open(p, "w", encoding="utf-8").write(
    s.replace(old, old + "\n    if (true) return []; /* mutant: contract not enforced */", 1))
print("  made the office contract accept anything")
PY
run m_contract
echo "  exit $(cat $LOG/m_contract.exit)"
grep "FAIL" "$LOG/m_contract.txt" | sed 's/^/  /'

echo
echo "=== 4 MUTANT: a rolled-back insert that burns ids (the id checks must fail) ==="
build m_burn
python3 - "$LOG/m_burn/dist/services/SitePolicyService.js" <<'PY'
import io, sys
p = sys.argv[1]; s = io.open(p, encoding="utf-8").read()
old = 'throw new SitePolicyError("Office could not be found in your company.", 404);'
assert s.count(old) == 1
# Allocate an id inside the transaction, then still refuse: exactly what a
# rolled-back write leaves behind, and what the cached counter could not see.
new = ('yield database_1.sequelize.query("insert into site_policy_sections '
       '(uuid, company_uuid, site_uuid, section, settings, version, created_at, updated_at) '
       'values (uuid(), \'x\', \'y\', \'recording\', \'{}\', 1, now(), now())");'
       ' yield database_1.sequelize.query("delete from site_policy_sections where company_uuid=\'x\'"); '
       + old)
io.open(p, "w", encoding="utf-8").write(s.replace(old, new, 1))
print("  the 404 path now burns an id before refusing")
PY
run m_burn
echo "  exit $(cat $LOG/m_burn.exit)"
grep "FAIL" "$LOG/m_burn.txt" | sed 's/^/  /'
