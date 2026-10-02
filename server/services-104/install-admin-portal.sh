#!/usr/bin/env bash
# Installs the back office (the provider's admin console) from this repository.
#
# The back office is the single-page app in admin-portal/. Until 2 Oct 2026 it
# lived only as a folder on the server, built there by hand and copied into the
# web server's directory. Its source is in this repository now, and this script
# is the one way it reaches the site: it builds exactly what is committed, in a
# clean copy, tests it, and swaps it in - keeping the build it replaces.
#
#   bash server/services-104/install-admin-portal.sh            # build + test, change nothing
#   bash server/services-104/install-admin-portal.sh --apply    # also install
#
# What a run does:
#   1. proves the build being SERVED is one this repository rebuilds, byte for
#      byte: the commit that brought admin-portal/ in (the baseline), built with
#      the same environment file - or, once this script has installed a build,
#      the commit it installed from. If the served build is anything else,
#      somebody has deployed in the meantime: it STOPS and says so, with both
#      entry file names, because installing would overwrite work that is in no
#      repository.
#   2. builds the commit that is checked out, in a clean copy of what is
#      committed (never the working tree: a half-finished edit cannot reach the
#      site), with the environment file the served build was made with
#   3. runs the back office's unit tests and its type check, in that copy
#   -- report-only stops here; nothing outside a temporary directory is written --
#   4. keeps the served directory beside itself with a time stamp, then puts
#      the new build in place: the new files first, then index.html by a
#      rename, so the page never names a file that is not there
#   5. checks the site - the files on disk are exactly the build, readable by
#      the web server, and index.html, asked for through the local web server,
#      names the new entry file - and if not, puts the previous build back by
#      itself
#
# The site is restricted to approved addresses. Where the web server refuses
# this host's own address too (403), the page cannot be read from here: the
# run then relies on the files on disk, which are what the web server serves,
# and says that it did. A 403 is only accepted when the site already answered
# 403 before anything was changed.
#
# Settings (all optional):
#   ADMIN_ENV_FILE      the environment file the build is made with
#                       (default /home/admin-portal-695/.env.695). Its name
#                       gives the build mode: .env.695 is built as `--mode 695`.
#   ADMIN_LIVE_DIR      the directory the web server serves
#                       (default /var/www/admin-695/dist)
#   ADMIN_NODE_MODULES  the installed dependencies to build with
#                       (default admin-portal/node_modules of this checkout)
#   ADMIN_SITE_URL      the site (default https://admin-695.mycountrymobile.com)
#   ADMIN_SITE_RESOLVE  the address the site's name is asked at: the local web
#                       server (default 127.0.0.1; empty to use the URL as it is)
#   ADMIN_BUILD_CMD, ADMIN_CHECK_CMD   the build and the checks, for the
#                       sandbox test (tests/install-admin-portal-sandbox-test.sh)
#
# To back out by hand: --apply prints the exact lines.
set -uo pipefail

case "${1:-}" in
  "")      APPLY=0 ;;
  --apply) APPLY=1 ;;
  *)       echo "STOPPING: unknown argument '$1'. Use no argument to build and test, or exactly --apply." >&2; exit 2 ;;
esac
[ $# -le 1 ] || { echo "STOPPING: unexpected extra argument '$2'. Nothing was changed." >&2; exit 2; }

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO="$(cd "$HERE/../.." && pwd)"
APP=admin-portal
ENV_FILE="${ADMIN_ENV_FILE:-/home/admin-portal-695/.env.695}"
LIVE="${ADMIN_LIVE_DIR:-/var/www/admin-695/dist}"
LIVE="${LIVE%/}"
MODULES="${ADMIN_NODE_MODULES:-$REPO/$APP/node_modules}"
SITE_URL="${ADMIN_SITE_URL:-https://admin-695.mycountrymobile.com}"
SITE_URL="${SITE_URL%/}"
SITE_RESOLVE="${ADMIN_SITE_RESOLVE-127.0.0.1}"
# What this script installed last, kept beside the served directory (outside
# what the web server serves): the commit, so the next run can prove the
# served build is still that one.
RECORD="$LIVE.installed-from"
LOCK="$LIVE.install-lock"
STAMP=$(date +%Y%m%d-%H%M%S)
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

say() { echo; echo "== $*"; }
die() { echo; echo "STOPPING: $*" >&2; exit 1; }

# The build mode is the environment file's own name: vite reads .env.<mode>.
ENV_NAME="$(basename "$ENV_FILE")"
case "$ENV_NAME" in
  .env.?*) MODE="${ENV_NAME#.env.}" ;;
  *)       die "the environment file must be named .env.<mode> (as .env.695 is), so the build can be made in that mode. This one is '$ENV_NAME'." ;;
