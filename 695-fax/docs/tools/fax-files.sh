#!/usr/bin/env bash
#
# The fax build's files, grouped by layer - for a developer who is bringing fax
# into another project (docs/FAX-HANDOVER.md).
#
#   bash scripts/fax-handover/fax-files.sh                       # print the manifest
#   bash scripts/fax-handover/fax-files.sh --no-shared           # only the files that are fax and nothing else
#   bash scripts/fax-handover/fax-files.sh --patch <base>        # the fax diff from <base> to HEAD, on stdout
#   bash scripts/fax-handover/fax-files.sh --patch <base> --output <file>
#                                                               # the same, written to <file> (never overwritten)
#
# What it reads is the commit HEAD points at - never the working tree - so the
# manifest and the patch describe the same thing. It changes nothing in the
# repository: it only runs `git ls-tree`, `git grep` and `git diff`. It works
# from any directory inside the repository.
#
# Two kinds of entry:
#   fax-only   a file that is fax and nothing else, found by its path (a path
#              pattern, so a fax file deleted since <base> is in the patch too);
#   shared     a file that also holds code that is not fax (routes, the api
#              client, the sidebar, add-ons, billing, numbers ...), found by a
#              grep for "fax" in it at HEAD or at <base>. Its whole diff is in
#              the patch, non-fax lines included; --no-shared leaves it out.
#              The listing prints how many of its lines mention fax.
#
# Exit status: 0 done, 2 wrong arguments, 1 anything else (not a git
# repository, <base> is not a commit, the output file exists, git failed).

set -euo pipefail

usage() {
  sed -n '3,25p' "$0" | sed 's/^# \{0,1\}//'
}

die() {
  printf 'fax-files.sh: %s\n' "$1" >&2
  exit "${2:-1}"
}

BASE=""
OUTPUT=""
NO_SHARED=0
HAVE_PATCH=0
HAVE_OUTPUT=0

while [ "$#" -gt 0 ]; do
  case "$1" in
    -h|--help)
      usage
      exit 0
      ;;
    --patch)
      [ "$HAVE_PATCH" -eq 0 ] || die "--patch was given twice" 2
      [ "$#" -ge 2 ] || die "--patch needs a base commit, e.g. --patch origin/develop" 2
      case "$2" in -*|'') die "--patch needs a base commit, not '$2'" 2 ;; esac
      BASE="$2"
      HAVE_PATCH=1
      shift 2
      ;;
    --output)
      [ "$HAVE_OUTPUT" -eq 0 ] || die "--output was given twice" 2
      [ "$#" -ge 2 ] || die "--output needs a file name" 2
      case "$2" in -*|'') die "--output needs a file name, not '$2'" 2 ;; esac
      OUTPUT="$2"
      HAVE_OUTPUT=1
      shift 2
      ;;
    --no-shared)
      [ "$NO_SHARED" -eq 0 ] || die "--no-shared was given twice" 2
      NO_SHARED=1
      shift
      ;;
    *)
      die "unknown argument '$1' (try --help)" 2
      ;;
  esac
done

if [ "$HAVE_OUTPUT" -eq 1 ] && [ "$HAVE_PATCH" -eq 0 ]; then
  die "--output is only for --patch" 2
fi

TOP="$(git rev-parse --show-toplevel 2>/dev/null)" || die "not inside a git repository"
cd "$TOP"
git rev-parse --verify --quiet 'HEAD^{commit}' >/dev/null || die "this repository has no commit at HEAD"

if [ "$HAVE_PATCH" -eq 1 ]; then
  git rev-parse --verify --quiet "${BASE}^{commit}" >/dev/null || die "'$BASE' is not a commit in this repository"
  if [ -n "$OUTPUT" ] && [ -e "$OUTPUT" ]; then
    die "'$OUTPUT' already exists; it is not overwritten - name a new file"
  fi
fi

# ---------------------------------------------------------------------------
# The groups. Each is "title|pathspec pathspec ...". Pathspecs are git's, with
# glob and case-insensitive magic, relative to the repository's top.
# ---------------------------------------------------------------------------
G=':(glob,icase)'
SV='server/services-104'

