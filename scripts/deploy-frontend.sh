#!/usr/bin/env bash
#
# Deploys the built SPA to the live nginx root, and refuses to do it at the
# wrong moment.
#
#   bash scripts/deploy-frontend.sh            # report only, changes nothing
#   bash scripts/with-deploy-lock.sh -- sudo bash scripts/deploy-frontend.sh --apply
#
# --apply now goes through scripts/with-deploy-lock.sh and nowhere else. The
# wrapper exports MCM_DEPLOY_LOCK_HELD; step 0 below refuses without it, refuses
# a dirty working tree, and refuses a HEAD that is not origin/main. The live site
# matched no commit six times in one day on 18-19 Sep, and every one of those
# deploys was a hand-run of this script from a branch. --allow-branch is the
# deliberate way past the last two, and it has to be typed.
#
# The interlock in step 2 is the reason this script exists. /get-started has been
# the default sign-up funnel since 11 Sep (SIGNUP_V2_DEFAULT = true), and the
# email-first pop-up's very first call is an email-only POST to
# /api/validator/account. Until patch_default_api_signup_lead_gate.py is live on
# the API, that call answers 403 and every sign-up dies at the first box. So this
# asks production what it actually answers, and stops if the answer is wrong.
#
# How it publishes: the new hashed assets go in ALONGSIDE the old ones, then
# index.html is flipped by an atomic rename in the same directory. Open tabs keep
# resolving the chunks their old index.html named, instead of breaking the moment
# a whole-directory swap lands. Nothing locks this directory and several deploy
# paths coexist here, so it also records live index.html's sha at preflight and
# refuses to publish if it moved underneath - a failed precondition beats
# silently overwriting someone else's deploy.
#
# Roll back: the previous dist is copied aside before anything moves; the last
# line prints the exact command. Because the old assets are never deleted,
# restoring index.html alone is enough.

set -uo pipefail

LIVE=/home/mycountrymobile-web/dist
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# The build to deploy. Defaults to the dist beside this script, which is right
# when it is run from the checkout - but the script is also meant to be installed
# to a root-owned path (so root is not executing a file a lesser user can edit),
# and from /usr/local/sbin that default resolves to /usr/local/dist. So: second
# argument wins, then $MCM_BUILD, then the sibling dist.
APPLY=0
ALLOW_BRANCH=0
BUILD_ARG=""
for arg in "$@"; do
  case "$arg" in
    --apply)        APPLY=1 ;;
    --allow-branch) ALLOW_BRANCH=1 ;;
    *)              [ -n "$BUILD_ARG" ] || BUILD_ARG="$arg" ;;
  esac
done
BUILD="${BUILD_ARG:-${MCM_BUILD:-$HERE/dist}}"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="${LIVE%/dist}/dist.bak-deploy-$STAMP"

SITE="${MCM_SITE:-https://unified.mycountrymobile.com}"
API="${MCM_API:-https://api2.mycountrymobile.com}"
ORG="${MCM_ORG_ID:-a894b6f1-9b23-48e7-b3be-36297753d991}"
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36'

# The convention here is observable but was never written down: back the live
# tree up as a dated directory, then record the served entry bundle hash
# somewhere durable. This writes that record itself rather than trusting whoever
# runs it to remember.
WORKLOG="${MCM_WORKLOG:-/var/log/mcm-web-deploys.log}"
COMMIT=$(git -C "$HERE" rev-parse --short HEAD 2>/dev/null || echo unknown)
BRANCH=$(git -C "$HERE" rev-parse --abbrev-ref HEAD 2>/dev/null || echo unknown)

say() { echo; echo "== $* =="; }
die() { echo; echo "STOPPING: $*"; exit 1; }

echo "build:  $BUILD"
echo "commit: $COMMIT ($BRANCH)"
echo "live:   $LIVE"
echo "mode:   $([ $APPLY = 1 ] && echo 'APPLY - will back up and replace the live site' || echo 'report only')"