esac
BUILD_CMD="${ADMIN_BUILD_CMD:-npx --no-install vite build --mode $MODE}"
CHECK_CMD="${ADMIN_CHECK_CMD:-npm run test && npm run typecheck}"

git -C "$REPO" rev-parse --git-dir >/dev/null 2>&1 || die "$REPO is not a git checkout"
[ -f "$ENV_FILE" ] || die "no environment file at $ENV_FILE. A build made without it has no API address in it."
[ -d "$MODULES" ] || die "no installed dependencies at $MODULES. Run npm ci in $APP first (this script installs nothing)."
[ -f "$LIVE/index.html" ] || die "$LIVE/index.html not found: there is no served build to compare with or to keep."

# The origin the app calls, from the environment file: a build that does not
# carry it was made without the file.
API_ORIGIN="$({ grep -E '^VITE_API_BASE_URL=' "$ENV_FILE" || true; } | tail -1 | cut -d= -f2- | tr -d '\r"'"'"'')"
[ -n "$API_ORIGIN" ] || die "$ENV_FILE does not set VITE_API_BASE_URL."

entry_of() { # the entry file index.html names, as assets/index-<hash>.js
  { grep -oE 'assets/index-[A-Za-z0-9_-]+\.js' "$1/index.html" 2>/dev/null || true; } | head -1
}
same_tree() { diff -r -q "$1" "$2" >/dev/null 2>&1; }
tree_sum() { ( cd "$1" && find . -type f -print0 | sort -z | xargs -0 sha256sum 2>/dev/null ) | sha256sum | cut -c1-16; }

# Builds one commit of admin-portal/ in a clean copy: what is committed and
# nothing else, with the dependencies linked in and the environment file put
# where the build reads it. $1 = commit, $2 = an empty directory.
build_commit() {
  local app="$2/$APP"
  mkdir -p "$2" && git -C "$REPO" archive "$1" "$APP" 2>/dev/null | tar -x -C "$2" || return 1
  [ -d "$app" ] || return 1
  ln -s "$MODULES" "$app/node_modules" && cp "$ENV_FILE" "$app/.env.$MODE" || return 1
  ( cd "$app" && rm -rf dist && eval "$BUILD_CMD" ) > "$WORK/build.log" 2>&1 || return 1
  [ -f "$app/dist/index.html" ] && [ -n "$(entry_of "$app/dist")" ]
}

# What the local web server answers for the site's index.html: the status
# into $1, the page into $2.
ask_site() {
  local host port scheme resolve=()
  scheme="${SITE_URL%%://*}"
  host="$(printf '%s' "$SITE_URL" | sed -E 's#^[a-z]+://([^/:]+).*#\1#')"
  port="$(printf '%s' "$SITE_URL" | sed -nE 's#^[a-z]+://[^/:]+:([0-9]+).*#\1#p')"
  [ -n "$port" ] || { [ "$scheme" = https ] && port=443 || port=80; }
  [ -n "$SITE_RESOLVE" ] && resolve=(--resolve "$host:$port:$SITE_RESOLVE")
  local code
  code="$(curl -s -k -m 10 ${resolve[@]+"${resolve[@]}"} -o "$2" -w '%{http_code}' "$SITE_URL/index.html" 2>/dev/null)" || true
  printf -v "$1" '%s' "${code:-000}"
}