FAX_GROUPS=(
  "Docs|${G}docs/FAX-*.md ${G}docs/TESTING-695.md ${G}docs/BACK-OFFICE-PLANS.md"
  "Tenant portal: fax-only source|${G}src/**/*fax* ${G}src/**/*fax*/** ${G}src/lib/pdf-page-count.ts ${G}scripts/fax-test-run/**"
  "Tenant portal: fax-only tests|${G}e2e/**/*fax* ${G}tests/**/*fax* ${G}tests/pdf-page-count*"
  "sms-api: the fax module and its installer|${G}${SV}/sms-api-fax/** ${G}${SV}/install-sms-api-fax.sh"
  "default-api: dist patches, their helpers and tests|${G}${SV}/fax-purchase-rules/** ${G}${SV}/apply-fax-purchase-rules.sh ${G}${SV}/fax-settlement/** ${G}${SV}/apply-fax-settlement.sh ${G}${SV}/fax-licence/** ${G}${SV}/apply-fax-licence.sh ${G}${SV}/numbers-round-3/** ${G}${SV}/apply-numbers-round-3.sh ${G}${SV}/plan-wiring/** ${G}${SV}/number-ageing/** ${G}${SV}/apply-number-ageing.sh ${G}${SV}/log-redaction/** ${G}${SV}/apply-log-redaction.sh ${G}${SV}/back-office-api/** ${G}${SV}/apply-back-office-api.sh ${G}${SV}/back-office-api-2/** ${G}${SV}/apply-back-office-api-2.sh ${G}${SV}/plan-id-fix/** ${G}${SV}/apply-plan-id-fix.sh ${G}${SV}/apply-sms-internal-auth.sh"
  "Foundations: earlier patches fax stands on (copied from main)|${G}backend-patches/fax-hardening/** ${G}backend-patches/addon-catalogue/**"
  "Operations: one-off scripts and log rotation|${G}${SV}/backfill-fax-licences.sh ${G}${SV}/set-fax-licence-config.sh ${G}${SV}/set-telnyx-fax-connection.sh ${G}${SV}/adopt-fax-number.sh ${G}${SV}/retire-released-stock.sh ${G}${SV}/fix-sms-api-mysql.sh ${G}${SV}/install-log-rotation.sh ${G}${SV}/log-rotation/**"
  "Back office (admin-portal): fax-only files and its installer|${G}admin-portal/**/*fax* ${G}admin-portal/**/*fax*/** ${G}admin-portal/**/FaxLines/** ${G}${SV}/install-admin-portal.sh"
  "Handover tooling|${G}scripts/fax-handover/**"
)

# Shared files: code that mentions fax, outside every group above.
SHARED_PORTAL=(
  "Tenant portal: shared source with fax parts|src/"
  "Tenant portal: shared tests and test tooling with fax parts|e2e/ tests/ scripts/"
  "Back office (admin-portal): shared files with fax parts|admin-portal/"
)
CODE_EXT=( '*.ts' '*.tsx' '*.js' '*.jsx' '*.mjs' '*.cjs' '*.css' '*.scss' )
FAX_WORD='(^|[^a-z])fax'

# Every file a group's pathspecs match at one commit. (`git ls-tree` does not
# take pathspec magic; a diff from the empty tree lists the same files and does.)
EMPTY_TREE="$(git hash-object -t tree /dev/null)"
group_files() { # $1 = rev, rest = pathspecs
  local rev="$1"; shift
  git diff --name-only --no-renames --no-ext-diff "$EMPTY_TREE" "$rev" -- "$@"
}

ALL_FAX_ONLY_SPECS=()
for entry in "${FAX_GROUPS[@]}"; do
  read -r -a specs <<<"${entry#*|}"
  ALL_FAX_ONLY_SPECS+=("${specs[@]}")
done

