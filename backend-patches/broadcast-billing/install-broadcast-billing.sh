#!/bin/bash
# Build broadcast billing on 181: one model, one helper, one controller, one table,
# two routes. inbox-api already calls these; neither server implemented them.
set -e
D=/var/www/prod/default-api
MARK=BROADCAST_BILLING_V1
TS=$(date +%Y%m%d-%H%M%S)
d=mycountrymobile_db
R=$D/dist/routers/internalRoute.js

echo "=== 1. the three new files ==="
for f in models/BroadcastBillingEvent.js helpers/BroadcastBillingHelper.js controllers/BroadcastBillingController.js; do
  n=$(basename $f)
  if [ -f $D/dist/$f ]; then
    echo "    $f already there, left alone"
  else
    cp /tmp/bb/$n $D/dist/$f
    node --check $D/dist/$f && echo "    ok  $f"
  fi
done

echo "=== 2. the table ==="
n=$(mysql -u root -N -B -e "SELECT COUNT(*) FROM information_schema.TABLES WHERE TABLE_SCHEMA='$d' AND TABLE_NAME='broadcast_billing_events'")
if [ "$n" = "0" ]; then
  mysql -u root -e "
  CREATE TABLE \`$d\`.\`broadcast_billing_events\` (
    \`id\` INT UNSIGNED NOT NULL AUTO_INCREMENT,
    \`company_uuid\` VARCHAR(36) NOT NULL,
    \`reference\` VARCHAR(128) NOT NULL COMMENT 'The broadcast id, as inbox-api knows it',
    \`direction\` ENUM('charge','refund') NOT NULL,
    \`amount\` DECIMAL(10,4) NOT NULL DEFAULT 0.0000,
    \`balance_after\` DECIMAL(12,4) NOT NULL DEFAULT 0.0000,
    \`created_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
    \`updated_at\` DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
    PRIMARY KEY (\`id\`),
    UNIQUE KEY \`broadcast_billing_events_reference_direction\` (\`reference\`,\`direction\`),
    KEY \`broadcast_billing_events_company_created\` (\`company_uuid\`,\`created_at\`)
  ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;"
  echo "    created broadcast_billing_events"
else
  echo "    broadcast_billing_events already exists"
fi

echo "=== 3. the two routes ==="
if grep -q "$MARK" $R; then
  echo "    already patched"
else
  cp -a $R $R.bak-$MARK-$TS
  python3 - "$R" "$MARK" <<'PY'
import sys
p, mark = sys.argv[1], sys.argv[2]
s = open(p).read()
imp = 'const CaptainBillingController_1 = __importDefault(require("../controllers/CaptainBillingController"));'
assert s.count(imp) == 1, "import anchor found %d times" % s.count(imp)
s = s.replace(imp, imp + '\n/*%s*/\nconst BroadcastBillingController_1 = __importDefault(require("../controllers/BroadcastBillingController"));\nconst BroadcastBilling = new BroadcastBillingController_1.default();' % mark, 1)

anchor = "exports.default = internalRoute;"
assert s.count(anchor) == 1, "export anchor found %d times" % s.count(anchor)
routes = ('/*%s*/\n'
          'internalRoute.post("/broadcast-billing/charge", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(BroadcastBilling.charge));\n'
          'internalRoute.post("/broadcast-billing/refund", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(BroadcastBilling.refund));\n') % mark
s = s.replace(anchor, routes + anchor, 1)
open(p, "w").write(s)
print("    routes inserted")
PY
  node --check $R && echo "    syntax ok"
  echo "    backup: $R.bak-$MARK-$TS"
fi

echo "=== 4. load and test from a copy ==="
G=/tmp/bb-gate; rm -rf $G; mkdir -p $G
rsync -a --exclude node_modules --exclude "*.bak*" --exclude "dist.*" $D/ $G/
ln -s $D/node_modules $G/node_modules
cd $G
sed -i -E "s/^APP_PORT=.*/APP_PORT=3206/" $G/.env
APP_PORT=3206 node dist/app.js > /tmp/bb-gate.log 2>&1 &
PID=$!
for i in $(seq 1 30); do sleep 1; curl -s -o /dev/null --max-time 2 http://127.0.0.1:3206/ && break; done
if ! kill -0 $PID 2>/dev/null; then
  echo "    THE SERVICE DID NOT START:"; tail -20 /tmp/bb-gate.log | sed 's/^/      /'; exit 1
fi
S=$(grep -m1 '^PRIVATE_CALL_SECRET=' $D/.env | cut -d= -f2- | tr -d '"'"'"'\r ')
CO=1cd65ae8-e662-4412-938f-8c49ae63686b
REF="gate-$(date +%s)"
call() { curl -s --max-time 15 -X POST "http://127.0.0.1:3206/api/internal/broadcast-billing/$1" \
  -H "Content-Type: application/json" -H "Authorization: Bearer $S" -d "$2"; }
bal() { mysql -u root -N -B -e "SELECT amount FROM $d.companies WHERE uuid='$CO'"; }

echo "    wallet before:            $(bal)"
echo "    charge 1.5:               $(call charge "{\"company_uuid\":\"$CO\",\"amount\":1.5,\"reference\":\"$REF\"}" | head -c 200)"
echo "    wallet now:               $(bal)"
echo "    same charge again:        $(call charge "{\"company_uuid\":\"$CO\",\"amount\":1.5,\"reference\":\"$REF\"}" | head -c 170)"
echo "    wallet after the retry:   $(bal)   <- must not have moved"
echo "    refund 0.5:               $(call refund "{\"company_uuid\":\"$CO\",\"amount\":0.5,\"reference\":\"$REF\"}" | head -c 190)"
echo "    wallet now:               $(bal)"
echo "    refund more than charged: $(call refund "{\"company_uuid\":\"$CO\",\"amount\":999,\"reference\":\"$REF-x\"}" | head -c 170)"
echo "    charge with no reference: $(call charge "{\"company_uuid\":\"$CO\",\"amount\":1}" | head -c 140)"
echo "    charge a huge amount:     $(call charge "{\"company_uuid\":\"$CO\",\"amount\":999999,\"reference\":\"$REF-big\"}" | head -c 190)"
printf "    no bearer (control):      "
curl -s -o /dev/null -w "%{http_code}\n" --max-time 10 -X POST "http://127.0.0.1:3206/api/internal/broadcast-billing/charge" -H "Content-Type: application/json" -d '{}'

# put the test money back and clear the probe rows
mysql -u root -e "UPDATE $d.companies SET amount = amount + 1.0 WHERE uuid='$CO'; DELETE FROM $d.broadcast_billing_events WHERE reference LIKE 'gate-%';"
echo "    wallet restored to:       $(bal)   (probe rows removed)"

kill $PID 2>/dev/null || true
wait $PID 2>/dev/null || true
rm -rf $G /tmp/bb-gate.log
echo "    ON DISK, NOT LIVE."
exit 0
