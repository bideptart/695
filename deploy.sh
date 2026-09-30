#!/bin/bash
set -e

REPO=/home/captain/repo
PROD=/var/www/prod

echo "=== [1/6] Pulling latest code ==="
cd $REPO && git pull origin main

# The pull above can rewrite this very script. Bash reads a script incrementally
# from the file handle it opened at startup, and git replaces the file by
# rename, so everything below here would still be executed from the *pre-pull*
# copy — meaning any change to deploy.sh itself silently takes effect one deploy
# late, while still exiting 0. That is exactly how the Celery worker block
# shipped but never ran on 2026-09-17.
#
# So re-exec once, from the file as it now stands. DEPLOY_REEXEC stops the new
# process doing the same thing again; the second pull would be a no-op anyway,
# but a guard is cheaper than trusting that.
if [ -z "${DEPLOY_REEXEC:-}" ]; then
  echo "--- re-running deploy.sh as pulled ---"
  export DEPLOY_REEXEC=1
  exec bash "$0" "$@"
fi

echo ""
echo "=== [2/6] Deploying Python services ==="

echo "--- captain-api ---"
rsync -a --exclude '.env' --exclude '.venv' --exclude '__pycache__' --exclude '*.pyc' \
  $REPO/mcm-repos/captain-api/app/ /root/captain-api-py/app/
rsync -a --exclude '.env' --exclude '.venv' --exclude '__pycache__' --exclude '*.pyc' \
  $REPO/mcm-repos/captain-api/migrations/ /root/captain-api-py/migrations/

echo "--- livekit-service + livekit-agent (same folder) ---"
rsync -a --exclude '.env' --exclude '.venv' --exclude '__pycache__' --exclude '*.pyc' \
  $REPO/mcm-repos/livekit-service/ /root/livekit-service/

echo "--- composio-service ---"
rsync -a --exclude '.env' --exclude '.venv' --exclude '__pycache__' --exclude '*.pyc' \
  $REPO/mcm-repos/composio-service/ /root/composio-service/

echo ""
echo "=== [3/6] Building + deploying Node services ==="

for svc in default-api calendar-api campaign-api chat-api contact-api crm-integration-api media-api notification-api security-api sms-api socket-api socket-presence-api tenant-api video-api; do
  echo "--- $svc ---"
  cd $REPO/mcm-repos/$svc
  npm install --silent
  npm run build
  rsync -a --exclude '.env' dist/ $PROD/$svc/dist/
  rsync -a --exclude '.env' package.json $PROD/$svc/
done

echo ""
echo "=== [4/6] Building + deploying frontend ==="
cd $REPO/frontend
# HUSKY=0: frontend's `prepare` script runs husky, which looks for .git in the
# directory it is run from. The checkout's .git is one level up at $REPO, so it
# exits non-zero and `set -e` kills the deploy here — before any service is
# restarted. Nothing in this repo uses git hooks on the server anyway.
HUSKY=0 npm install --silent
# build:sdk MUST run before the main build: it writes straight into
# public/packs/js/sdk.js, and `vite build` (main app) copies public/'s
# contents into dist/ as part of ITS OWN build -- run in the other order
# and dist/ ships whatever sdk.js was already sitting in public/ from the
# last time someone happened to run build:sdk by hand, not this commit's.
# That's exactly how the backend:'inbox-api' widget feature shipped in
# src/sdk/index.js but never actually reached production.
npm run build:sdk
npm run build
rsync -a dist/ /var/www/captain-portal/dist/

# Prune assets no build has produced in a fortnight.
#
# Deliberately not `rsync --delete`. The app is code-split, so a browser with
# it already open is holding an index.html that names the previous build's
# chunks; deleting those the moment a deploy lands 404s that session's next
# lazy-loaded route. The old files are not litter, they are what keeps open
# sessions working — they just have no reason to live forever.
#
# Without any pruning they never leave, because rsync only ever adds: one build
# is 447 files, and the server had reached 5,420 of them (220MB) inside a week.
#
# Fourteen days is chosen to be a no-op on the day it ships — nothing in
# assets/ was older than seven — and is far longer than any session survives,
# helped by the in-app new-build notice that asks people to reload. It works
# because every build regenerates every file and `rsync -a` carries that mtime
# across, so age here really does mean "which build produced this".
if [ -d /var/www/captain-portal/dist/assets ]; then
  pruned=$(find /var/www/captain-portal/dist/assets -type f -mtime +14 -print -delete | wc -l)
  echo "--- pruned $pruned asset(s) older than 14 days ---"
