#!/usr/bin/env bash
#
# Builds one exact commit from GitHub and publishes it to one environment.
#
#   sudo bash scripts/deploy-release.sh staging                 # plan: checks only, changes nothing
#   sudo bash scripts/deploy-release.sh staging --build         # build + verify, publishes nothing
#   sudo bash scripts/deploy-release.sh staging --apply
#   sudo bash scripts/deploy-release.sh staging --rollback      # back to the previous release
#        bash scripts/deploy-release.sh staging --status
#
# `staging` is https://695.mycountrymobile.com, built from the `staging` branch.
# `production` (the `main` branch) is frozen in ops/deploy/production.conf and
# this script refuses it until that freeze is lifted.
#
# WHY IT WORKS THIS WAY
#
# It never builds from a working checkout. It fetches GitHub into its own bare
# repository, takes the tip of the environment's branch, exports that commit
# into an empty directory and builds
# there. So a dirty tree, a stale checkout or a half-finished edit cannot reach
# customers, and every published build names the commit it came from
# (/version.json on the site, and a `deploy/<env>/<time>` tag on GitHub).
#
# That matters here in particular: nginx serves /home/695-web/dist, which is the
# build directory INSIDE the checkout. `npm run build` there empties the live
# site for the length of the build and leaves whatever the tree happened to
# hold. Do not do that. This script is the only supported way to publish.
#
# WHAT IT REFUSES
#
#   - a commit that is not on the environment's branch
#   - production: a source tree that has not been deployed successfully to
#     staging first (compared by git tree hash)
#   - production: --apply without --approved-by
#   - a commit GitHub reports as failing CI (when a token is configured)
#   - a build that does not mention the API origin (built without the env file)
#   - a build that has LOST page chunks the live site has (a page silently
#     removed, or a build from the wrong lineage)
#   - a second deploy while one is running (flock)
#   - publishing over a live site that changed since the checks ran
#
# HOW IT PUBLISHES
#
# New hashed assets are copied in beside the old ones, then index.html is
# replaced by an atomic rename. Open tabs keep finding the chunks their old
# index.html named. Afterwards it asks the public site what it serves; if that
# is not the new build it puts the previous index.html back by itself and exits
# non-zero.
#
# Every outcome is appended to /var/log/695-web-deploys.log.

set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
STATE_DIR="${MCM_DEPLOY_STATE:-/var/lib/695-web-deploy}"
LOG="${MCM_DEPLOY_LOG:-/var/log/695-web-deploys.log}"
LOCK="${MCM_DEPLOY_LOCK:-/var/lock/695-web-deploy.lock}"
CONF_DIR="${MCM_DEPLOY_CONF_DIR:-$HERE/ops/deploy}"
TOKEN_FILE="${MCM_GITHUB_TOKEN_FILE:-/etc/695-web-deploy/github-token}"
# Tests only: read "what is served" from the live directory instead of the network.
SMOKE_LOCAL="${MCM_SMOKE_LOCAL:-0}"
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36'
STAMP="$(date -u +%Y%m%dT%H%M%SZ)"

say()  { echo; echo "== $* =="; }
warn() { echo "   WARNING: $*"; }
die()  { echo; echo "STOPPING: $*" >&2; exit 1; }

usage() {
  cat <<'EOF'
usage:
  deploy-release.sh <staging|production>                       plan: checks only
  deploy-release.sh <env> --build                              build and verify, publish nothing
  deploy-release.sh <env> --apply [--approved-by NAME]         build (or reuse) and publish
  deploy-release.sh <env> --rollback [RELEASE_ID]              republish an earlier release
  deploy-release.sh <env> --status                             what is live, recent history

options:
  --ref SHA                       deploy this commit instead of the branch tip
                                  (it must be on the environment's branch)
  --approved-by NAME              who approved this production deploy (logged)
  --skip-soak "REASON"            production only: deploy a tree staging never ran.
                                  For a hotfix. The reason is logged.
  --allow-removed-chunks "REASON" publish even though page chunks disappeared
  --no-tag                        do not push a deploy/<env>/<time> tag to GitHub
EOF
}

ENV_NAME="${1:-}"
case "$ENV_NAME" in ''|-h|--help) usage; exit 0 ;; esac
shift

