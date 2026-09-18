#!/usr/bin/env bash
#
# Deploys the built SPA to the live nginx root, and refuses to do it at the
# wrong moment.
#
#   bash scripts/deploy-frontend.sh            # report only, changes nothing
#   sudo bash scripts/deploy-frontend.sh --apply
#
# The interlock in step 2 is the reason this script exists. /get-started has been
# the default sign-up funnel since 11 Sep (SIGNUP_V2_DEFAULT = true), and the
# email-first pop-up's very first call is an email-only POST to
# /api/validator/account. Until patch_default_api_signup_lead_gate.py is live on
# the API, that call answers 403 and every sign-up dies at the first box. So this
# asks production what it actually answers, and stops if the answer is wrong.
#
# Roll back: the previous dist is copied aside before anything moves; the last
# line prints the exact command.

set -uo pipefail

LIVE=/home/mycountrymobile-web/dist
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# The build to deploy. Defaults to the dist beside this script, which is right
# when it is run from the checkout - but the script is also meant to be installed
# to a root-owned path (so root is not executing a file a lesser user can edit),
# and from /usr/local/sbin that default resolves to /usr/local/dist. So: second
# argument wins, then $MCM_BUILD, then the sibling dist.
BUILD="${2:-${MCM_BUILD:-$HERE/dist}}"
STAMP="$(date +%Y%m%d-%H%M%S)"
BACKUP="${LIVE%/dist}/dist.bak-deploy-$STAMP"
APPLY=0
[ "${1:-}" = "--apply" ] && APPLY=1

SITE="${MCM_SITE:-https://unified.mycountrymobile.com}"
API="${MCM_API:-https://api2.mycountrymobile.com}"
ORG="${MCM_ORG_ID:-a894b6f1-9b23-48e7-b3be-36297753d991}"
UA='Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 Chrome/128 Safari/537.36'

say() { echo; echo "== $* =="; }
die() { echo; echo "STOPPING: $*"; exit 1; }

echo "build:  $BUILD"
echo "live:   $LIVE"
echo "mode:   $([ $APPLY = 1 ] && echo 'APPLY - will back up and replace the live site' || echo 'report only')"

say "1. is there a build to deploy?"
if [ ! -f "$BUILD/index.html" ]; then
  die "no $BUILD/index.html.
  Either run 'npm run build' in the checkout, or name the build explicitly:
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

say "2. can the API serve what this build asks for?"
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

say "3. what is live right now"
LIVE_HTML=$(curl -s --max-time 20 -H "User-Agent: $UA" "$SITE/" 2>/dev/null)
LIVE_MAIN=$(echo "$LIVE_HTML" | grep -oE 'assets/index-[A-Za-z0-9_-]+\.js' | head -1)
NEW_MAIN=$(grep -oE 'assets/index-[A-Za-z0-9_-]+\.js' "$BUILD/index.html" | head -1)
echo "   live serves:  ${LIVE_MAIN:-<could not read>}"
echo "   build serves: ${NEW_MAIN:-<none found>}"
[ -n "$NEW_MAIN" ] || die "could not find the entry bundle in $BUILD/index.html"
if [ "$LIVE_MAIN" = "$NEW_MAIN" ]; then
  echo "   already identical - nothing to deploy"
  [ $APPLY = 1 ] && exit 0
fi

if [ $APPLY = 0 ]; then
  echo
  echo "Nothing was changed. Re-run with --apply (as root) when you are ready."
  exit 0
fi

say "4. permissions"
[ -w "$(dirname "$LIVE")" ] || die "cannot write $(dirname "$LIVE") - run this with sudo."

say "5. backing up the live site"
cp -a "$LIVE" "$BACKUP" || die "backup failed - nothing was touched"
echo "   $BACKUP"

say "6. swapping in the new build"
# Staged next to the target and moved into place, so nginx never serves a
# half-copied tree: a rename is atomic, a recursive copy over the live root is not.
STAGE="${LIVE%/dist}/dist.new-$STAMP"
rm -rf "$STAGE"
cp -a "$BUILD" "$STAGE" || die "staging copy failed - live site untouched ($BACKUP is intact)"
chown -R root:root "$STAGE" 2>/dev/null || true
chmod -R a+rX "$STAGE"
OLD="${LIVE%/dist}/dist.old-$STAMP"
mv "$LIVE" "$OLD" && mv "$STAGE" "$LIVE" || die "swap failed - restore with: mv $OLD $LIVE"
rm -rf "$OLD"
echo "   in place"

say "7. is the new build the one being served?"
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

say "$([ "$FAILED" = 0 ] && echo 'DONE - deployed and proven live' || echo 'FINISHED WITH PROBLEMS')"
echo
echo "Roll back:  sudo rm -rf $LIVE && sudo mv $BACKUP $LIVE"
exit $FAILED
