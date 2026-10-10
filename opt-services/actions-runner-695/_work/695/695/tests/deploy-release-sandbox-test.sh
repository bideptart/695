#!/usr/bin/env bash
#
# Proves scripts/deploy-release.sh refuses what it says it refuses, and that a
# rollback really puts the old build back.
#
#   bash tests/deploy-release-sandbox-test.sh
#
# Everything happens in a temporary directory: a throwaway git "remote", a fake
# project whose build takes milliseconds, and two fake live sites. It touches no
# real site, no network and nothing outside its own directory.
#
# A check that only ever sees the happy path proves nothing, so most of these
# are refusals - and each refusal is paired with the same deploy succeeding once
# the reason for refusing is removed.

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# DEPLOY_RELEASE_SCRIPT lets a deliberately broken copy be run through these
# checks, to prove they can fail.
SCRIPT="${DEPLOY_RELEASE_SCRIPT:-$REPO_ROOT/scripts/deploy-release.sh}"
BOX="$(mktemp -d)"
trap 'rm -rf "$BOX"' EXIT

export MCM_DEPLOY_STATE="$BOX/state"
export MCM_DEPLOY_LOG="$BOX/deploys.log"
export MCM_DEPLOY_LOCK="$BOX/deploy.lock"
export MCM_DEPLOY_CONF_DIR="$BOX/conf"
export MCM_GITHUB_TOKEN_FILE="$BOX/no-token"
export MCM_SMOKE_LOCAL=1
export MCM_SMOKE_SLEEP=0
export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid

passed=0; failed=0
ok()   { passed=$((passed + 1)); }
fail() { failed=$((failed + 1)); echo "FAIL $1"; [ -n "${2:-}" ] && echo "$2" | tail -12 | sed 's/^/     /'; }
# expect <what> <exit code wanted> <text the output must contain> -- command...
expect() {
  local what="$1" want_rc="$2" want_text="$3"; shift 4
  local out rc
  out=$("$@" 2>&1); rc=$?
  if [ "$rc" = "$want_rc" ] && printf '%s' "$out" | grep -qF -- "$want_text"; then ok
  else fail "$what (exit $rc, wanted $want_rc and \"$want_text\")" "$out"; fi
}
check() { if [ "$2" = "$3" ]; then ok; else fail "$1 (got \"$2\", wanted \"$3\")"; fi; }

REMOTE="$BOX/remote.git"
WORK="$BOX/work"
STAGING_LIVE="$BOX/live-staging"
PROD_LIVE="$BOX/live-production"
git init --quiet --bare "$REMOTE"
git init --quiet -b develop "$WORK"