# The files that mention fax under <dirs>, at <rev>, that no group already
# holds. (The groups' files are taken out here rather than with git's
# `exclude` magic, which does not combine reliably with `glob` when git grep
# reads a commit.)
shared_files() { # $1 = rev, rest = directories
  local rev="$1"; shift
  local pathspecs=() dir ext
  for dir in "$@"; do
    for ext in "${CODE_EXT[@]}"; do
      pathspecs+=(":(glob)${dir}**/${ext}")
    done
  done
  local grouped mentioned
  grouped="$(group_files "$rev" "${ALL_FAX_ONLY_SPECS[@]}")"
  # git grep exits 1 when nothing matches; that is an empty answer, not a failure.
  mentioned="$({ git grep -l -I -i -E "$FAX_WORD" "$rev" -- "${pathspecs[@]}" || [ "$?" -eq 1 ]; } | sed "s|^${rev}:||")"
  [ -n "$mentioned" ] || return 0
  if [ -z "$grouped" ]; then
    printf '%s\n' "$mentioned"
  else
    printf '%s\n' "$mentioned" | grep -v -x -F -f <(printf '%s\n' "$grouped") || [ "$?" -eq 1 ]
  fi
}

count_fax_lines() { # $1 = path at HEAD
  { git grep -c -I -i -E "$FAX_WORD" HEAD -- "$1" || [ "$?" -eq 1 ]; } | sed 's|.*:||'
}

if [ "$HAVE_PATCH" -eq 0 ]; then
  printf '# The fax build at %s (%s), grouped by layer. docs/FAX-HANDOVER.md explains each file.\n' \
    "$(git rev-parse --short HEAD)" "$(git rev-parse --abbrev-ref HEAD)"
  for entry in "${FAX_GROUPS[@]}"; do
    title="${entry%%|*}"
    read -r -a specs <<<"${entry#*|}"
    printf '\n== %s\n' "$title"
    files="$(group_files HEAD "${specs[@]}")"
    if [ -n "$files" ]; then printf '%s\n' "$files"; else printf '(none)\n'; fi
  done
  if [ "$NO_SHARED" -eq 0 ]; then
    for entry in "${SHARED_PORTAL[@]}"; do
      title="${entry%%|*}"
      read -r -a dirs <<<"${entry#*|}"
      printf '\n== %s (path, then the number of its lines that mention fax)\n' "$title"
      files="$(shared_files HEAD "${dirs[@]}")"
      if [ -z "$files" ]; then printf '(none)\n'; continue; fi
      while IFS= read -r path; do
        printf '%s\t%s\n' "$path" "$(count_fax_lines "$path")"
      done <<<"$files"
    done
  fi
  exit 0
fi

# ---------------------------------------------------------------------------
# --patch: the diff from <base> to HEAD of exactly the manifest's paths.
# ---------------------------------------------------------------------------
PATHS=("${ALL_FAX_ONLY_SPECS[@]}")
if [ "$NO_SHARED" -eq 0 ]; then
  for entry in "${SHARED_PORTAL[@]}"; do
    read -r -a dirs <<<"${entry#*|}"
    # A file that mentions fax at HEAD, or did at <base> (its fax part may
    # have been taken out since).
    at_head="$(shared_files HEAD "${dirs[@]}")"
    at_base="$(shared_files "$BASE" "${dirs[@]}")"
    while IFS= read -r path; do
      [ -n "$path" ] && PATHS+=(":(literal)${path}")
    done <<<"$(printf '%s\n%s\n' "$at_head" "$at_base" | sort -u)"
  done
fi

if [ -n "$OUTPUT" ]; then
  # Written to a new file beside, then moved into place, so a failure leaves nothing half-written.
  tmp="$(mktemp "${OUTPUT}.partial.XXXXXX")" || die "cannot write next to '$OUTPUT'"
  trap 'rm -f "$tmp"' EXIT
  git diff --binary --no-color --no-ext-diff "$BASE" HEAD -- "${PATHS[@]}" >"$tmp"
  [ -e "$OUTPUT" ] && die "'$OUTPUT' appeared while this was running; it is not overwritten"
  mv "$tmp" "$OUTPUT"
  trap - EXIT
  printf 'fax-files.sh: wrote %s (%s files changed, from %s to %s)\n' "$OUTPUT" \
    "$(grep -c '^diff --git ' "$OUTPUT" || true)" "$(git rev-parse --short "$BASE")" "$(git rev-parse --short HEAD)" >&2
else
  git diff --binary --no-color --no-ext-diff "$BASE" HEAD -- "${PATHS[@]}"
fi