say "0. is this allowed to publish at all?"
# S0-8. Three refusals, and they come before anything is read or fetched, so a
# run that is not allowed to publish costs nothing and says why in one line.
if [ $APPLY = 0 ]; then
  echo "   report only - these three refusals apply to --apply"
else
  LOCK_FILE="${MCM_DEPLOY_LOCK_FILE:-${MCM_DEPLOY_LOCK:-/var/lock/mcm-deploy.lock}}"
  if [ -z "${MCM_DEPLOY_LOCK_HELD:-}" ]; then
    die "--apply must go through the deploy lock. Run:
      bash scripts/with-deploy-lock.sh -- sudo bash $0 --apply
  If you did and still see this, sudo stripped the marker: the wrapper passes
  --preserve-env=MCM_DEPLOY_LOCK_HELD,MCM_DEPLOY_LOCK_FILE for exactly that, and
  a sudoers rule without SETENV will drop it anyway."
  fi
  if [ ! -f "$LOCK_FILE.inprogress" ]; then
    die "MCM_DEPLOY_LOCK_HELD is set to $MCM_DEPLOY_LOCK_HELD but $LOCK_FILE.inprogress
  is not there, so no wrapper is holding this lock. An exported marker from an
  earlier shell is not a lock. Start again through scripts/with-deploy-lock.sh."
  fi
  echo "   lock held by pid $MCM_DEPLOY_LOCK_HELD ($LOCK_FILE)"

  DIRTY="$(git -C "$HERE" status --porcelain --untracked-files=no 2>/dev/null)"
  HEAD_SHA="$(git -C "$HERE" rev-parse HEAD 2>/dev/null || echo unknown)"
  MAIN_SHA="$(git -C "$HERE" rev-parse origin/main 2>/dev/null || echo unknown)"
  if [ -n "$DIRTY" ]; then
    if [ $ALLOW_BRANCH = 0 ]; then
      die "this checkout has uncommitted changes, so nothing on the live site could
  ever be traced back to a commit. Commit them, or re-run with --allow-branch:
$(printf '%s\n' "$DIRTY" | head -10 | sed 's/^/      /')"
    fi
    echo "   --allow-branch: publishing a dirty tree anyway"
  else
    echo "   working tree is clean"
  fi
  if [ "$HEAD_SHA" != "$MAIN_SHA" ] || [ "$HEAD_SHA" = unknown ]; then
    if [ $ALLOW_BRANCH = 0 ]; then
      die "HEAD is $HEAD_SHA and origin/main is $MAIN_SHA. The live site is supposed to
  be a commit on main. Fetch and merge, or re-run with --allow-branch if you
  really mean to publish this branch."
    fi
    echo "   --allow-branch: publishing $HEAD_SHA, which is not origin/main"
  else
    echo "   HEAD is origin/main ($HEAD_SHA)"
  fi
fi

# Read once, up front: both the env-origin check and the baseline need it.
LIVE_HTML_EARLY=$(curl -s --max-time 20 -H "User-Agent: $UA" "$SITE/" 2>/dev/null)

say "1. is there a build to deploy?"
if [ ! -f "$BUILD/index.html" ]; then
  die "no $BUILD/index.html.
  Either build it -- as root, or it comes out with no API origin:
      sudo bash scripts/build-as-root.sh
  -- or name an existing build explicitly:
      $0 --apply /path/to/dist"