# Puts the tree $1 in place of the served one: every file but index.html
# first, then index.html by a rename - so at no moment does the page name a
# file that is not there - then removes what $1 does not have.
put_in_place() {
  local from="$1" stage="$LIVE.new-$STAMP" rel
  rm -rf "$stage" && cp -a "$from" "$stage" || return 1
  chmod -R u=rwX,go=rX "$stage" || return 1
  chown -R --reference="$LIVE" "$stage" 2>/dev/null || true
  mv "$stage/index.html" "$LIVE/index.html.new-$STAMP" || return 1
  cp -a "$stage/." "$LIVE/" || return 1
  mv -f "$LIVE/index.html.new-$STAMP" "$LIVE/index.html" || return 1
  ( cd "$LIVE" && find . -type f -print ) | while IFS= read -r rel; do
    [ -e "$from/$rel" ] || rm -f "$LIVE/$rel"
  done
  find "$LIVE" -mindepth 1 -type d -empty -delete 2>/dev/null || true
  rm -rf "$stage"
  same_tree "$from" "$LIVE"
}

say "1. is the served build one this repository rebuilds?"
BASELINE="$(git -C "$REPO" rev-list --reverse HEAD -- "$APP" | head -1)"
[ -n "$BASELINE" ] || die "this checkout has no commit that touches $APP/"
HEAD_SHA="$(git -C "$REPO" rev-parse HEAD)"
SERVED_ENTRY="$(entry_of "$LIVE")"
SERVED_SUM="$(tree_sum "$LIVE")"
echo "   served from $LIVE: ${SERVED_ENTRY:-no entry file named in index.html}"
ask_site PRE_CODE "$WORK/pre.html"
echo "   the local web server answers $PRE_CODE for $SITE_URL/index.html${SITE_RESOLVE:+ (asked at $SITE_RESOLVE)}"

FROM=""
ELSEWHERE=""
RECORDED="$({ sed -n 's/^commit=//p' "$RECORD" 2>/dev/null || true; } | head -1)"
if [ -n "$RECORDED" ]; then
  # A build this script installed. It counts only if the commit is still part
  # of what is checked out, and still rebuilds to what is served.
  if git -C "$REPO" cat-file -e "$RECORDED^{commit}" 2>/dev/null && git -C "$REPO" merge-base --is-ancestor "$RECORDED" HEAD 2>/dev/null; then
    if build_commit "$RECORDED" "$WORK/recorded" && same_tree "$WORK/recorded/$APP/dist" "$LIVE"; then
      FROM="$RECORDED"
      echo "   yes: it is the build this script installed from ${RECORDED:0:12}, which rebuilds to exactly it ($(entry_of "$WORK/recorded/$APP/dist"))"
    else
      echo "   the commit this script last installed from (${RECORDED:0:12}) does not rebuild to what is served"
    fi
  else
    ELSEWHERE="$RECORDED"
    echo "   the commit this script last installed from (${RECORDED:0:12}) is not part of what is checked out"
  fi