# The fake project. Each file in pages/ becomes one hashed chunk, like a route.
mkdir -p "$WORK/pages"
cat > "$WORK/build.sh" <<'EOF'
set -e
rm -rf dist; mkdir -p dist/assets
for f in pages/*.txt; do
  name=$(basename "$f" .txt)
  hash=$(sha256sum "$f" | cut -c1-8)
  { echo "// $name"; cat "$f"; cat api-origin.txt 2>/dev/null || true; } > "dist/assets/$name-$hash.js"
done
entry=$(ls dist/assets | grep '^index-' | head -1)
echo "<html><script src=\"/assets/$entry\"></script></html>" > dist/index.html
EOF
echo 'entry v1'  > "$WORK/pages/index.txt"
echo 'people v1' > "$WORK/pages/people-screen.txt"
echo 'fax v1'    > "$WORK/pages/add-fax-line-dialog.txt"
echo 'https://api.example.invalid' > "$WORK/api-origin.txt"
mkdir -p "$WORK/scripts" && cp "$SCRIPT" "$WORK/scripts/deploy-release.sh"
git -C "$WORK" add -A && git -C "$WORK" commit --quiet -m 'v1'
git -C "$WORK" branch staging && git -C "$WORK" branch main
git -C "$WORK" push --quiet "$REMOTE" develop staging main

mkdir -p "$BOX/conf" "$BOX/env"
: > "$BOX/env/.env"
conf() { # name branch live soak approver frozen
  cat > "$BOX/conf/$1.conf" <<EOF
DEPLOY_FROZEN="$6"
DEPLOY_BRANCH=$2
REQUIRE_SOAK_ON=$4
LIVE_DIR=$3
SITE_URL=http://sandbox.invalid
ENV_DIR=$BOX/env
REQUIRED_ORIGINS="https://api.example.invalid"
REQUIRE_APPROVER=$5
REQUIRE_CI=0
GIT_REMOTE_URL=$REMOTE
GITHUB_REPO=
BUILD_CMD="bash build.sh"
EOF
}
conf staging staging "$STAGING_LIVE" "" 0 ""
conf production main "$PROD_LIVE" staging 1 ""

run() { bash "$SCRIPT" "$@"; }
entry() { grep -oE 'assets/index-[A-Za-z0-9_-]+\.js' "$1/index.html" 2>/dev/null | head -1; }
commit_on() { # branch message  -> commits whatever is staged in $WORK onto that branch and pushes
  git -C "$WORK" checkout --quiet "$1" && git -C "$WORK" add -A && git -C "$WORK" commit --quiet -m "$2" \
    && git -C "$WORK" push --quiet "$REMOTE" "$1"
}

# --- a plan changes nothing ---------------------------------------------------
expect 'plan reports and exits clean' 0 'Plan finished: nothing was built or changed' -- run staging
check 'plan published nothing' "$( [ -e "$STAGING_LIVE/index.html" ] && echo yes || echo no )" no

# --- --build verifies and still publishes nothing ------------------------------
expect '--build verifies' 0 'Built and verified. Nothing was published' -- run staging --build
check '--build published nothing' "$( [ -e "$STAGING_LIVE/index.html" ] && echo yes || echo no )" no

# --- first staging deploy ------------------------------------------------------
expect 'staging deploy publishes' 0 'DONE - staging is on' -- run staging --apply
V1_ENTRY=$(entry "$STAGING_LIVE")
V1_SHA=$(git -C "$WORK" rev-parse staging)
check 'the live site names the commit it was built from' "$(jq -r .commit "$STAGING_LIVE/version.json")" "$V1_SHA"
check 'the deploy is logged as ok' "$(grep -c ' env=staging action=deploy .* result=ok' "$MCM_DEPLOY_LOG")" 1
check 'a deploy tag reached the remote' "$(git --git-dir="$REMOTE" tag -l 'deploy/staging/*' | wc -l | tr -d ' ')" 1
expect 'deploying the same commit again is a no-op' 0 'already the live release' -- run staging --apply

# --- production: frozen --------------------------------------------------------
conf production main "$PROD_LIVE" staging 1 "owner has not lifted the freeze"
expect 'a frozen environment refuses --apply' 1 'is FROZEN' -- run production --apply --approved-by Owner
expect 'a frozen environment refuses even a plan' 1 'is FROZEN' -- run production
check 'frozen published nothing' "$( [ -e "$PROD_LIVE/index.html" ] && echo yes || echo no )" no
conf production main "$PROD_LIVE" staging 1 ""

# --- production: approval and soak ---------------------------------------------
expect 'production refuses without an approver' 1 'needs --approved-by' -- run production --apply
expect 'production takes a tree staging has run, with an approver' 0 'DONE - production is on' \
  -- run production --apply --approved-by 'Test Owner'
check 'the approver is in the log' "$(grep -c ' env=production .* approved_by=Test_Owner .* result=ok' "$MCM_DEPLOY_LOG")" 1

# A change that lands on main without ever running on staging.
echo 'entry hotfix' > "$WORK/pages/index.txt"
commit_on main 'straight to main'
expect 'production refuses a tree staging never ran' 1 'never been deployed successfully to staging' \
  -- run production --apply --approved-by 'Test Owner'
check 'the refused tree was not published' "$(entry "$PROD_LIVE")" "$V1_ENTRY"
expect '--skip-soak is the logged way through for a hotfix' 0 'DONE - production is on' \
  -- run production --apply --approved-by 'Test Owner' --skip-soak 'sev1 hotfix'
check 'the reason is in the log' "$(grep -c 'skip_soak="sev1 hotfix"' "$MCM_DEPLOY_LOG")" 1

# --- a commit from the wrong branch --------------------------------------------
DEV_ONLY=$(git -C "$WORK" checkout --quiet develop && echo 'dev only' > "$WORK/pages/index.txt" \
  && git -C "$WORK" add -A && git -C "$WORK" commit --quiet -m 'dev only' \
  && git -C "$WORK" push --quiet "$REMOTE" develop && git -C "$WORK" rev-parse HEAD)
expect 'staging refuses a commit that is only on develop' 1 "is not on 'staging'" -- run staging --apply --ref "$DEV_ONLY"

# --- a build that lost a page --------------------------------------------------
git -C "$WORK" checkout --quiet staging
git -C "$WORK" rm --quiet pages/add-fax-line-dialog.txt
echo 'entry v2' > "$WORK/pages/index.txt"
commit_on staging 'v2 drops the fax dialog'
expect 'a build missing a live chunk is refused' 1 'add-fax-line-dialog.js' -- run staging --apply
check 'the refused build was not published' "$(entry "$STAGING_LIVE")" "$V1_ENTRY"
expect 'it publishes once the removal is acknowledged' 0 'DONE - staging is on' \
  -- run staging --apply --allow-removed-chunks 'dialog retired on purpose'
V2_ENTRY=$(entry "$STAGING_LIVE")
check 'v2 is a different entry' "$( [ "$V2_ENTRY" != "$V1_ENTRY" ] && echo different || echo same )" different
check 'old assets are still there for open tabs' "$( [ -s "$STAGING_LIVE/$V1_ENTRY" ] && echo kept || echo gone )" kept

# --- rollback -------------------------------------------------------------------
expect 'rollback republishes the previous release' 0 'serves' -- run staging --rollback
check 'rollback restored the v1 entry' "$(entry "$STAGING_LIVE")" "$V1_ENTRY"
check 'rollback restored the v1 version.json' "$(jq -r .commit "$STAGING_LIVE/version.json")" "$V1_SHA"
check 'rollback is logged' "$(grep -c ' env=staging action=rollback .* result=ok' "$MCM_DEPLOY_LOG")" 1

# --- a build made without its env file -----------------------------------------
git -C "$WORK" checkout --quiet staging
git -C "$WORK" rm --quiet api-origin.txt
echo 'entry v3' > "$WORK/pages/index.txt"
commit_on staging 'v3 has no api origin'
expect 'a build that never mentions the API is refused' 1 'never mentions https://api.example.invalid' \
  -- run staging --apply --allow-removed-chunks 'x'
check 'and was not published' "$(entry "$STAGING_LIVE")" "$V1_ENTRY"

# --- a failed smoke check puts the old build back -------------------------------
echo 'https://api.example.invalid' > "$WORK/api-origin.txt"
echo 'entry v4' > "$WORK/pages/index.txt"
commit_on staging 'v4'
expect 'a failed smoke check restores the previous release' 1 'was restored' \
  -- env MCM_DEPLOY_TEST_FAIL_SMOKE=1 bash "$SCRIPT" staging --apply --allow-removed-chunks 'x'
check 'the site is back on v1' "$(entry "$STAGING_LIVE")" "$V1_ENTRY"
check 'it is logged as rolled back' "$(grep -c ' env=staging action=deploy .* result=ROLLED_BACK' "$MCM_DEPLOY_LOG")" 1

# --- somebody published another way --------------------------------------------
echo '<html><script src="/assets/index-HANDMADE.js"></script></html>' > "$STAGING_LIVE/index.html"
echo '// by hand' > "$STAGING_LIVE/assets/index-HANDMADE.js"
expect 'a hand-made publish is noticed and recorded before deploying over it' 0 'somebody deployed another way' \
  -- run staging --apply --allow-removed-chunks 'x'
expect 'and rollback returns to the hand-made build, not an older one' 0 'serves' -- run staging --rollback
check 'the hand-made entry is back' "$(entry "$STAGING_LIVE")" 'assets/index-HANDMADE.js'

# --- one deploy at a time -------------------------------------------------------
echo 'entry v5' > "$WORK/pages/index.txt"
commit_on staging 'v5'
( exec 9>>"$MCM_DEPLOY_LOCK"; flock 9; sleep 4 ) &
HOLDER=$!
sleep 1
expect 'a second deploy is refused while one holds the lock' 1 'another deploy is running' \
  -- run staging --apply --allow-removed-chunks 'x'
wait "$HOLDER"

# --- a broken build publishes nothing -------------------------------------------
BEFORE=$(entry "$STAGING_LIVE")
echo 'exit 7' > "$WORK/build.sh"
echo 'entry v6' > "$WORK/pages/index.txt"
commit_on staging 'v6 does not build'
expect 'a failed build is refused' 1 'the build failed. Nothing was published' -- run staging --apply
check 'and the site is untouched' "$(entry "$STAGING_LIVE")" "$BEFORE"

echo "$passed passed, $failed failed"
[ "$failed" = 0 ]
