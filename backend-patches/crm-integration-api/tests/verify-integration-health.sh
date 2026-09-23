#!/usr/bin/env bash
# Read-only preflight and post-check for the crm-integration-api health patch.
#
# Run this ON 104.194.8.181 ("reliablesite"). It writes nothing, restarts
# nothing and sends nothing to any provider. Every section prints a control
# beside its result, because a zero from a search proves nothing until the same
# search finds something known to be there.
#
#   ./verify-integration-health.sh          # before and after both work
set -euo pipefail

TARGET="/var/www/prod/crm-integration-api/dist/src/index.js"
ENVFILE="/var/www/prod/crm-integration-api/.env"

echo "host      $(hostname)   (this must say 'reliablesite')"
echo "date      $(date -u '+%Y-%m-%dT%H:%M:%SZ')"
echo

echo "== 1. the artefact =="
if [ ! -f "$TARGET" ]; then echo "MISSING $TARGET"; exit 2; fi
echo "file      $TARGET"
echo "md5       $(md5sum "$TARGET" | cut -d' ' -f1)"
echo "mtime     $(stat -c '%y' "$TARGET")"
PID="$(pgrep -f 'crm-integration-api/dist/src/index.js' | head -1 || true)"
if [ -n "$PID" ]; then
  echo "pid       $PID"
  echo "started   $(ps -o lstart= -p "$PID")"
  echo "          (the process must be NEWER than the file, or the patch is on disk only)"
else
  echo "pid       NOT RUNNING"
fi
echo

echo "== 2. is the patch in the running artefact? =="
MARKER="$(grep -c 'token_expired' "$TARGET" || true)"
ANCHOR="$(grep -c 'is_connected: { \$literal: true }' "$TARGET" || true)"
CONTROL="$(grep -c 'is_integrated' "$TARGET" || true)"
INVENTED="$(grep -c 'zzNoSuchMarkerZz' "$TARGET" || true)"
echo "token_expired (the patch)        $MARKER"
echo "\$literal projection (original)   $ANCHOR"
echo "is_integrated (CONTROL, present) $CONTROL"
echo "invented marker (CONTROL, absent)$INVENTED"
if [ "$CONTROL" = "0" ] || [ "$INVENTED" != "0" ]; then
  echo "CONTROLS FAILED - the search itself is not trustworthy; stop here"
  exit 3
fi
if [ "$MARKER" != "0" ]; then echo "=> PATCHED"; else echo "=> NOT PATCHED"; fi
echo

echo "== 3. does the data the patch exposes actually exist? (read-only) =="
URI="$(grep -m1 '^DB_CONNECTION_STR=' "$ENVFILE" | cut -d= -f2-)"
mongosh "$URI" --quiet --eval '
  var now = new Date();
  var total = db.crm_tokens.countDocuments({});
  var expired = db.crm_tokens.countDocuments({ expiredAt: { $lt: now } });
  var never = db.crm_tokens.countDocuments({ lastSyncedAt: null });
  print("crm_tokens rows                     " + total);
  print("with an expiry already in the past  " + expired + "   <- each of these reports is_connected:true today");
  print("with lastSyncedAt null              " + never + "   (only the Salesforce poller ever writes that field)");
  print("crm_integrations rows (CONTROL)     " + db.crm_integrations.countDocuments({}));
  db.crm_tokens.find({ expiredAt: { $lt: now } }, { type: 1, expiredAt: 1, companyId: 1, _id: 0 })
    .forEach(function (t) { print("  EXPIRED " + t.type + "  " + t.expiredAt.toISOString() + "  company=" + t.companyId); });
'
echo

echo "== 4. the answer the screen would get, both ways (read-only) =="
mongosh "$URI" --quiet --eval '
  var u = db.crm_tokens.findOne({});
  if (!u) { print("no tokens at all; nothing to compare"); quit(0); }
  print("--- what isConnected returns TODAY ---");
  printjson(db.crm_tokens.aggregate([
    { $match: { userId: u.userId } },
    { $group: { _id: "$type" } },
    { $project: { _id: 0, is_connected: { $literal: true }, is_integrated: { $literal: true }, type: "$_id" } }
  ]).toArray());
  print("--- what it returns WITH the patch ---");
  printjson(db.crm_tokens.aggregate([
    { $match: { userId: u.userId } },
    { $group: { _id: "$type", expiredAt: { $max: "$expiredAt" }, lastSyncedAt: { $max: "$lastSyncedAt" } } },
    { $project: { _id: 0, is_connected: { $literal: true }, is_integrated: { $literal: true }, type: "$_id",
                  expires_at: "$expiredAt", last_synced_at: "$lastSyncedAt",
                  token_expired: { $cond: [{ $and: [{ $ne: ["$expiredAt", null] }, { $lt: ["$expiredAt", "$$NOW"] }] }, true, false] } } }
  ]).toArray());
  print("is_connected must be identical in both lists. If it is not, stop.");
'
echo
echo "Nothing was written. Nothing was restarted. No provider was contacted."