fi
if [ -z "$FROM" ]; then
  build_commit "$BASELINE" "$WORK/baseline" || { tail -15 "$WORK/build.log" 2>/dev/null; die "the baseline (${BASELINE:0:12}, the commit that brought $APP/ in) does not build with $ENV_FILE"; }
  BASELINE_ENTRY="$(entry_of "$WORK/baseline/$APP/dist")"
  echo "   the baseline ${BASELINE:0:12} rebuilds to: $BASELINE_ENTRY"
  if same_tree "$WORK/baseline/$APP/dist" "$LIVE"; then
    FROM="$BASELINE"
    echo "   yes: the baseline rebuilds to exactly the served build, file for file"
  elif [ -n "$ELSEWHERE" ]; then
    # This script installed the served build - from a commit this checkout
    # does not have. Installing from here would take away whatever that
    # commit holds and this one does not.
    die "the served build is NOT one this checkout rebuilds to.
  served:                        ${SERVED_ENTRY:-no entry file}
  the baseline ${BASELINE:0:12} rebuilds to:  $BASELINE_ENTRY
  This script installed the served build from commit ${ELSEWHERE:0:12}, and that commit is not part of
  what is checked out here (${HEAD_SHA:0:12}). Installing from here would take away what it holds.
  Run this from a checkout that contains ${ELSEWHERE:0:12} - merge it in first.
  Nothing was changed."
  else
    die "the served build is NOT what this repository rebuilds to.
  served:                        ${SERVED_ENTRY:-no entry file}
  the baseline ${BASELINE:0:12} rebuilds to:  $BASELINE_ENTRY
  Somebody has deployed something else since the source was brought in. Installing from
  this repository would overwrite it, and whatever it holds that is in no repository.
  Find out what the served build was made from, and bring that source in first.
  Nothing was changed."
  fi
fi

say "2. build what is checked out, in a clean copy"
DIRTY="$(git -C "$REPO" status --porcelain -- "$APP" 2>/dev/null | head -5)"
if [ -n "$DIRTY" ]; then
  if [ $APPLY = 1 ]; then
    die "there are changes under $APP/ that are not committed:
$(printf '%s\n' "$DIRTY" | sed 's/^/    /')
  What is installed is what is committed, so that the site can always be traced to a commit.
  Commit them (or put them aside), then run this again. Nothing was changed."
  fi
  echo "   NOTE: there are changes under $APP/ that are not committed. They are NOT in this build:"
  printf '%s\n' "$DIRTY" | sed 's/^/     /'
fi
build_commit "$HEAD_SHA" "$WORK/new" || { tail -20 "$WORK/build.log" 2>/dev/null; die "the commit that is checked out (${HEAD_SHA:0:12}) does not build. Nothing was changed."; }
NEW="$WORK/new/$APP/dist"
NEW_ENTRY="$(entry_of "$NEW")"
[ -s "$NEW/$NEW_ENTRY" ] || die "the build's index.html names $NEW_ENTRY, and the build has no such file. Nothing was changed."
grep -qF -- "$API_ORIGIN" "$NEW/$NEW_ENTRY" || die "the build never mentions $API_ORIGIN: it was made without the environment file. Nothing was changed."
echo "   built ${HEAD_SHA:0:12}: $NEW_ENTRY ($(stat -c %s "$NEW/$NEW_ENTRY") bytes, $(find "$NEW" -type f | wc -l | tr -d ' ') files)"
if same_tree "$NEW" "$LIVE"; then
  SAME=1
  echo "   it is the build being served: there is nothing to install"
else
  SAME=0
  echo "   it differs from the build being served ($SERVED_ENTRY)"
fi

say "3. unit tests and type check"
if ! ( cd "$WORK/new/$APP" && eval "$CHECK_CMD" ) > "$WORK/checks.log" 2>&1; then
  tail -40 "$WORK/checks.log" | sed 's/^/   /'
  die "the tests or the type check failed. Nothing was installed."
fi
grep -E 'suites:|type check:|passed' "$WORK/checks.log" | tail -4 | sed 's/^/   /'

if [ $APPLY = 0 ]; then
  say "report only - nothing was changed. Re-run with --apply to install this build."
  exit 0
fi
if [ $SAME = 1 ]; then
  say "nothing to do - the served build is already this build"
  exit 0
fi