MODE=plan
REF=""
APPROVED_BY=""
SKIP_SOAK_REASON=""
ALLOW_REMOVED_REASON=""
ROLLBACK_TO=""
NO_TAG=0

need_value() { [ $# -ge 2 ] && [ -n "$2" ] || die "$1 needs a value"; }
while [ $# -gt 0 ]; do
  case "$1" in
    --build)    MODE=build; shift ;;
    --apply)    MODE=apply; shift ;;
    --status)   MODE=status; shift ;;
    --rollback) MODE=rollback
                if [ $# -ge 2 ] && [ "${2#--}" = "$2" ]; then ROLLBACK_TO="$2"; shift; fi
                shift ;;
    --ref)                  need_value "$@"; REF="$2"; shift 2 ;;
    --approved-by)          need_value "$@"; APPROVED_BY="$2"; shift 2 ;;
    --skip-soak)            need_value "$@"; SKIP_SOAK_REASON="$2"; shift 2 ;;
    --allow-removed-chunks) need_value "$@"; ALLOW_REMOVED_REASON="$2"; shift 2 ;;
    --no-tag)   NO_TAG=1; shift ;;
    -h|--help)  usage; exit 0 ;;
    *)          usage >&2; die "unknown option: $1" ;;
  esac
done

CONF="$CONF_DIR/$ENV_NAME.conf"
[ -f "$CONF" ] || die "no such environment: $ENV_NAME (looked for $CONF)"

DEPLOY_FROZEN=""
DEPLOY_BRANCH=""; REQUIRE_SOAK_ON=""; LIVE_DIR=""; SITE_URL=""; ENV_DIR=""
REQUIRED_ORIGINS=""; REQUIRE_APPROVER=0; REQUIRE_CI=0; GIT_REMOTE_URL=""; GITHUB_REPO=""
BUILD_CMD="npm ci --no-audit --no-fund && npm run build"
# shellcheck source=/dev/null
. "$CONF"
if [ -n "$DEPLOY_FROZEN" ]; then
  echo "$ENV_NAME is FROZEN: $DEPLOY_FROZEN"
  echo "Nothing can be built for or published to it until DEPLOY_FROZEN is cleared in"
  echo "$CONF - and that change goes through a pull request like any other."
  exit 1
fi
for v in DEPLOY_BRANCH LIVE_DIR SITE_URL GIT_REMOTE_URL; do
  [ -n "${!v}" ] || die "$CONF does not set $v"
done

ENV_STATE="$STATE_DIR/$ENV_NAME"
RELEASES="$ENV_STATE/releases"
MIRROR="$STATE_DIR/repo.git"

g() { git --git-dir="$MIRROR" "$@"; }
pointer() { cat "$ENV_STATE/$1" 2>/dev/null || true; }
entry_of() { grep -oE 'assets/index-[A-Za-z0-9_-]+\.js' "$1" 2>/dev/null | head -1; }
# `people-screen-a1B2c3D4.js` -> `people-screen.js`. Vite's content hash is the
# last eight characters before the extension; the rest is the source file's name.
chunk_names() { sed -E 's/-[A-Za-z0-9_-]{8}(\.[A-Za-z0-9]+)$/\1/' | sort -u; }