fi

echo ""
echo "=== [5/6] Building + deploying admin-portal ==="
cd $REPO/admin-portal
# .env.production holds the real VITE_API_BASE_URL/VITE_WEB_APP_URL/
# VITE_TURNSTILE_SITE_KEY -- Vite bakes VITE_* vars in at build time, not
# runtime, so this file has to exist HERE on the server before `npm run
# build` runs (it's gitignored like every other .env*, so it never
# arrives via the git pull above -- create/update it on the server
# directly, not through git).
npm install --silent
npm run build
rsync -a dist/ /var/www/admin-captain-portal/dist/

# Same reasoning as frontend's own prune above -- admin-portal is also a
# Vite build with hashed, code-split chunks.
if [ -d /var/www/admin-captain-portal/dist/assets ]; then
  pruned=$(find /var/www/admin-captain-portal/dist/assets -type f -mtime +14 -print -delete | wc -l)
  echo "--- pruned $pruned asset(s) older than 14 days ---"
fi

echo ""
echo "=== [6/6] Restarting all services ==="
pm2 restart captain-api livekit-service livekit-agent composio-service \
  default-api calendar-api campaign-api chat-api contact-api crm-integration-api \
  media-api notification-api security-api sms-api socket-api socket-presence-api \
  tenant-api video-api

# The Copilot transcript worker runs beside captain-api rather than inside it:
# captain-api serves HTTP, while this subscribes to NATS (socket.emitRoom,
# emitter="transcript") and writes the call store that the console's Copilot
# panel and Ask box read. esl-manager publishes those events and NATS carries
# them, but with nothing consuming them the turns are never stored — so every
# call looks to Copilot like a call with no transcript.
#
# Handled separately from the restart list above because `pm2 restart` fails on
# a process that was never created, and `set -e` would abort the whole deploy.
if pm2 describe copilot-transcript-worker > /dev/null 2>&1; then
  pm2 restart copilot-transcript-worker
else
  echo "--- copilot-transcript-worker not in pm2 yet: creating it ---"
  pm2 start /root/captain-api-py/.venv/bin/python \
    --name copilot-transcript-worker \
    --cwd /root/captain-api-py \
    --interpreter none \
    -- -m app.workers.copilot_transcript_worker
fi

# --- NATS bridge ------------------------------------------------------------
# socket-api publishes transcript.request to the fleet bus while esl-manager
# listens on this box's local one, so transcription is never started. The
# bridge carries that subject in, and socket.emitRoom back out. It does nothing
# unless NATS_BRIDGE_REMOTE_URL is set in captain-api's .env.
if pm2 describe captain-nats-bridge > /dev/null 2>&1; then
  pm2 restart captain-nats-bridge
else
  echo "--- captain-nats-bridge not in pm2 yet: creating it ---"
  pm2 start /root/captain-api-py/.venv/bin/python \
    --name captain-nats-bridge \
    --cwd /root/captain-api-py \
    --interpreter none \
    -- -m app.workers.nats_bridge_worker
fi

# --- Celery worker ----------------------------------------------------------
# Every .delay() in captain-api — PDF parsing, site crawling, FAQ building,
# embeddings, Composio seeding — needs a worker to pick the task up. Without
# one the box has been running CELERY_TASK_ALWAYS_EAGER=true, which makes
# .delay() run the task inline inside the HTTP request: a crawl blocks the
# upload response, and anything still running is lost on restart.
#
# Concurrency is pinned rather than left at the default (one process per CPU)
# because this box already runs twenty pm2 services; these tasks wait on the
# network far more than on the CPU, so two is plenty.
#
# Flip CELERY_TASK_ALWAYS_EAGER to false in captain-api's .env once this is
# running — with the flag still true the worker starts and simply sits idle,
# so the order is safe either way.
if pm2 describe captain-celery-worker > /dev/null 2>&1; then
  pm2 restart captain-celery-worker
else
  echo "--- captain-celery-worker not in pm2 yet: creating it ---"
  pm2 start /root/captain-api-py/.venv/bin/celery \
    --name captain-celery-worker \
    --cwd /root/captain-api-py \
    --interpreter none \
    -- -A app.workers.celery_app worker --loglevel=info -Q default,low --concurrency=2
fi

pm2 save

echo ""
echo "=== Deploy complete ==="