say "4. installing"
exec 9>"$LOCK" || die "could not open $LOCK. Nothing was changed."
flock -n 9 || die "another install of the back office is running (it holds $LOCK). Nothing was changed."
[ "$(tree_sum "$LIVE")" = "$SERVED_SUM" ] || die "the served build changed while this one was being built: somebody else is deploying. Nothing was changed."
BACKUP="$LIVE.bak-$STAMP"
[ ! -e "$BACKUP" ] || die "$BACKUP already exists. Nothing was changed."
cp -a "$LIVE" "$BACKUP" && same_tree "$LIVE" "$BACKUP" || die "could not keep a copy of the served build as $BACKUP. Nothing was installed."
echo "   the served build is kept as $BACKUP"
RECORD_KEPT=""
if [ -f "$RECORD" ]; then RECORD_KEPT="$RECORD.bak-$STAMP"; cp -a "$RECORD" "$RECORD_KEPT" || die "could not keep a copy of $RECORD. Nothing was installed."; fi

backout() {
  echo "  mv $LIVE $LIVE.undone-$STAMP && cp -a $BACKUP $LIVE"
  if [ -n "$RECORD_KEPT" ]; then echo "  cp -a $RECORD_KEPT $RECORD"; else echo "  rm -f $RECORD"; fi
}
put_back() { # the previous build, by itself
  put_in_place "$BACKUP" || return 1
  if [ -n "$RECORD_KEPT" ]; then cp -a "$RECORD_KEPT" "$RECORD"; else rm -f "$RECORD"; fi
}

if ! put_in_place "$NEW"; then
  echo "   the new build could not be put in place - putting the previous one back"
  put_back && die "the new build could not be put in place and the previous one was put back. Nothing else changed." \
    || die "the new build could not be put in place AND the previous one could not be put back. Run:
$(backout)"
fi
echo "   installed: $NEW_ENTRY"

say "5. is the site serving the new build?"
OK=1
if same_tree "$NEW" "$LIVE" && [ "$(entry_of "$LIVE")" = "$NEW_ENTRY" ] && [ -s "$LIVE/$NEW_ENTRY" ]; then
  echo "   on disk: $LIVE is exactly the new build, and index.html names $NEW_ENTRY"
else
  OK=0; echo "   on disk: $LIVE is NOT the new build"
fi
UNREADABLE="$(find "$LIVE" \( -type f ! -perm -o=r \) -o \( -type d ! -perm -o=rx \) 2>/dev/null | head -1)"
if [ -z "$UNREADABLE" ]; then
  echo "   every file is readable by the web server"
else
  OK=0; echo "   the web server cannot read $UNREADABLE"
fi
ask_site POST_CODE "$WORK/post.html"
if [ "$POST_CODE" = 200 ]; then
  if grep -qF -- "$NEW_ENTRY" "$WORK/post.html"; then
    echo "   the local web server answers 200, and its index.html names $NEW_ENTRY"
  else
    OK=0; echo "   the local web server answers 200, and its index.html does NOT name $NEW_ENTRY (it names $({ grep -oE 'assets/index-[A-Za-z0-9_-]+\.js' "$WORK/post.html" || true; } | head -1))"
  fi
elif [ "$POST_CODE" = 403 ] && [ "$PRE_CODE" = 403 ]; then
  echo "   the local web server answers 403, as it did before the install: it serves the site and refuses"
  echo "   this host's own address, so the page itself cannot be read from here. What it serves is the"
  echo "   directory checked above. Open the site from an approved address to see it."
else
  OK=0; echo "   the local web server answers $POST_CODE for $SITE_URL/index.html (it answered $PRE_CODE before the install)"
fi

if [ $OK = 1 ]; then
  printf 'commit=%s\nentry=%s\ninstalled=%s\n' "$HEAD_SHA" "$NEW_ENTRY" "$STAMP" > "$RECORD" || echo "   WARNING: could not write $RECORD; the next run will compare the served build with the baseline."
  say "DONE - the back office is the build of ${HEAD_SHA:0:12} ($NEW_ENTRY)"
  echo
  echo "To back out:"
  backout
  exit 0
fi

echo
echo "   NOT right - putting the previous build back"
put_back && die "the new build did not check out and the previous one was put back ($(entry_of "$LIVE")). The copy kept is $BACKUP." \
  || die "the new build did not check out AND the previous one could not be put back. Run:
$(backout)"