served_entry() {
  if [ "$SMOKE_LOCAL" = 1 ]; then entry_of "$LIVE_DIR/index.html"; return; fi
  curl -s --max-time 20 -H "User-Agent: $UA" -H 'Cache-Control: no-cache' "$SITE_URL/?_=$STAMP$RANDOM" 2>/dev/null \
    | grep -oE 'assets/index-[A-Za-z0-9_-]+\.js' | head -1
}
served_commit() {
  if [ "$SMOKE_LOCAL" = 1 ]; then jq -r '.commit // empty' "$LIVE_DIR/version.json" 2>/dev/null; return; fi
  curl -s --max-time 20 -H "User-Agent: $UA" "$SITE_URL/version.json?_=$STAMP$RANDOM" 2>/dev/null \
    | jq -r '.commit // empty' 2>/dev/null
}
entry_is_served() {
  if [ "$SMOKE_LOCAL" = 1 ]; then [ -s "$LIVE_DIR/$1" ]; return; fi
  local got
  got=$(curl -s -o /dev/null --max-time 30 -H "User-Agent: $UA" -w '%{http_code} %{content_type}' "$SITE_URL/$1" 2>/dev/null)
  case "$got" in "200 "*javascript*) return 0 ;; *) return 1 ;; esac
}

log_line() {
  # One line per outcome. Fields are space separated key=value; free text last.
  printf '%s env=%s action=%s commit=%s tree=%s release=%s entry=%s by=%s approved_by=%s ci=%s result=%s note=%s\n' \
    "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$ENV_NAME" "$1" "${SHA:-none}" "${TREE:-none}" "$2" "$3" \
    "$(id -un)" "${APPROVED_BY// /_}" "${CI_STATE:-unverified}" "$4" "${5:-}" >> "$LOG" 2>/dev/null \
    || warn "could not write $LOG - record this by hand: $1 $2 $4"
}

# --------------------------------------------------------------------- status
if [ "$MODE" = status ]; then
  CUR=$(pointer current); PREV=$(pointer previous)
  echo "environment: $ENV_NAME  ($SITE_URL, branch $DEPLOY_BRANCH)"
  echo "current release:  ${CUR:-<none recorded>}"
  [ -n "$CUR" ] && [ -f "$RELEASES/$CUR/release.json" ] && sed 's/^/    /' "$RELEASES/$CUR/release.json"
  echo "previous release: ${PREV:-<none recorded>}"
  echo "site serves:      $(served_entry || true)  commit $(served_commit || true)"
  if exec 9>>"$LOCK" 2>/dev/null && flock -n 9; then echo "lock:             free"; else echo "lock:             HELD - a deploy is running"; fi
  echo "last entries in $LOG:"
  grep " env=$ENV_NAME " "$LOG" 2>/dev/null | tail -5 | sed 's/^/    /' || true
  exit 0
fi

# Everything below writes state.
mkdir -p "$RELEASES" 2>/dev/null
[ -w "$RELEASES" ] || die "cannot write $STATE_DIR - run this as root (sudo)."
touch "$LOG" 2>/dev/null || warn "cannot write $LOG"

publish_dist() {
  # $1 = a release's dist directory. Assets first, index.html last and atomically.
  local dist="$1" tmp="$LIVE_DIR/.index.html.new-$STAMP-$$"
  mkdir -p "$LIVE_DIR" || return 1
  if [ -d "$dist/assets" ] || [ "$(find "$dist" -mindepth 1 -maxdepth 1 ! -name index.html ! -name version.json | head -1)" ]; then
    rsync -a --exclude=index.html --exclude=version.json "$dist"/ "$LIVE_DIR"/ || return 1
  fi
  chmod -R a+rX "$LIVE_DIR" 2>/dev/null || true
  cp "$dist/index.html" "$tmp" && chmod a+r "$tmp" && mv "$tmp" "$LIVE_DIR/index.html" || { rm -f "$tmp"; return 1; }
  if [ -f "$dist/version.json" ]; then
    cp "$dist/version.json" "$LIVE_DIR/.version.json.new-$$" && chmod a+r "$LIVE_DIR/.version.json.new-$$" \
      && mv "$LIVE_DIR/.version.json.new-$$" "$LIVE_DIR/version.json"
  else
    # A release from before this tool has no version.json; leaving the newer
    # one in place would name the wrong commit.
    rm -f "$LIVE_DIR/version.json"
  fi
}

