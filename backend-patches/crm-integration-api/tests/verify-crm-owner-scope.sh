#!/bin/bash
# READ ONLY. Run on 181 as root, BEFORE and AFTER applying patch_crm_owner_scope.py.
#
# Every count here is printed next to a control, because a zero from a search
# proves nothing until the same search finds something known to be present. Five
# board rows were thrown away for want of exactly this.
#
#   ssh root@104.194.8.181 'bash /tmp/verify-crm-owner-scope.sh'
#
# Writes nothing, restarts nothing, and touches no tenant data.
set -u

TARGET="${TARGET:-/var/www/prod/crm-integration-api/dist/src/index.js}"

echo "host   : $(hostname)          (must be reliablesite)"
echo "target : $TARGET"
if [ ! -f "$TARGET" ]; then
  echo "MISSING. Stop."
  exit 2
fi
echo "md5    : $(md5sum "$TARGET" | awk '{print $1}')"
echo "mtime  : $(stat -c %y "$TARGET")"
echo ""

echo "== 1. Is the patch on disk? =="
echo "MCM_CRM_OWNER_SCOPE_V1        : $(grep -c 'MCM_CRM_OWNER_SCOPE_V1' "$TARGET")   (0 before, 1 after)"
echo "CONTROL is_integrated         : $(grep -c 'is_integrated' "$TARGET")   (must be > 0 — proves the file is readable and is the CRM bundle)"
echo "CONTROL invented marker       : $(grep -c 'MCM_ZZ_NO_SUCH_MARKER' "$TARGET")   (must be 0 — proves grep can return a real zero)"
echo ""

echo "== 2. Is the patch in the RUNNING process? =="
echo "A patch on disk is not a patch in the running process."
PID="$(pm2 pid crm-integration-api 2>/dev/null | tr -d '[:space:]')"
if [ -n "$PID" ] && [ -d "/proc/$PID" ]; then
  echo "pid            : $PID"
  echo "process started: $(ps -o lstart= -p "$PID")"
  echo "file  modified : $(stat -c %y "$TARGET")"
  echo ""
  echo "The process must be NEWER than the file, or it is running the old bytes."
else
  echo "could not resolve the pm2 pid for crm-integration-api"
fi
echo ""

echo "== 3. Lane E's health patch — present or not, this patch does not fight it =="
echo "expires_at in bundle    : $(grep -c 'expires_at' "$TARGET")"
echo "token_expired in bundle : $(grep -c 'token_expired' "$TARGET")"
echo "(Either count may be 0 or more. The two patches touch different functions:"
echo " this one is CRMRepository.settings, lane E's is CRMRepository.isConnected.)"
echo ""

echo "== 4. The scope keys are in BOTH filters, not just one =="
CO="$(grep -o 'companyId: userData.companyUuid' "$TARGET" | wc -l)"
CR="$(grep -o 'createdById: userData.userUuid' "$TARGET" | wc -l)"
echo "companyId: userData.companyUuid   : $CO"
echo "createdById: userData.userUuid    : $CR"
echo ""
echo "MEASURED on 181 before the patch, md5 7039913a66eff03573243950c20b8c16:"
echo "    companyId   23"
echo "    createdById  6"
echo "These are whole-bundle counts across every repository, not just this"
echo "method, which is why they are large. The gate is the DELTA, not the total:"
echo "the patch adds exactly 2 to each, one in the findOne and one in the"
echo "findOneAndUpdate inside CRMRepository.settings."
echo ""
echo "So: 23/6 before, 25/8 after. If the before numbers are not 23/6 the bundle"
echo "has been rebuilt since 20 Sep 2026 — re-read the method before trusting"
echo "this script, and check the anchors with patch_crm_owner_scope.py (no flag,"
echo "which reports and writes nothing)."
echo ""

echo "== 5. The two filters, decoded from the bundle =="
echo "This is the real proof. The bundle stores each module inside eval(\"...\"),"
echo "so grep alone cannot show the shape of the filter."
DECODER="$(dirname "$0")/show-settings-filter.cjs"
if [ -f "$DECODER" ]; then
  node "$DECODER" "$TARGET"
else
  echo "  show-settings-filter.cjs not found beside this script — copy both."
fi
echo ""
echo "Both filters must list companyId and createdById. If only one does, STOP:"
echo "the findOne and the findOneAndUpdate run as separate queries with nothing"
echo "between them, so a scope on one of them is not a scope."
echo ""

echo "== 6. Who owns what today, read-only. Optional. =="
ENVFILE=/var/www/prod/crm-integration-api/.env
if [ -f "$ENVFILE" ] && grep -q "MONGO" "$ENVFILE" 2>/dev/null; then
  URI="$(grep -m1 -E '^(DB_CONNECTION_STR|MONGO_URI|MONGODB_URI)=' "$ENVFILE" | cut -d= -f2-)"
  if [ -n "$URI" ]; then
    mongosh "$URI" --quiet --eval '
      const rows = db.crm_integrations.find({}, {companyId:1, createdById:1, type:1}).toArray();
      print("crm_integrations rows: " + rows.length);
      const byCompany = {};
      rows.forEach(r => {
        byCompany[r.companyId] = byCompany[r.companyId] || new Set();
        byCompany[r.companyId].add(r.createdById);
      });
      Object.keys(byCompany).forEach(c => {
        print("  company " + c + " : " + byCompany[c].size + " distinct creator(s)");
      });
      print("A company with more than one creator is one where this patch");
      print("changes who can reach what.");
    ' 2>&1 | sed 's/^/  /'
  else
    echo "  no connection string found in $ENVFILE — skipped"
  fi
else
  echo "  no readable mongo config — skipped. Section 5 is the real gate."
fi

echo ""
echo "Read-only. Nothing was written."
