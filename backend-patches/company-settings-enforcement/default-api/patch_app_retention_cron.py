#!/usr/bin/env python3
"""Company > Policies > Data retention: register the nightly sweep in the LIVE
dist/app.js (copy dist/services/RetentionSweepService.js in first - it is the
tsc output of src/services/RetentionSweepService.ts, unchanged).

Runs at 03:40 UTC on pm2 instance 0 only, like every other cron here. DRY RUN
until /var/www/prod/default-api/.env carries RETENTION_SWEEP_MODE=apply: the
sweep then only logs what it would remove ("retentionSweep (dry-run): ...").

    python3 patch_app_retention_cron.py            # dry run
    python3 patch_app_retention_cron.py --apply    # backup + write
"""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from _patchlib import run

REPLACEMENTS = [
    (
        "require the sweep",
        'const CronController_1 = __importDefault(require("./controllers/CronController"));\n',
        'const CronController_1 = __importDefault(require("./controllers/CronController"));\n'
        'const RetentionSweepService_1 = require("./services/RetentionSweepService");\n',
    ),
    (
        "nightly retention sweep at 03:40 UTC",
        '''        /* Runs once per day at 02:30 UTC */
        node_cron_1.default.schedule("30 2 * * *", () => __awaiter(void 0, void 0, void 0, function* () {
            const cronHandle = new CronController_1.default();
            yield cronHandle.cleanupDeletedDIDNumbersCron();
        }), cronOptions);
''',
        '''        /* Runs once per day at 02:30 UTC */
        node_cron_1.default.schedule("30 2 * * *", () => __awaiter(void 0, void 0, void 0, function* () {
            const cronHandle = new CronController_1.default();
            yield cronHandle.cleanupDeletedDIDNumbersCron();
        }), cronOptions);
        /* Runs once per day at 03:40 UTC. Company > Policies > Data retention:
           removes recordings and voicemails past the company's limit. Dry run
           unless RETENTION_SWEEP_MODE=apply - see services/RetentionSweepService.js. */
        node_cron_1.default.schedule("40 3 * * *", () => __awaiter(void 0, void 0, void 0, function* () {
            yield (0, RetentionSweepService_1.runRetentionSweep)();
        }), cronOptions);
''',
    ),
]

if __name__ == "__main__":
    run("/var/www/prod/default-api/dist/app.js", REPLACEMENTS, "retention-cron")