smoke() {
  # $1 = entry the site must serve, $2 = commit version.json must name ('' = skip)
  local i got_entry got_commit
  [ "${MCM_DEPLOY_TEST_FAIL_SMOKE:-0}" = 1 ] && return 1
  for i in 1 2 3 4 5; do
    got_entry=$(served_entry); got_commit=""
    [ -n "$2" ] && got_commit=$(served_commit)
    if [ "$got_entry" = "$1" ] && [ "$got_commit" = "$2" ] && entry_is_served "$1"; then return 0; fi
    sleep "${MCM_SMOKE_SLEEP:-2}"
  done
  echo "   site serves entry '${got_entry:-<none>}' commit '${got_commit:-<none>}'"
  echo "   wanted        entry '$1' commit '${2:-<any>}'"
  return 1
}

take_lock() {
  exec 9>>"$LOCK" || die "cannot open $LOCK"
  flock -n 9 || die "another deploy is running on this host (lock $LOCK). Nothing was touched."
}

snapshot_baseline() {
  # Record what is live right now as a release, so there is always something to
  # roll back to - including the very first time this tool runs, and after
  # anybody publishes by another route.
  local id="baseline-$STAMP" dir
  dir="$RELEASES/$id"
  [ -f "$LIVE_DIR/index.html" ] || return 1
  mkdir -p "$dir/dist" && cp -a "$LIVE_DIR/index.html" "$dir/dist/index.html" || return 1
  [ -f "$LIVE_DIR/version.json" ] && cp -a "$LIVE_DIR/version.json" "$dir/dist/version.json"
  ls -1 "$LIVE_DIR/assets" 2>/dev/null > "$dir/manifest.txt"
  jq -n --arg id "$id" --arg at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --arg why "$1" \
    '{release:$id, commit:null, kind:"baseline", recorded_at:$at, reason:$why}' > "$dir/release.json"
  touch "$dir/.complete"
  echo "$id"
}

# ------------------------------------------------------------------- rollback
if [ "$MODE" = rollback ]; then
  take_lock
  CUR=$(pointer current)
  TARGET="${ROLLBACK_TO:-$(pointer previous)}"
  [ -n "$TARGET" ] || die "no previous release is recorded for $ENV_NAME. Name one: ls $RELEASES"
  TDIST="$RELEASES/$TARGET/dist"
  [ -f "$TDIST/index.html" ] || die "release $TARGET has no index.html under $RELEASES"
  T_ENTRY=$(entry_of "$TDIST/index.html")
  T_COMMIT=$(jq -r '.commit // empty' "$TDIST/version.json" 2>/dev/null)
  SHA="${T_COMMIT:-none}"; TREE=none
  say "rolling $ENV_NAME back to $TARGET (entry $T_ENTRY)"
  publish_dist "$TDIST" || { log_line rollback "$TARGET" "$T_ENTRY" FAILED "publish failed"; die "could not publish $TARGET"; }
  if smoke "$T_ENTRY" "$T_COMMIT"; then
    [ -n "$CUR" ] && echo "$CUR" > "$ENV_STATE/previous"
    echo "$TARGET" > "$ENV_STATE/current"
    log_line rollback "$TARGET" "$T_ENTRY" ok "from=${CUR:-unknown}"
    echo "   DONE: $SITE_URL serves $T_ENTRY again."
    exit 0
  fi
  log_line rollback "$TARGET" "$T_ENTRY" FAILED "site does not serve the rolled-back build"
  die "published $TARGET but the site is not serving it. Check nginx and any CDN cache."
fi

# ------------------------------------------------------- 1. which commit
say "1. which commit"
if [ ! -d "$MIRROR" ]; then
  git init --quiet --bare "$MIRROR" || die "could not create $MIRROR"
fi
timeout 180 git --git-dir="$MIRROR" fetch --quiet --prune "$GIT_REMOTE_URL" '+refs/heads/*:refs/heads/*' \
  || die "could not fetch $GIT_REMOTE_URL. Not deploying from a stale copy."
TIP=$(g rev-parse --verify -q "refs/heads/$DEPLOY_BRANCH^{commit}") \
  || die "GitHub has no branch called '$DEPLOY_BRANCH'."
