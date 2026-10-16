bash -n server/services-104/install-log-rotation.sh
bash -n server/services-104/log-rotation/sweep-service-logs.sh
bash -n server/services-104/log-rotation/test/install-log-rotation.test.sh
bash -n server/services-104/apply-numbers-round-3.sh
bash -n server/services-104/numbers-round-3/patch-tree.sh
bash -n server/services-104/numbers-round-3/test/patch-tree.test.sh
bash -n server/services-104/install-sms-api-fax.sh
bash -n server/services-104/retire-released-stock.sh
bash -n server/services-104/apply-plan-id-fix.sh
bash -n server/services-104/numbers-round-3/test/retire-released-stock.test.sh
python3 -c "import ast, sys; [ast.parse(open(f).read(), f) for f in sys.argv[1:]]" server/services-104/numbers-round-3/patch_dist.py server/services-104/numbers-round-3/test/dying_patcher.py server/services-104/plan-id-fix/patch_dist.py
shellcheck --severity=error server/services-104/install-log-rotation.sh server/services-104/log-rotation/sweep-service-logs.sh server/services-104/log-rotation/test/install-log-rotation.test.sh
command -v logrotate >/dev/null || [ -x /usr/sbin/logrotate ] || sudo apt-get install -y --no-install-recommends logrotate
REQUIRE_LOGROTATE=1 REQUIRE_NODE=1 bash server/services-104/log-rotation/test/install-log-rotation.test.sh
bash server/services-104/numbers-round-3/test/retire-released-stock.test.sh
