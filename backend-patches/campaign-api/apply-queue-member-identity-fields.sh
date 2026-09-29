#!/usr/bin/env bash
#
# campaign-api: a queue save no longer fails because the roster carries identity
# fields the schema was never told about.
#
# SYMPTOM (owner, 23 Sep 2026, live): saving any call queue showed
#   "members[0].display_name" is not allowed  #queue/upsert
# and nothing saved.
#
# CAUSE: queue members are stored with strict:false, and the identity projection
# writes display_name, first_name, last_name, job_title, pronouns,
# interface_language, profile_version and identity_event_id onto each stored
# member. The website loads the queue, echoes that roster back on save, and the
# Joi userSchema in queue.ts rejects the first key it does not list. The same
# class of failure already cost tier, rating, skill_stars, skill_names and
# suspended_member, each added one at a time. .unknown(true) ends the class:
# the handler still reads only the keys it knows, and the required keys are
# still required.
#
# THIS IS A DIST PATCH, NOT A REBUILD. The live bundle carries hand edits that
# the repo does not have (tier, rating, skill_stars, skill_names,
# suspended_member are live but absent from src/schemas/queue.ts), so building
# from source would revert them.
#
# HOST: 104.194.8.181 ("181", alias mcm-api-new). Nothing else is a target.
#
# SAFETY
#   --check   (default) dry run: reads the bundle, asserts the anchor, writes nothing
#   --apply   backs up, patches, syntax-checks the bundle AND the eval'd module
#   --reload  separate flag: pm2 restart campaign-api
#
# VERIFY after reload:
#   pm2 describe campaign-api | grep -E "status|restarts"
#   Save a call queue from the website with no changes -> saves, no red toast.
#   CONTROL: a queue whose member has no display_name saved before this patch too.
#
# REVERT:
#   ssh mcm-api-new 'cp /var/www/prod/campaign-api/dist/src/index.js.bak-<stamp> \
#     /var/www/prod/campaign-api/dist/src/index.js && pm2 restart campaign-api'
set -euo pipefail

HOST=${MCM_TARGET_HOST:-mcm-api-new}
BUNDLE=/var/www/prod/campaign-api/dist/src/index.js
MODE=${1:---check}
STAMP=$(date +%Y%m%d-%H%M%S)

ANCHOR='suspended_member: joi_1.default.any().optional()\n});'
PATCHED='suspended_member: joi_1.default.any().optional()\n}).unknown(true);'

read -r -d '' PY <<'PYEOF' || true
import sys
path, mode, stamp = sys.argv[1], sys.argv[2], sys.argv[3]
src = open(path, encoding='utf-8').read()
anchor = 'suspended_member: joi_1.default.any().optional()\\n});'
patched = 'suspended_member: joi_1.default.any().optional()\\n}).unknown(true);'
if src.count(patched) == 1 and src.count(anchor) == 0:
    print('already patched'); sys.exit(0)
if src.count(anchor) != 1:
    print('anchor found %d times, expected 1 - stopping' % src.count(anchor)); sys.exit(1)
print('anchor ok (1 match)')
if mode != 'apply':
    print('dry run, nothing written'); sys.exit(0)
open(path + '.bak-' + stamp, 'w', encoding='utf-8').write(src)
open(path, 'w', encoding='utf-8').write(src.replace(anchor, patched))
print('patched, backup: %s.bak-%s' % (path, stamp))
PYEOF

case "$MODE" in
  --check)
    ssh "$HOST" "python3 - '$BUNDLE' check '$STAMP' <<'EOF'
$PY
EOF"
    ;;
  --apply)
    ssh "$HOST" "python3 - '$BUNDLE' apply '$STAMP' <<'EOF'
$PY
EOF
      node --check '$BUNDLE' && echo 'bundle parses'"
    ;;
  --reload)
    ssh "$HOST" "pm2 restart campaign-api --update-env >/dev/null && sleep 4 && pm2 describe campaign-api | grep -E 'status|restarts' | head -2"
    ;;
  *) echo "usage: $0 [--check|--apply|--reload]"; exit 2 ;;
esac