if [ -n "$REF" ]; then
  SHA=$(g rev-parse --verify -q "$REF^{commit}") || die "'$REF' is not a commit GitHub has."
  g merge-base --is-ancestor "$SHA" "$TIP" \
    || die "$REF is not on '$DEPLOY_BRANCH'. $ENV_NAME only takes commits from that branch."
else
  SHA="$TIP"
fi
TREE=$(g rev-parse "$SHA^{tree}")
REL_ID="${SHA:0:12}"
REL="$RELEASES/$REL_ID"
echo "   branch:  $DEPLOY_BRANCH"
echo "   commit:  $SHA"
g log -1 --format='   subject: %s%n   author:  %an, %ad' --date=iso-strict "$SHA"
[ "$SHA" = "$TIP" ] || echo "   note:    not the branch tip ($(g rev-list --count "$SHA..$TIP") commits behind it)"

# The checks below are only as good as the script running them.
THEIRS=$(g show "$SHA:scripts/deploy-release.sh" 2>/dev/null | sha256sum | cut -d' ' -f1)
MINE=$(sha256sum "${BASH_SOURCE[0]}" | cut -d' ' -f1)
if [ "$THEIRS" != "$MINE" ] && g cat-file -e "$SHA:scripts/deploy-release.sh" 2>/dev/null; then
  warn "this copy of deploy-release.sh differs from the one in the commit being deployed."
  echo "            Update the checkout you are running it from (git pull) if that is not deliberate."
fi

# ------------------------------------------------------- 2. promotion rules
say "2. promotion rules"
PROBLEMS=0
if [ -n "$REQUIRE_SOAK_ON" ]; then
  if grep -qE " env=$REQUIRE_SOAK_ON action=deploy .* tree=$TREE .* result=ok" "$LOG" 2>/dev/null; then
    echo "   this exact source tree was deployed to $REQUIRE_SOAK_ON:"
    grep -E " env=$REQUIRE_SOAK_ON action=deploy .* tree=$TREE .* result=ok" "$LOG" | tail -1 | cut -c1-60 | sed 's/^/     /'
  elif [ -n "$SKIP_SOAK_REASON" ]; then
    warn "this tree has NOT been deployed to $REQUIRE_SOAK_ON. Continuing because --skip-soak was given:"
    echo "            \"$SKIP_SOAK_REASON\""
  else
    echo "   REFUSED: this source tree has never been deployed successfully to $REQUIRE_SOAK_ON."
    echo "            Deploy the $REQUIRE_SOAK_ON branch first, check it, then promote by pull request."
    echo "            (A hotfix that cannot wait: --skip-soak \"why\", and it is logged.)"
    PROBLEMS=1
  fi
else
  echo "   none for $ENV_NAME beyond the branch"
fi
if [ "$REQUIRE_APPROVER" = 1 ]; then
  if [ -n "$APPROVED_BY" ]; then echo "   approved by: $APPROVED_BY"
  elif [ "$MODE" = apply ]; then echo "   REFUSED: $ENV_NAME needs --approved-by \"<name>\"."; PROBLEMS=1
  else echo "   note: --apply will need --approved-by \"<name>\""
  fi
fi

# ------------------------------------------------------- 3. CI
say "3. did CI pass on this commit"
CI_STATE=unverified
if [ -r "$TOKEN_FILE" ] && [ -n "$GITHUB_REPO" ]; then
  CI_STATE=$(curl -s --max-time 20 -H "Authorization: Bearer $(cat "$TOKEN_FILE")" \
      -H 'Accept: application/vnd.github+json' \
      "https://api.github.com/repos/$GITHUB_REPO/commits/$SHA/check-runs?per_page=100" 2>/dev/null \
    | jq -r 'if (.check_runs|type) != "array" then "unverified"
             elif (.check_runs|length) == 0 then "none"
             elif any(.check_runs[]; .status != "completed") then "pending"
             elif all(.check_runs[]; .conclusion == "success" or .conclusion == "skipped" or .conclusion == "neutral") then "green"
             else "red" end' 2>/dev/null)
  [ -n "$CI_STATE" ] || CI_STATE=unverified
fi
case "$CI_STATE" in
  green)   echo "   every check on this commit passed" ;;
  red)     echo "   REFUSED: GitHub reports a failed check on this commit."; PROBLEMS=1 ;;
  pending) echo "   REFUSED: checks are still running on this commit. Wait for them."; PROBLEMS=1 ;;
  *)       if [ "$REQUIRE_CI" = 1 ]; then
             echo "   REFUSED: CI could not be verified ($CI_STATE) and $ENV_NAME requires it."
             echo "            Put a read-only token in $TOKEN_FILE."
             PROBLEMS=1
           else
             warn "CI was NOT verified ($CI_STATE). Check the commit on GitHub yourself:"
             echo "            https://github.com/${GITHUB_REPO:-<repo>}/commit/$SHA"
           fi ;;
