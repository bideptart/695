#!/usr/bin/env bash
#
# A small self-test for scripts/fax-handover/fax-files.sh.
#
#   bash scripts/fax-handover/fax-files.test.sh
#
# It reads the repository and writes only into a temporary directory of its
# own, which it removes. Ends "N passed, M failed" and exits non-zero on a
# failure.

set -uo pipefail

HERE="$(cd "$(dirname "$0")" && pwd)"
SCRIPT="$HERE/fax-files.sh"
TOP="$(git -C "$HERE" rev-parse --show-toplevel)"
WORK="$(mktemp -d)"
trap 'rm -rf "$WORK"' EXIT

PASSED=0
FAILED=0
ok()   { PASSED=$((PASSED + 1)); printf 'ok   %s\n' "$1"; }
fail() { FAILED=$((FAILED + 1)); printf 'FAIL %s\n' "$1"; [ -n "${2:-}" ] && printf '     %s\n' "$2"; }

# expect_exit <code> <what> -- command...
expect_exit() {
  local want="$1" what="$2"; shift 3
  "$@" >"$WORK/out" 2>"$WORK/err"
  local got=$?
  if [ "$got" -eq "$want" ]; then ok "$what (exit $got)"; else fail "$what" "exit $got, wanted $want: $(head -c 300 "$WORK/err")"; fi
}

STATUS_BEFORE="$(git -C "$TOP" status --porcelain)"

# ---- arguments -------------------------------------------------------------
expect_exit 0 "--help is answered"                      -- bash "$SCRIPT" --help
grep -q -- '--patch <base>' "$WORK/out" && ok "--help names --patch" || fail "--help names --patch"
expect_exit 2 "an unknown argument is refused"          -- bash "$SCRIPT" --frobnicate
expect_exit 2 "a bare word is refused"                  -- bash "$SCRIPT" origin/develop
expect_exit 2 "--patch with no base is refused"         -- bash "$SCRIPT" --patch
expect_exit 2 "--patch followed by a flag is refused"   -- bash "$SCRIPT" --patch --no-shared
expect_exit 2 "--patch given twice is refused"          -- bash "$SCRIPT" --patch HEAD --patch HEAD
expect_exit 2 "--output without --patch is refused"    -- bash "$SCRIPT" --output "$WORK/x.patch"
expect_exit 2 "--output with no file is refused"        -- bash "$SCRIPT" --patch HEAD --output
expect_exit 2 "--no-shared given twice is refused"      -- bash "$SCRIPT" --no-shared --no-shared
expect_exit 1 "a base that is not a commit is refused"  -- bash "$SCRIPT" --patch no-such-commit-zz9
grep -q 'is not a commit' "$WORK/err" && ok "it says the base is not a commit" || fail "it says the base is not a commit"
expect_exit 1 "outside a repository it stops"           -- env -C "$WORK" bash "$SCRIPT"

# ---- the manifest ----------------------------------------------------------
expect_exit 0 "the manifest is printed"                 -- bash "$SCRIPT"
cp "$WORK/out" "$WORK/manifest"
for path in \
  docs/FAX-LICENCE-MODEL.md \
  src/lib/fax-licence.ts \
  src/pages/inbox/send-fax-modal/index.tsx \
  e2e/14-add-a-fax-line.spec.ts \
  server/services-104/sms-api-fax/src/repositories/FaxRepository.ts \
  server/services-104/numbers-round-3/patch_dist.py \
  server/services-104/fax-licence/faxLicenceStore.js \
  server/services-104/set-fax-licence-config.sh \
  admin-portal/src/components/FaxLines/index.tsx; do
  if grep -q -x -F "$path" "$WORK/manifest"; then ok "lists $path"; else fail "lists $path"; fi
done
if grep -q -P '^src/services/api/routes\.tsx\t[1-9][0-9]*$' "$WORK/manifest"; then
  ok "lists the shared api routes file with its count of fax lines"
else
  fail "lists the shared api routes file with its count of fax lines"
fi
dupes="$(grep -v -e '^#' -e '^==' -e '^$' -e '^(none)$' "$WORK/manifest" | cut -f1 | sort | uniq -d)"
[ -z "$dupes" ] && ok "no file is listed twice" || fail "no file is listed twice" "$dupes"
shared_fax_named="$(awk '/^== .*shared/{s=1;next} /^==/{s=0} s' "$WORK/manifest" | cut -f1 | grep -i -E '(^|/)[^/]*fax[^/]*(/|$)' || true)"
[ -z "$shared_fax_named" ] && ok "no fax-named file is filed as shared" || fail "no fax-named file is filed as shared" "$shared_fax_named"
missing="$(grep -v -e '^#' -e '^==' -e '^$' -e '^(none)$' "$WORK/manifest" | cut -f1 | while read -r p; do git -C "$TOP" cat-file -e "HEAD:$p" </dev/null 2>/dev/null || echo "$p"; done)"
[ -z "$missing" ] && ok "every listed file exists at HEAD" || fail "every listed file exists at HEAD" "$missing"