fi
GATE_CHUNK=$(grep -rl "Send me a code" "$BUILD"/assets/*.js 2>/dev/null | head -1)
if [ -n "$GATE_CHUNK" ]; then
  echo "   the email-first gate is in this build ($(basename "$GATE_CHUNK"))"
  NEEDS_API=1
else
  echo "   this build does NOT contain the email-first gate"
  NEEDS_API=0
fi

say "2. does the build know where the API is?"
# The bug this exists to stop, learned the hard way on 18 Sep. vite.config.ts sets
# envDir=/etc/mycountrymobile-web, which is root-only. Build as any other user and
# Vite silently finds no VITE_API_BASE_URL - no warning, exit code 0, a perfectly
# valid bundle - except every API call now goes to the page's own origin, nginx has
# no proxy for /api/, and the whole portal answers 405. A build is not correct just
# because it compiled. So: whatever API origin the LIVE bundle talks to, the new one
# must talk to as well.
LIVE_ENTRY=$(echo "$LIVE_HTML_EARLY" | grep -oE 'assets/index-[A-Za-z0-9_-]+\.js' | head -1)
# Every backend origin the live bundle talks to. One arbitrary match is not enough:
# a partial env can drop some and keep others, and the ones that survive are the
# literals hard-coded in source, which prove nothing.
if [ -n "$LIVE_ENTRY" ]; then
  LIVE_API_HOSTS=$(curl -s --max-time 40 -H "User-Agent: $UA" "$SITE/$LIVE_ENTRY" 2>/dev/null \
    | grep -oE 'https://[a-z0-9.-]*mycountrymobile\.com' | grep -v "^https://unified" | sort -u)
fi
if [ -n "${LIVE_API_HOSTS:-}" ]; then
  MISSING=""
  for h in $LIVE_API_HOSTS; do
    grep -rqF "$h" "$BUILD"/assets/*.js 2>/dev/null || MISSING="$MISSING $h"
  done
  if [ -z "$MISSING" ]; then
    echo "   build references every origin the live bundle does:"
    echo "$LIVE_API_HOSTS" | sed 's/^/     /'
  else
    die "the build is MISSING backend origins the live bundle has:$MISSING
  Almost certainly built without the env file: vite.config.ts reads
  envDir=/etc/mycountrymobile-web, which only root can read. Built as anyone else,
  VITE_API_BASE_URL comes out empty, every request goes to the page's own origin,
  and the portal answers 405 Method Not Allowed on every API call.
  Rebuild AS ROOT and try again:
      sudo bash scripts/build-as-root.sh
  (that wrapper hands dist/ back to you afterwards; a bare root 'npm run build'
  leaves it root-owned and nobody can build again until root undoes it)"
  fi
else
  echo "   WARNING: could not read the live bundle's origins - skipping this check"
fi

say "3. can the API serve what this build asks for?"
if [ "$NEEDS_API" = "1" ]; then
  BODY=$(curl -s --max-time 20 \
    -X POST "$API/api/validator/account" \
    -H 'Content-Type: application/json' -H "X-ORG-ID: $ORG" -H "User-Agent: $UA" \
    -d "{\"email\":\"deploy-preflight-$(date +%s)@example.invalid\"}" 2>/dev/null)
  echo "   POST /api/validator/account {email only} -> ${BODY:0:120}"
  [ -z "$BODY" ] && die "no answer from $API - not deploying blind."
  case "$BODY" in
    *INVALID_PHONE_TYPE*)
      die "the API still refuses an email-only body for having no mobile.
  That is the UNPATCHED guard. This build's sign-up pop-up would fail on its
  first button for every visitor, on the DEFAULT funnel. Apply the API patch
  first and prove it live:
      bash backend-patches/signup-v2/apply-lead-gate.sh --apply
  then run this again." ;;
    *CAPTCHA_FAILED*)
      # Only the patch puts a captcha guard on this route, so being refused BY IT
      # is positive proof the patch is live. The real pop-up sends a Turnstile
      # token and passes; this preflight has none and is not supposed to.
      echo "   patched: refused by the captcha brake, which only exists after the patch" ;;
    *)
      echo "   patched: the email-only body is answered" ;;
  esac
else
  echo "   skipped: this build does not use the email-only call"
fi

say "4. what is live right now"
LIVE_MAIN="$LIVE_ENTRY"
NEW_MAIN=$(grep -oE 'assets/index-[A-Za-z0-9_-]+\.js' "$BUILD/index.html" | head -1)
# Optimistic concurrency. Nothing locks this directory, at least three deploy
# paths coexist and all are run by hand - four different bundles went live in two
# hours on 18 Sep. So record what live looks like NOW and refuse to publish if it
# moved underneath us. A failed precondition beats silently landing on someone.
LIVE_SHA_BEFORE=$(sha256sum "$LIVE/index.html" 2>/dev/null | cut -d' ' -f1)
echo "   live serves:  ${LIVE_MAIN:-<could not read>}"
echo "   live index.html sha: ${LIVE_SHA_BEFORE:0:16}..."
echo "   build serves: ${NEW_MAIN:-<none found>}"
[ -n "$NEW_MAIN" ] || die "could not find the entry bundle in $BUILD/index.html"
if [ "$LIVE_MAIN" = "$NEW_MAIN" ]; then
  echo "   already identical - nothing to deploy"
  [ $APPLY = 1 ] && exit 0
fi

say "4b. does this build still contain what is already live?"
# The failure this prevents, observed 19 Sep. Two source trees exist: the UI work
# lives on `rescue/deployed-source`, origin/main does not have it. A build from an
# origin/main worktree is perfectly current by step 3's test and still silently
# reverts the whole Directory redesign - at 06:53 it dropped the index stylesheet
# from 8137 rules to 8054 and took the pagination bars, the contacts toolbar and
# the infotips with it. Step 3 cannot see this: the checkout is not stale, it is
# a different lineage. So compare the artefacts instead of the commits, the same
# way step 2 compares API origins: whatever CSS the live stylesheet defines, this
# one should still define.
LIVE_CSS=$(echo "$LIVE_HTML_EARLY" | grep -oE 'assets/index-[A-Za-z0-9_-]+\.css' | head -1)
NEW_CSS=$(grep -oE 'assets/index-[A-Za-z0-9_-]+\.css' "$BUILD/index.html" | head -1)
if [ -z "$LIVE_CSS" ] || [ -z "$NEW_CSS" ]; then
  echo "   (could not identify both stylesheets - skipping)"
elif [ "$LIVE_CSS" = "$NEW_CSS" ]; then
  echo "   identical stylesheet ($NEW_CSS) - nothing could have been lost"
else
  CSSTMP=$(mktemp -d)
  # AUDIT D-A9: a failed mktemp yields an EMPTY string, and `rm -rf ""` plus
  # `mkdir -p ""` then work at the filesystem root. Refuse instead.
  [ -n "${CSSTMP:-}" ] && [ -d "${CSSTMP:-}" ] || { echo "REFUSED: mktemp -d produced no directory (a bad or full TMPDIR does this)." >&2; exit 1; }
  if curl -s --max-time 60 -H "User-Agent: $UA" "$SITE/$LIVE_CSS" -o "$CSSTMP/live.css" \
     && [ -s "$CSSTMP/live.css" ] && [ -s "$BUILD/$NEW_CSS" ]; then
    classes() { grep -oE '\.[A-Za-z_][-A-Za-z0-9_]{3,}' "$1" | sort -u; }
    classes "$CSSTMP/live.css" > "$CSSTMP/live.txt"
    classes "$BUILD/$NEW_CSS"  > "$CSSTMP/new.txt"
    GONE=$(comm -23 "$CSSTMP/live.txt" "$CSSTMP/new.txt")
    GONE_N=$(printf '%s' "$GONE" | grep -c . || true)
    LIVE_RULES=$(grep -o '{' "$CSSTMP/live.css" | wc -l)
    NEW_RULES=$(grep -o '{' "$BUILD/$NEW_CSS" | wc -l)
    echo "   live stylesheet: $LIVE_RULES rules / $(wc -l < "$CSSTMP/live.txt") classes"
    echo "   this build:      $NEW_RULES rules / $(wc -l < "$CSSTMP/new.txt") classes"
    if [ "$GONE_N" -gt 0 ]; then
      echo "   MISSING from this build ($GONE_N):"
      printf '%s\n' "$GONE" | head -20 | sed 's/^/     /'
      [ "$GONE_N" -gt 20 ] && echo "     ... and $((GONE_N - 20)) more"
      if [ "${MCM_ALLOW_CSS_LOSS:-0}" != "1" ]; then
        rm -rf "$CSSTMP"
        die "this build drops CSS the live site already serves, which is what a
  build from the wrong branch looks like. Check you are building from a tree that
  has everyone else's work - see the branch split noted on 19 Sep. If the removal
  really is intended, re-run with MCM_ALLOW_CSS_LOSS=1."
      fi
      echo "   MCM_ALLOW_CSS_LOSS=1 - continuing anyway"
    else
      echo "   nothing live defines has gone missing"
    fi
  else
    echo "   (could not fetch the live stylesheet - skipping)"
  fi
  rm -rf "$CSSTMP"
fi

say "4b2. does this build still carry the live site's ROUTES and PAGE CHUNKS?"
# 4b compares stylesheets only. A JS-only regression - a route removed, a page
# chunk dropped by a bad merge or a build-config change - leaves CSS untouched
# and sails through 4b. The ancestry check in 4c cannot see it either: a build
# can be a correct descendant of the live commit and still drop a route. So
# compare the JS artefacts directly, the same way 4b compares the CSS ones.
# Built and proven with a control by Section 6, 23 Sep (see
# docs/FRONTEND-DEPLOY-GATE-4C-2026-09-23.md).
if [ -x "$HERE/scripts/frontend-live-parity-check.sh" ]; then
  if bash "$HERE/scripts/frontend-live-parity-check.sh" "$BUILD" 2>&1 | sed 's/^/   /'; then
    :
  else
    PARITY_RC=$?
    if [ "${MCM_ALLOW_ROUTE_LOSS:-0}" != "1" ]; then
      die "this build drops routes or page chunks the live site is serving
  (parity check exit $PARITY_RC). That is a JS-only regression, which 4b's
  stylesheet comparison cannot see. Build from a tree that has everyone's work.
  If the removal really is intended, re-run with MCM_ALLOW_ROUTE_LOSS=1."
    fi
    echo "   MCM_ALLOW_ROUTE_LOSS=1 - continuing anyway"
  fi
else
  echo "   (scripts/frontend-live-parity-check.sh not present or not executable - skipping)"
fi

say "4c. does this checkout contain what is live now?"
# The failure this prevents, observed 19 Sep, twice in one afternoon. Step 4b
# compares stylesheets, and it passed both times: the work that was lost was
# mostly JavaScript and page-chunk CSS, which 4b never reads. At 14:19 a build
# of bb1bc63 went out without the 48 UI commits that were live; at 14:47 a build
# of feature/fax-line-on-person went out without those AND without bb1bc63.
#
# What actually distinguishes those builds is ancestry. Every deploy writes the
# commit it shipped to the worklog. If that commit is not in the history of the
# one about to ship, this build is missing something the site is serving now -
# whatever it looks like on disk. Replayed against the log, this stops both of
# those deploys and passes every legitimate one.
DEPLOY_LOG=/var/log/mcm-web-deploys.log
LIVE_COMMIT=$(grep 'result=ok' "$DEPLOY_LOG" 2>/dev/null | tail -1 | grep -oE 'commit=[0-9a-f]+' | cut -d= -f2)
if [ -z "$LIVE_COMMIT" ]; then
  echo "   (no record of what is live - skipping)"
elif ! git -C "$HERE" cat-file -e "${LIVE_COMMIT}^{commit}" 2>/dev/null; then
  echo "   live was deployed from $LIVE_COMMIT, which this checkout has never seen."
  echo "   It came from another branch or another repository; this build cannot"
  echo "   contain it."
  if [ "${MCM_ALLOW_REVERT:-0}" != "1" ]; then
    die "fetch and merge the branch that $LIVE_COMMIT came from, then build again.
  If you really mean to replace what is live, re-run with MCM_ALLOW_REVERT=1."
  fi
  echo "   MCM_ALLOW_REVERT=1 - continuing anyway"
elif ! git -C "$HERE" merge-base --is-ancestor "$LIVE_COMMIT" HEAD; then
  MISSING_N=$(git -C "$HERE" rev-list --count "HEAD..$LIVE_COMMIT")
  echo "   live is $LIVE_COMMIT, and this build is missing $MISSING_N of its commits:"
  git -C "$HERE" log --oneline "HEAD..$LIVE_COMMIT" | head -10 | sed 's/^/     /'
  [ "$MISSING_N" -gt 10 ] && echo "     ... and $((MISSING_N - 10)) more"
  if [ "${MCM_ALLOW_REVERT:-0}" != "1" ]; then
    die "this build would take those commits off the live site. Merge $LIVE_COMMIT
  into this branch first. If removing them is the point, re-run with
  MCM_ALLOW_REVERT=1."
  fi
  echo "   MCM_ALLOW_REVERT=1 - continuing anyway"
else
  echo "   yes - $LIVE_COMMIT is in this build's history"
fi
if [ -n "$(git -C "$HERE" status --porcelain --untracked-files=no 2>/dev/null)" ]; then
  echo "   NOTE: this checkout has uncommitted changes. The worklog will record"
  echo "   HEAD, which understates what ships - commit before deploying, or the"
  echo "   next person's 4c check cannot see this change."
fi

if [ $APPLY = 0 ]; then
  echo
  echo "Nothing was changed. Re-run with --apply (as root) when you are ready."
  exit 0
fi

say "5. permissions"
if [ "$(id -u)" != "0" ]; then
  die "--apply must run as root.
  /home/mycountrymobile-web carries an explicit deny ACL (user:ucaas:---), so no
  amount of group membership helps; only root can publish here. Run:
      bash scripts/with-deploy-lock.sh -- sudo bash $0 --apply${BUILD_ARG:+ $BUILD_ARG}"
fi
[ -w "$(dirname "$LIVE")" ] || die "cannot write $(dirname "$LIVE") even as root - check the mount."

say "6. backing up the live site"
cp -a "$LIVE" "$BACKUP" || die "backup failed - nothing was touched"
echo "   $BACKUP"

say "7. did anyone deploy while we were working?"
LIVE_SHA_NOW=$(sha256sum "$LIVE/index.html" 2>/dev/null | cut -d' ' -f1)
if [ -n "$LIVE_SHA_BEFORE" ] && [ "$LIVE_SHA_NOW" != "$LIVE_SHA_BEFORE" ]; then
  die "live index.html changed since this run started.
  was ${LIVE_SHA_BEFORE:0:16}...   now ${LIVE_SHA_NOW:0:16}...
  Someone else deployed seconds ago. NOTHING has been touched here.
  Re-run - the preflight will take their build as the new baseline."
fi
echo "   unchanged since preflight - safe to publish"

say "8. publishing: hashed assets first, index.html last"
# A whole-directory swap is atomic but hostile to open tabs: the instant it lands,
# the chunk hashes the old index.html referenced are gone, so anyone mid-session
# gets a failed lazy import on their next navigation. Publishing the new hashed
# assets ALONGSIDE the old ones, then flipping index.html by rename inside the
# same directory, lets old tabs keep resolving their chunks while new loads get
# the new entry point. No --delete, deliberately: the stale assets ARE the safety
# margin. Prune them in a later sweep, once sessions have rolled over.
rsync -a --exclude=index.html "$BUILD"/ "$LIVE"/ \
  || die "asset copy failed - index.html untouched, live site still serves the old build"
chmod -R a+rX "$LIVE" 2>/dev/null || true
cp "$BUILD/index.html" "$LIVE/.index.html.new-$STAMP" \
  || die "could not stage index.html - live site unchanged"
chmod a+r "$LIVE/.index.html.new-$STAMP"
# Same directory, same filesystem: this rename is atomic, so no request ever
# sees a partial index.html.
mv "$LIVE/.index.html.new-$STAMP" "$LIVE/index.html" \
  || die "index.html publish failed - restore: cp $BACKUP/index.html $LIVE/index.html"
echo "   published"

say "9. is the new build the one being served?"
sleep 2
SERVED=$(curl -s --max-time 20 -H "User-Agent: $UA" -H 'Cache-Control: no-cache' "$SITE/" 2>/dev/null \
  | grep -oE 'assets/index-[A-Za-z0-9_-]+\.js' | head -1)
echo "   $SITE now serves: ${SERVED:-<could not read>}"
if [ "$SERVED" = "$NEW_MAIN" ]; then
  echo "   LIVE: the deployed bundle is the one that was just built."
  FAILED=0
else
  echo "   NOT LIVE: still serving ${SERVED:-something else}. Check nginx and any CDN cache."
  FAILED=1
fi

say "10. worklog"
if printf '%s  commit=%s (%s)  served=%s  backup=%s  by=%s  result=%s\n' \
     "$(date -u +%Y-%m-%dT%H:%M:%SZ)" "$COMMIT" "$BRANCH" "${SERVED:-unknown}" \
     "$BACKUP" "$(id -un)" "$([ "$FAILED" = 0 ] && echo ok || echo FAILED)" \
     >> "$WORKLOG" 2>/dev/null; then
  echo "   appended to $WORKLOG"
  tail -3 "$WORKLOG" | sed 's/^/     /'
else
  echo "   could not write $WORKLOG - record this by hand:"
  echo "     commit=$COMMIT served=${SERVED:-unknown} backup=$BACKUP"
fi

say "11. handing the build directory back"
# A root build leaves $BUILD owned by root:root, and 'ucaas' is not in sudoers.
# From that moment nobody can run `npm run build` again: vite must empty the
# output directory before it writes and gets EACCES on rmdir dist/assets. One
# root build disables the build gate for everybody until somebody with root
# undoes it. So undo it here, every time.
#
# This is a backstop, not the main guard. The damage is done by the BUILD, not
# by this script, and a build that is never deployed never reaches this line --
# which is exactly what happened on 19 Sep 2026. Use scripts/build-as-root.sh
# to build; it hands the directory back itself.
BUILD_OWNER="${SUDO_USER:-ucaas}"
BUILD_GROUP="$(id -gn "$BUILD_OWNER" 2>/dev/null || echo "$BUILD_OWNER")"
if [ -e "$BUILD" ] && [ "$(stat -c '%U' "$BUILD")" != "$BUILD_OWNER" ]; then
  if chown -R "$BUILD_OWNER:$BUILD_GROUP" "$BUILD"; then
    echo "   $BUILD -> $(stat -c '%U:%G' "$BUILD")"
  else
    echo "   WARNING: could not hand $BUILD back to $BUILD_OWNER."
    echo "   Until someone runs  chown -R $BUILD_OWNER:$BUILD_GROUP $BUILD"
    echo "   that account cannot run 'npm run build' at all."
  fi
else
  echo "   $BUILD already belongs to $BUILD_OWNER - nothing to do"
fi

say "$([ "$FAILED" = 0 ] && echo 'DONE - deployed and proven live' || echo 'FINISHED WITH PROBLEMS')"
echo
echo "Roll back (index.html alone is enough - the old assets were never deleted):"
echo "  sudo cp $BACKUP/index.html $LIVE/index.html"
echo "Full restore:  sudo rsync -a --delete $BACKUP/ $LIVE/"
exit $FAILED