esac

# ------------------------------------------------------- 4. what is live
say "4. what is live now"
CUR=$(pointer current)
LIVE_ENTRY=$(entry_of "$LIVE_DIR/index.html")
LIVE_SHA_BEFORE=$(sha256sum "$LIVE_DIR/index.html" 2>/dev/null | cut -d' ' -f1)
echo "   recorded release: ${CUR:-<none - this tool has not deployed here yet>}"
echo "   live index.html:  ${LIVE_ENTRY:-<none>}"
echo "   site serves:      $(served_entry || true)"
DRIFT=0
if [ -n "$CUR" ] && [ -n "$LIVE_ENTRY" ] && [ "$(entry_of "$RELEASES/$CUR/dist/index.html")" != "$LIVE_ENTRY" ]; then
  warn "live is NOT what this tool last published - somebody deployed another way."
  DRIFT=1
fi
if [ -n "$CUR" ] && [ "$CUR" = "$REL_ID" ] && [ "$DRIFT" = 0 ]; then
  echo "   this commit is already the live release"
  [ "$MODE" = apply ] && exit 0
fi

if [ "$PROBLEMS" != 0 ]; then
  [ "$MODE" = plan ] && { echo; echo "Plan finished: this commit would be REFUSED. Nothing was changed."; exit 1; }
  die "see REFUSED above. Nothing was built and nothing was changed."
fi
if [ "$MODE" = plan ]; then
  echo
  echo "Plan finished: nothing was built or changed. Next: --build to build and verify, or --apply."
  exit 0
fi

take_lock

# ------------------------------------------------------- 5. build
say "5. build"
if [ -f "$REL/.complete" ]; then
  echo "   reusing the build of this commit made $(jq -r '.built_at' "$REL/release.json" 2>/dev/null)"
else
  # Checked here so a missing env file is a clear refusal now. vite.config.ts
  # has its own guard as well: with MCM_BUILD_ENV_STRICT it stops the build if
  # the API origin or any of the other origins the app talks to is missing.
  [ -z "$ENV_DIR" ] || [ -r "$ENV_DIR/.env" ] || die "cannot read $ENV_DIR/.env. The build needs it; run as root."
  TMP="$RELEASES/.build-$REL_ID-$$"
  trap 'rm -rf "$TMP"' EXIT
  rm -rf "$TMP"; mkdir -p "$TMP/src" || die "cannot create $TMP"
  g archive "$SHA" | tar -x -C "$TMP/src" || die "could not export $SHA"
  echo "   exported $SHA into an empty directory; building (log: $ENV_STATE/last-build.log)"
  if ! ( cd "$TMP/src" && HUSKY=0 MCM_ENV_DIR="$ENV_DIR" MCM_BUILD_ENV_STRICT=1 nice -n 10 bash -c "$BUILD_CMD" ) > "$ENV_STATE/last-build.log" 2>&1; then
    tail -30 "$ENV_STATE/last-build.log" | sed 's/^/     /'
    log_line build "$REL_ID" none FAILED "build failed"
    die "the build failed. Nothing was published. Full log: $ENV_STATE/last-build.log"
  fi
  [ -f "$TMP/src/dist/index.html" ] || die "the build produced no dist/index.html"
  jq -n --arg c "$SHA" --arg t "$TREE" --arg b "$DEPLOY_BRANCH" --arg e "$ENV_NAME" \
        --arg at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" \
    '{commit:$c, tree:$t, branch:$b, environment:$e, built_at:$at}' > "$TMP/src/dist/version.json"
  rm -rf "$REL"; mkdir -p "$REL" && mv "$TMP/src/dist" "$REL/dist" || die "could not store the build in $REL"
  cp "$ENV_STATE/last-build.log" "$REL/build.log" 2>/dev/null
  ls -1 "$REL/dist/assets" 2>/dev/null > "$REL/manifest.txt"
  jq -n --arg id "$REL_ID" --arg c "$SHA" --arg t "$TREE" --arg b "$DEPLOY_BRANCH" \
        --arg at "$(date -u +%Y-%m-%dT%H:%M:%SZ)" --arg by "$(id -un)" \
    '{release:$id, commit:$c, tree:$t, branch:$b, kind:"build", built_at:$at, built_by:$by}' > "$REL/release.json"
  touch "$REL/.complete"
  rm -rf "$TMP"; trap - EXIT
  echo "   built: $REL"
