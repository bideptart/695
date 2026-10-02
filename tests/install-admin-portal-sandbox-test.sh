#!/usr/bin/env bash
#
# Proves server/services-104/install-admin-portal.sh refuses what it says it
# refuses, changes nothing unless told to, and really puts the old build back.
#
#   bash tests/install-admin-portal-sandbox-test.sh
#
# Everything happens in a temporary directory: a throwaway git repository with
# a fake back office whose build takes milliseconds, a fake served directory,
# and a small web server on a loopback port standing in for the local one. The
# two settings the script takes its real paths from - ADMIN_ENV_FILE and
# ADMIN_LIVE_DIR - point into that directory, so it touches no real site, no
# network and nothing outside its own directory.
#
# A check that only ever sees the happy path proves nothing, so most of these
# are refusals - and each refusal is followed by the same install succeeding
# once the reason for refusing is gone.

set -uo pipefail

REPO_ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
# INSTALL_ADMIN_PORTAL_SCRIPT lets a deliberately broken copy be run through
# these checks, to prove they can fail.
SCRIPT="${INSTALL_ADMIN_PORTAL_SCRIPT:-$REPO_ROOT/server/services-104/install-admin-portal.sh}"
BOX="$(mktemp -d)"
SERVER_PID=""
cleanup() { [ -n "$SERVER_PID" ] && kill "$SERVER_PID" 2>/dev/null; rm -rf "$BOX"; }
trap cleanup EXIT

export GIT_AUTHOR_NAME=test GIT_AUTHOR_EMAIL=test@example.invalid
export GIT_COMMITTER_NAME=test GIT_COMMITTER_EMAIL=test@example.invalid

passed=0; failed=0
ok()   { passed=$((passed + 1)); }
fail() { failed=$((failed + 1)); echo "FAIL $1"; [ -n "${2:-}" ] && echo "$2" | tail -14 | sed 's/^/     /'; }
# expect <what> <exit code wanted> <text the output must contain> -- command...
expect() {
  local what="$1" want_rc="$2" want_text="$3"; shift 4
  OUT=$("$@" 2>&1); local rc=$?
  if [ "$rc" = "$want_rc" ] && printf '%s' "$OUT" | grep -qF -- "$want_text"; then ok
  else fail "$what (exit $rc, wanted $want_rc and \"$want_text\")" "$OUT"; fi
}
check() { if [ "$2" = "$3" ]; then ok; else fail "$1 (got \"$2\", wanted \"$3\")"; fi; }
# has <what> <text> <pattern>: the text has a line matching the pattern
has() { if printf '%s' "$2" | grep -qE -- "$3"; then ok; else fail "$1 (nothing matches: $3)" "$2"; fi; }

WORK="$BOX/repo"
LIVE="$BOX/site/dist"
MODE_FILE="$BOX/server-mode"
STALE="$BOX/stale"
mkdir -p "$WORK/admin-portal/pages" "$WORK/server/services-104" "$BOX/site" "$BOX/env" "$BOX/modules" "$STALE"
git init --quiet -b main "$WORK"