expect_exit 0 "the manifest from a subdirectory"        -- env -C "$TOP/admin-portal/src" bash "$SCRIPT"
cmp -s "$WORK/out" "$WORK/manifest" && ok "is the same from a subdirectory" || fail "is the same from a subdirectory"

expect_exit 0 "--no-shared is printed"                  -- bash "$SCRIPT" --no-shared
if grep -q 'shared' "$WORK/out" || grep -q '^src/services/api/routes.tsx' "$WORK/out"; then
  fail "--no-shared leaves the shared files out"
else
  ok "--no-shared leaves the shared files out"
fi

# ---- the patch -------------------------------------------------------------
expect_exit 0 "--patch HEAD runs"                       -- bash "$SCRIPT" --patch HEAD
[ ! -s "$WORK/out" ] && ok "--patch HEAD is empty" || fail "--patch HEAD is empty"

# A base some way back on the first-parent line, so the patch has something in it.
BASE="$(git -C "$TOP" rev-list --first-parent --max-count=40 HEAD | tail -1)"
expect_exit 0 "--patch <base> runs"                     -- bash "$SCRIPT" --patch "$BASE"
cp "$WORK/out" "$WORK/full.patch"
if [ ! -s "$WORK/full.patch" ]; then
  ok "nothing of fax changed since $BASE, so the patch checks below have nothing to read"
else
  grep -v -e '^#' -e '^==' -e '^$' -e '^(none)$' "$WORK/manifest" | cut -f1 | sort -u >"$WORK/manifest.paths"
  grep '^diff --git ' "$WORK/full.patch" | sed 's|^diff --git a/\(.*\) b/.*$|\1|' | sort -u >"$WORK/patch.paths"
  outside=""
  while IFS= read -r p; do
    # A file deleted since the base is not at HEAD, so not in the manifest: it must be fax-named.
    printf '%s\n' "$p" | grep -q -i 'fax' && continue
    # A shared file whose fax part was taken out since the base: it mentioned fax there.
    git -C "$TOP" grep -q -I -i -E '(^|[^a-z])fax' "$BASE" -- "$p" </dev/null 2>/dev/null && continue
    outside="$outside $p"
  done < <(comm -23 "$WORK/patch.paths" "$WORK/manifest.paths")
  [ -z "$outside" ] && ok "the patch touches only manifest paths" || fail "the patch touches only manifest paths" "$outside"
  # It applies to the base: checked against a scratch index of the base, the repository's own index untouched.
  if GIT_INDEX_FILE="$WORK/index" git -C "$TOP" read-tree "$BASE" \
     && GIT_INDEX_FILE="$WORK/index" git -C "$TOP" apply --cached --check "$WORK/full.patch" 2>"$WORK/err"; then
    ok "the patch applies cleanly to $(git -C "$TOP" rev-parse --short "$BASE")"
  else
    fail "the patch applies cleanly to the base" "$(head -c 300 "$WORK/err")"
  fi
fi

expect_exit 0 "--patch <base> --no-shared runs"         -- bash "$SCRIPT" --patch "$BASE" --no-shared
if grep -q '^diff --git a/src/services/api/routes.tsx ' "$WORK/out"; then
  fail "--no-shared keeps the shared files out of the patch"
else
  ok "--no-shared keeps the shared files out of the patch"
fi

expect_exit 0 "--output writes the patch"               -- bash "$SCRIPT" --patch "$BASE" --output "$WORK/written.patch"
cmp -s "$WORK/written.patch" "$WORK/full.patch" && ok "the file is the same patch as stdout" || fail "the file is the same patch as stdout"
expect_exit 1 "--output never overwrites a file"        -- bash "$SCRIPT" --patch "$BASE" --output "$WORK/written.patch"
cmp -s "$WORK/written.patch" "$WORK/full.patch" && ok "the existing file is left as it was" || fail "the existing file is left as it was"
leftovers="$(find "$WORK" -name '*.partial.*')"
[ -z "$leftovers" ] && ok "no half-written file is left behind" || fail "no half-written file is left behind" "$leftovers"

# ---- read-only -------------------------------------------------------------
[ "$(git -C "$TOP" status --porcelain)" = "$STATUS_BEFORE" ] && ok "the repository is unchanged" || fail "the repository is unchanged"

printf '\n%d passed, %d failed\n' "$PASSED" "$FAILED"
[ "$FAILED" -eq 0 ]