fi
NEW_ENTRY=$(entry_of "$REL/dist/index.html")

# ------------------------------------------------------- 6. is the build sound
say "6. is the build sound"
[ -n "$NEW_ENTRY" ] || die "no entry bundle is named in the built index.html"
[ -s "$REL/dist/$NEW_ENTRY" ] || die "index.html names $NEW_ENTRY but the build does not contain it"
echo "   entry: $NEW_ENTRY"
for origin in $REQUIRED_ORIGINS; do
  if grep -rqF "$origin" "$REL/dist/assets" 2>/dev/null; then
    echo "   mentions $origin"
  else
    die "the build never mentions $origin.
  It was almost certainly built without the env file in ${ENV_DIR:-<ENV_DIR not set>}: Vite
  finds no VITE_API_BASE_URL, says nothing, and every API call goes to the page's
  own origin. Fix the env file, delete $REL and run again."
  fi
done
# Compare with what is live. The recorded release if there is one and live still
# matches it; otherwise the live directory itself.
if [ -n "$CUR" ] && [ "$DRIFT" = 0 ] && [ -s "$RELEASES/$CUR/manifest.txt" ]; then
  LIVE_MANIFEST="$RELEASES/$CUR/manifest.txt"
else
  LIVE_MANIFEST="$ENV_STATE/.live-manifest-$$"
  ls -1 "$LIVE_DIR/assets" 2>/dev/null > "$LIVE_MANIFEST"
fi
REMOVED=$(comm -23 <(grep -E '\.js$' "$LIVE_MANIFEST" | chunk_names) <(grep -E '\.js$' "$REL/manifest.txt" | chunk_names))
rm -f "$ENV_STATE/.live-manifest-$$"
REMOVED_COUNT=$(printf '%s' "$REMOVED" | grep -c . || true)
if [ "$REMOVED_COUNT" -gt 0 ]; then
  echo "   $REMOVED_COUNT script chunk(s) the live site has are NOT in this build:"
  printf '%s\n' "$REMOVED" | head -15 | sed 's/^/     /'
  [ "$REMOVED_COUNT" -gt 15 ] && echo "     ... and $((REMOVED_COUNT - 15)) more"
  if [ -n "$ALLOW_REMOVED_REASON" ]; then
    warn "continuing because --allow-removed-chunks was given: \"$ALLOW_REMOVED_REASON\""
  else
    log_line build "$REL_ID" "$NEW_ENTRY" REFUSED "removed_chunks=$REMOVED_COUNT"
    die "publishing this would take those pages or features off the site.
  Either the commit really removes them, or it was built from a line of history
  that never had them. If it is deliberate: --allow-removed-chunks \"why\"."
  fi
else
  echo "   no script chunk the live site has is missing from this build"
fi