# The fake back office. Each file in pages/ becomes one hashed file, the way a
# real build names its entry; the API address comes from the environment file
# the script puts beside it, as the real build's does.
cat > "$WORK/admin-portal/build.sh" <<'EOF'
set -e
rm -rf dist; mkdir -p dist/assets
origin=$(cat .env.* 2>/dev/null | sed -n 's/^VITE_API_BASE_URL=//p' | tail -1)
for f in pages/*.txt; do
  name=$(basename "$f" .txt)
  hash=$(cat "$f" | sha256sum | cut -c1-8)
  { echo "// $name"; cat "$f"; echo "api=$origin"; } > "dist/assets/$name-$hash.js"
done
entry=$(ls dist/assets | grep '^index-' | head -1)
echo "<html><script src=\"/assets/$entry\"></script></html>" > dist/index.html
cp static.csv dist/static.csv
EOF
echo 'exit 0' > "$WORK/admin-portal/check.sh"
echo 'entry v1' > "$WORK/admin-portal/pages/index.txt"
echo 'a,b' > "$WORK/admin-portal/static.csv"
echo 'unrelated' > "$WORK/README"
cp "$SCRIPT" "$WORK/server/services-104/install-admin-portal.sh"
git -C "$WORK" add -A && git -C "$WORK" commit --quiet -m 'v1: the back office is brought in'
BASELINE_SHA=$(git -C "$WORK" rev-parse HEAD)

echo 'VITE_API_BASE_URL=https://api.example.invalid' > "$BOX/env/.env.box"

# The stand-in for the local web server: it serves the served directory, and
# can be told (through a file) to refuse everybody, to refuse everybody after
# the first answer, or to keep serving an old copy.
cat > "$BOX/server.py" <<'EOF'
import functools, http.server, os, sys
root, stale, mode_file, port = sys.argv[1], sys.argv[2], sys.argv[3], int(sys.argv[4])
class Handler(http.server.SimpleHTTPRequestHandler):
    def do_GET(self):
        mode = open(mode_file).read().strip() if os.path.exists(mode_file) else "ok"
        if mode == "forbid":
            return self.send_error(403)
        if mode == "forbid-after-one":
            open(mode_file, "w").write("forbid")
        self.directory = stale if mode == "stale" else root
        return super().do_GET()
    def log_message(self, *args):
        pass
http.server.ThreadingHTTPServer(("127.0.0.1", port), functools.partial(Handler, directory=root)).serve_forever()
EOF
PORT=$(python3 -c 'import socket; s=socket.socket(); s.bind(("127.0.0.1",0)); print(s.getsockname()[1]); s.close()')
python3 "$BOX/server.py" "$LIVE" "$STALE" "$MODE_FILE" "$PORT" &
SERVER_PID=$!
for _ in $(seq 1 50); do curl -s -o /dev/null "http://127.0.0.1:$PORT/" && break; sleep 0.1; done

export ADMIN_ENV_FILE="$BOX/env/.env.box"
export ADMIN_LIVE_DIR="$LIVE"
export ADMIN_NODE_MODULES="$BOX/modules"
export ADMIN_SITE_URL="http://127.0.0.1:$PORT"
export ADMIN_SITE_RESOLVE=""
export ADMIN_BUILD_CMD="bash build.sh"
export ADMIN_CHECK_CMD="bash check.sh"

run() { bash "$WORK/server/services-104/install-admin-portal.sh" "$@"; }
entry() { grep -oE 'assets/index-[A-Za-z0-9_-]+\.js' "$1/index.html" 2>/dev/null | head -1; }
sum() { ( cd "$1" && find . -type f -print0 | sort -z | xargs -0 sha256sum ) | sha256sum | cut -c1-16; }
around() { ls -A "$BOX/site" | sort | tr '\n' ' '; }
commit() { git -C "$WORK" add -A && git -C "$WORK" commit --quiet -m "$1"; }
# The build of what is checked out, made the way the script makes it.
build_here() { ( cd "$WORK/admin-portal" && cp "$ADMIN_ENV_FILE" .env.box && bash build.sh && rm -f .env.box ); }

# What is being served to begin with: the build of the baseline, put there by hand.
build_here && cp -a "$WORK/admin-portal/dist" "$LIVE" && rm -rf "$WORK/admin-portal/dist"
V1_ENTRY=$(entry "$LIVE"); V1_SUM=$(sum "$LIVE")

# --- arguments ------------------------------------------------------------------
expect 'an unknown argument is refused' 2 "unknown argument '--nope'" -- run --nope
expect 'a second argument is refused' 2 'unexpected extra argument' -- run --apply --now
expect '--apply spelt another way is refused' 2 'unknown argument' -- run --APPLY
check 'none of those changed the served build' "$(sum "$LIVE")" "$V1_SUM"
check 'or left anything beside it' "$(around)" 'dist '

# --- report only: the baseline is what is served ---------------------------------
expect 'with nothing new, the report says the baseline rebuilds to the served build' 0 'yes: the baseline rebuilds to exactly the served build' -- run
has 'it names the served entry file' "$OUT" "served from $LIVE: $V1_ENTRY"
has 'and the entry file the baseline rebuilds to' "$OUT" "rebuilds to: $V1_ENTRY"
has 'it says it changed nothing' "$OUT" 'report only - nothing was changed\.' 
expect '--apply with nothing new has nothing to do' 0 'nothing to do - the served build is already this build' -- run --apply
check 'and left nothing beside the served build' "$(around)" 'dist '

# --- a new commit: report only builds, tests and changes nothing ------------------
echo 'entry v2' > "$WORK/admin-portal/pages/index.txt"
commit 'v2'
V2_SHA=$(git -C "$WORK" rev-parse HEAD)
expect 'a report on a new commit builds and tests it' 0 'report only - nothing was changed' -- run
has 'the report says the build differs from what is served' "$OUT" 'it differs from the build being served' 
check 'the served build is untouched' "$(sum "$LIVE")" "$V1_SUM"
check 'nothing is left beside it: no copy, no record, no lock' "$(around)" 'dist '

# --- what is not committed is not installed ---------------------------------------
echo 'entry v2 with an edit nobody committed' > "$WORK/admin-portal/pages/index.txt"
expect 'a report says what is not committed is not in the build' 0 'They are NOT in this build' -- run
expect '--apply refuses a tree with uncommitted changes' 1 'that are not committed' -- run --apply
check 'and installed nothing' "$(sum "$LIVE")" "$V1_SUM"
git -C "$WORK" checkout --quiet -- admin-portal/pages/index.txt

# --- failing checks, a failing build ----------------------------------------------
echo 'echo "1 test failed"; exit 1' > "$WORK/admin-portal/check.sh"; commit 'v2 with failing tests'
expect 'failing tests stop the install' 1 'the tests or the type check failed. Nothing was installed.' -- run --apply
check 'and nothing was installed' "$(sum "$LIVE")" "$V1_SUM"
echo 'exit 0' > "$WORK/admin-portal/check.sh"
cp "$WORK/admin-portal/build.sh" "$BOX/build.sh.good"
echo 'echo "cannot build"; exit 7' > "$WORK/admin-portal/build.sh"; commit 'v2 that does not build'
expect 'a commit that does not build stops the install' 1 'does not build. Nothing was changed.' -- run --apply
check 'and nothing was installed' "$(sum "$LIVE")" "$V1_SUM"
cp "$BOX/build.sh.good" "$WORK/admin-portal/build.sh"; commit 'v2 again'
V2_SHA=$(git -C "$WORK" rev-parse HEAD)

# --- a build made without its environment file ------------------------------------
expect 'no environment file, no build' 1 'no environment file' -- env ADMIN_ENV_FILE="$BOX/env/.env.missing" bash "$WORK/server/services-104/install-admin-portal.sh"
echo 'OTHER=1' > "$BOX/env/.env.empty"
expect 'an environment file with no API address is refused' 1 'does not set VITE_API_BASE_URL' -- env ADMIN_ENV_FILE="$BOX/env/.env.empty" bash "$WORK/server/services-104/install-admin-portal.sh"
cp "$BOX/env/.env.box" "$BOX/env/production.env"
expect 'an environment file whose name gives no build mode is refused' 1 'must be named .env.<mode>' -- env ADMIN_ENV_FILE="$BOX/env/production.env" bash "$WORK/server/services-104/install-admin-portal.sh"

# --- the install -------------------------------------------------------------------
expect '--apply installs the new build' 0 'DONE - the back office is the build of' -- run --apply
APPLY_OUT="$OUT"
V2_ENTRY=$(entry "$LIVE"); V2_SUM=$(sum "$LIVE")
check 'the served entry file changed' "$( [ "$V2_ENTRY" != "$V1_ENTRY" ] && echo changed || echo same )" changed
build_here
check 'what is served is exactly the build of the commit' "$(sum "$LIVE")" "$(sum "$WORK/admin-portal/dist")"
rm -rf "$WORK/admin-portal/dist"
check 'the old entry file is gone from the served directory' "$( [ -e "$LIVE/$V1_ENTRY" ] && echo there || echo gone )" gone
check 'the web server serves the new entry' "$(curl -s "http://127.0.0.1:$PORT/index.html" | grep -oE 'assets/index-[A-Za-z0-9_-]+\.js')" "$V2_ENTRY"
BACKUP=$(ls -d "$LIVE".bak-* 2>/dev/null | head -1)
check 'the build it replaced is kept beside it, with a time stamp' "$(basename "${BACKUP:-none}" | sed -E 's/[0-9]{8}-[0-9]{6}$/STAMP/')" 'dist.bak-STAMP'
check 'and that copy is the old build, whole' "$(sum "$BACKUP")" "$V1_SUM"
check 'the commit it installed from is recorded beside it' "$(sed -n 's/^commit=//p' "$LIVE.installed-from")" "$V2_SHA"
has 'it prints how to back out' "$APPLY_OUT" '^To back out:$' 
check 'every installed file is readable by the web server' "$(find "$LIVE" -type f ! -perm -o=r | wc -l | tr -d ' ')" 0
expect 'installing the same commit again has nothing to do' 0 'nothing to do - the served build is already this build' -- run --apply
check 'and keeps no second copy' "$(ls -d "$LIVE".bak-* | wc -l | tr -d ' ')" 1

# --- the back-out lines it printed really back out ---------------------------------
printf '%s\n' "$APPLY_OUT" | sed -n '/^To back out:/,$p' | sed '1d' | grep -E '^  ' > "$BOX/backout.sh"
bash "$BOX/backout.sh"
check 'the printed back-out puts the old build back' "$(sum "$LIVE")" "$V1_SUM"
check 'and takes the record away, as there was none before' "$( [ -e "$LIVE.installed-from" ] && echo there || echo gone )" gone
sleep 1
expect 'after a back-out the next run finds the baseline served, and installs again' 0 'DONE - the back office is the build of' -- run --apply
check 'the new build is back' "$(sum "$LIVE")" "$V2_SUM"

# --- the next install starts from the build this script installed -------------------
sleep 1
echo 'entry v3' > "$WORK/admin-portal/pages/index.txt"; echo 'a,b,c' > "$WORK/admin-portal/static.csv"
commit 'v3'
expect 'a later run proves the served build against the commit it installed from' 0 'yes: it is the build this script installed from' -- run
expect 'and installs the next one' 0 'DONE - the back office is the build of' -- run --apply
V3_ENTRY=$(entry "$LIVE"); V3_SUM=$(sum "$LIVE")
check 'a file that keeps its name is replaced too' "$(cat "$LIVE/static.csv")" 'a,b,c'
check 'the record moves on' "$(sed -n 's/^commit=//p' "$LIVE.installed-from")" "$(git -C "$WORK" rev-parse HEAD)"

# --- somebody deployed another way --------------------------------------------------
sleep 1
cp -a "$LIVE" "$BOX/v3-kept"
echo '<html><script src="/assets/index-HANDMADE.js"></script></html>' > "$LIVE/index.html"
echo '// by hand' > "$LIVE/assets/index-HANDMADE.js"
HAND_SUM=$(sum "$LIVE")
echo 'entry v4' > "$WORK/admin-portal/pages/index.txt"; commit 'v4'
expect 'a served build nobody can account for stops the install' 1 'the served build is NOT what this repository rebuilds to' -- run --apply
has 'it names what is served' "$OUT" 'served: +assets/index-HANDMADE\.js'
has 'and what the baseline rebuilds to' "$OUT" "rebuilds to: +$V1_ENTRY"
has 'it says somebody has deployed' "$OUT" 'Somebody has deployed something else'
check 'the hand-made build is left exactly as it was' "$(sum "$LIVE")" "$HAND_SUM"
expect 'a report stops the same way' 1 'the served build is NOT what this repository rebuilds to' -- run
check 'and leaves it as it was too' "$(sum "$LIVE")" "$HAND_SUM"
# The hand-made build is taken away again, for the checks that follow.
rm -rf "$LIVE"; cp -a "$BOX/v3-kept" "$LIVE"
check 'the v3 build is served again' "$(sum "$LIVE")" "$V3_SUM"

# --- the site does not serve the new build: the old one comes back by itself ----------
sleep 1
rm -rf "$STALE"; cp -a "$LIVE" "$STALE"
BACKUPS_BEFORE=$(ls -d "$LIVE".bak-* | wc -l | tr -d ' ')
echo stale > "$MODE_FILE"
expect 'a site that still serves the old page puts the previous build back' 1 'the previous one was put back' -- run --apply
check 'the served directory is the previous build again, whole' "$(sum "$LIVE")" "$V3_SUM"
check 'the record still names the build that is served' "$(sed -n 's/^entry=//p' "$LIVE.installed-from")" "$V3_ENTRY"
check 'the copy it took is still there' "$(ls -d "$LIVE".bak-* | wc -l | tr -d ' ')" "$((BACKUPS_BEFORE + 1))"
echo ok > "$MODE_FILE"

# --- a web server that refuses this host's own address ----------------------------------
sleep 1
echo forbid-after-one > "$MODE_FILE"
expect 'a site that answered before and refuses after is not trusted' 1 'the previous one was put back' -- run --apply
check 'and the previous build is served' "$(sum "$LIVE")" "$V3_SUM"
sleep 1
echo forbid > "$MODE_FILE"
expect 'a site that refuses this host before and after is installed by what is on disk' 0 'DONE - the back office is the build of' -- run --apply
has 'and it says the page could not be read from here' "$OUT" 'the page itself cannot be read from here' 
V4_SUM=$(sum "$LIVE")
check 'the new build is on disk' "$( [ "$V4_SUM" != "$V3_SUM" ] && echo new || echo old )" new
echo ok > "$MODE_FILE"

# --- the served build was installed from a commit this checkout does not have -------------
# (Two people, two branches: one installs, the other must merge before installing.)
git -C "$WORK" checkout --quiet -b other-branch "$BASELINE_SHA"
cp "$SCRIPT" "$WORK/server/services-104/install-admin-portal.sh"
echo 'entry from the other branch' > "$WORK/admin-portal/pages/index.txt"; commit 'the other branch'
expect 'a checkout without the installed commit stops, and says which commit to merge' 1 'is not part of' -- run --apply
has 'it names the commit the served build was installed from' "$OUT" "Run this from a checkout that contains $(sed -n 's/^commit=//p' "$LIVE.installed-from" | cut -c1-12)"
check 'and installed nothing' "$(sum "$LIVE")" "$V4_SUM"
git -C "$WORK" merge --quiet --no-edit -X theirs main >/dev/null 2>&1
expect 'once that commit is merged into the checkout, a report goes through' 0 'yes: it is the build this script installed from' -- run
check 'and still changed nothing' "$(sum "$LIVE")" "$V4_SUM"
git -C "$WORK" checkout --quiet main

# --- one install at a time ---------------------------------------------------------------
sleep 1
echo 'entry v5' > "$WORK/admin-portal/pages/index.txt"; commit 'v5'
( exec 9>"$LIVE.install-lock"; flock 9; sleep 4 ) &
HOLDER=$!
sleep 1
expect 'a second install is refused while one is running' 1 'another install of the back office is running' -- run --apply
check 'and changed nothing' "$(sum "$LIVE")" "$V4_SUM"
wait "$HOLDER"
expect 'and goes through once the first has finished' 0 'DONE - the back office is the build of' -- run --apply

# --- a report never writes ----------------------------------------------------------------
sleep 1
echo 'entry v6' > "$WORK/admin-portal/pages/index.txt"; commit 'v6'
BEFORE_AROUND=$(around); BEFORE_SUM=$(sum "$LIVE"); BEFORE_TREE=$(git -C "$WORK" status --porcelain)
expect 'a report after all that still only reports' 0 'report only - nothing was changed' -- run
check 'the served build is as it was' "$(sum "$LIVE")" "$BEFORE_SUM"
check 'nothing was added beside it' "$(around)" "$BEFORE_AROUND"
check 'and the checkout is as it was' "$(git -C "$WORK" status --porcelain)" "$BEFORE_TREE"
check 'the baseline is still the commit that brought the back office in' "$(git -C "$WORK" rev-list --reverse HEAD -- admin-portal | head -1)" "$BASELINE_SHA"

echo "$passed passed, $failed failed"
[ "$failed" = 0 ]