if [ "$MODE" = build ]; then
  log_line build "$REL_ID" "$NEW_ENTRY" ok "verified, not published"
  echo
  echo "Built and verified. Nothing was published. Publish this same build with --apply."
  exit 0
fi

# ------------------------------------------------------- 7. publish
say "7. publish"
if [ -z "$CUR" ] || [ "$DRIFT" = 1 ]; then
  if BASE=$(snapshot_baseline "$([ "$DRIFT" = 1 ] && echo 'live changed outside this tool' || echo 'first deploy with this tool')"); then
    echo "$BASE" > "$ENV_STATE/current"; CUR="$BASE"
    echo "   recorded what is live now as $BASE, so it can be rolled back to"
  else
    echo "   nothing is live at $LIVE_DIR yet - there will be nothing to roll back to"
  fi
fi
LIVE_SHA_NOW=$(sha256sum "$LIVE_DIR/index.html" 2>/dev/null | cut -d' ' -f1)
[ "$LIVE_SHA_NOW" = "$LIVE_SHA_BEFORE" ] \
  || die "live index.html changed while this was running. Somebody else published. Nothing was touched; run again."
if ! publish_dist "$REL/dist"; then
  log_line deploy "$REL_ID" "$NEW_ENTRY" FAILED "publish failed"
  die "could not publish. If index.html was not replaced the site still serves the old build."
fi
echo "   published $REL_ID"

# ------------------------------------------------------- 8. prove it
say "8. is the site serving it"
if smoke "$NEW_ENTRY" "$SHA"; then
  echo "   $SITE_URL serves $NEW_ENTRY, and /version.json names $SHA"
else
  echo "   NOT serving the new build - putting the previous one back"
  if [ -n "$CUR" ] && [ -f "$RELEASES/$CUR/dist/index.html" ] && publish_dist "$RELEASES/$CUR/dist"; then
    log_line deploy "$REL_ID" "$NEW_ENTRY" ROLLED_BACK "smoke check failed; restored $CUR"
    die "the smoke check failed and the previous release ($CUR) was restored.
  Look at nginx and any CDN cache before trying again."
  fi
  log_line deploy "$REL_ID" "$NEW_ENTRY" FAILED "smoke check failed; could not restore"
  die "the smoke check failed AND the previous release could not be restored. The site needs attention now."
fi

# ------------------------------------------------------- 9. record
say "9. record"
[ -n "$CUR" ] && [ "$CUR" != "$REL_ID" ] && echo "$CUR" > "$ENV_STATE/previous"
echo "$REL_ID" > "$ENV_STATE/current"
NOTE="${SKIP_SOAK_REASON:+skip_soak=\"$SKIP_SOAK_REASON\" }${ALLOW_REMOVED_REASON:+allow_removed=\"$ALLOW_REMOVED_REASON\" }$([ "$DRIFT" = 1 ] && echo drift=1)"
log_line deploy "$REL_ID" "$NEW_ENTRY" ok "$NOTE"
echo "   $LOG:"
tail -1 "$LOG" 2>/dev/null | cut -c1-150 | sed 's/^/     /'
if [ "$NO_TAG" = 0 ]; then
  TAG="deploy/$ENV_NAME/$STAMP"
  # The bare repository has no identity of its own, and an annotated tag needs one.
  if g -c user.name="695 deploy" -c user.email="deploy@$(hostname -f 2>/dev/null || hostname)" \
       tag -a "$TAG" "$SHA" -m "Deployed to $ENV_NAME by $(id -un)${APPROVED_BY:+, approved by $APPROVED_BY}" 2>/dev/null \
     && timeout 60 git --git-dir="$MIRROR" push --quiet "$GIT_REMOTE_URL" "refs/tags/$TAG" 2>/dev/null; then
    echo "   tagged on GitHub: $TAG"
  else
    warn "could not push the tag $TAG. The deploy itself is done and logged."
  fi
fi

say "DONE - $ENV_NAME is on $REL_ID"
echo
echo "Roll back:  sudo bash scripts/deploy-release.sh $ENV_NAME --rollback"
exit 0
