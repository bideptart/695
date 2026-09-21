#!/usr/bin/env bash
#
# Refuse a committed secret. Run by CI, and runnable by hand:
#
#   bash scripts/scan-for-secrets.sh              # the whole tree
#   bash scripts/scan-for-secrets.sh --diff FILE  # only lines a diff ADDS
#
# THE CONTROL. A zero from a search proves nothing until the same search finds
# something it is known to match. So this plants one of each into a temporary
# file first and fails loudly if any pattern cannot find its own plant. A scan
# that cannot find a planted key is not a clean repository.
#
# The patterns are assembled from pieces at runtime, so this file does not
# match itself and does not have to be excluded from its own scan.
#
# The allowlist is .github/secret-scan-allowlist.txt. A path on it is an OPEN
# item, not a fixed one; every run prints it.
set -uo pipefail

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
ALLOWLIST="$HERE/.github/secret-scan-allowlist.txt"

B="BEG""IN"
KEY_PATTERN="$B (RSA|OPENSSH|DSA|EC|PGP) PRIVATE KEY"
BEARER_PATTERN="Bea""rer [A-Za-z0-9_+/=.-]{20,}"
CLOUD_PATTERN="(aws_secret_access_key[[:space:]]*=[[:space:]]*[\"'][A-Za-z0-9/+=]{20,}|AK""IA[0-9A-Z]{16})"

NAMES=('private key' 'bearer token' 'cloud key')
PATTERNS=("$KEY_PATTERN" "$BEARER_PATTERN" "$CLOUD_PATTERN")

status=0

# --- the control, before anything else ---
control="$(mktemp)"
{
  printf -- '-----%s RSA PRIVATE KEY-----\n' "$B"
  printf 'Authorization: %s abcdefghijklmnopqrstuvwxyz0123456789ABCD\n' "Bea""rer"
  printf 'aws_secret_access_key = "%s"\n' "wJalrXUtnFEMIK7MDENGbPxRfiCYEXAMPLEKEY"
} > "$control"
echo "== control =="
for i in "${!PATTERNS[@]}"; do
  if grep -qE "${PATTERNS[$i]}" "$control"; then
    echo "   ok: the ${NAMES[$i]} search finds a planted one"
  else
    echo "   CONTROL FAILED: the ${NAMES[$i]} search cannot find a planted one, so its zero means nothing." >&2
    status=1
  fi
done
rm -f "$control"
[ $status = 0 ] || exit 1

allowed() {  # allowed <path>
  [ -f "$ALLOWLIST" ] || return 1
  while read -r prefix _rest; do
    case "$prefix" in ''|'#'*) continue ;; esac
    case "$1" in "$prefix"*) return 0 ;; esac
  done < "$ALLOWLIST"
  return 1
}

if [ "${1:-}" = "--diff" ]; then
  DIFF="${2:?usage: scan-for-secrets.sh --diff FILE}"
  echo "== lines this change ADDS =="
  for i in "${!PATTERNS[@]}"; do
    hits="$(grep -nE "^\+.*${PATTERNS[$i]}" "$DIFF" || true)"
    if [ -n "$hits" ]; then
      echo "   this change adds a ${NAMES[$i]}:"
      printf '%s\n' "$hits" | sed 's/^/     /'
      status=1
    else
      echo "   none: ${NAMES[$i]}"
    fi
  done
  exit $status
fi

cd "$HERE" || exit 2

echo "== the whole tree =="
for i in "${!PATTERNS[@]}"; do
  found=0
  while IFS= read -r line; do
    [ -n "$line" ] || continue
    path="${line%%:*}"
    if allowed "$path"; then
      echo "   ALLOWLISTED (still OPEN): $line"
    else
      echo "   ${NAMES[$i]}: $line"
      found=1
    fi
  done < <(git grep -nE "${PATTERNS[$i]}" -- . ':(exclude)tests/fixtures' ':(exclude)scripts/scan-for-secrets.sh' || true)
  if [ "$found" = 1 ]; then status=1; else echo "   none new: ${NAMES[$i]}"; fi
done

echo "== files that must never be committed =="
refuse_files() {  # refuse_files <what> <regex>
  local hits
  hits="$(git ls-files | grep -E "$2" || true)"
  if [ -n "$hits" ]; then
    echo "   $1:"; printf '%s\n' "$hits" | sed 's/^/     /'; status=1
  else
    echo "   none: $1"
  fi
}
refuse_files '.env files'            '(^|/)\.env($|\.)'
refuse_files 'private key files'     '\.(pem|p12|pfx|key)$'
refuse_files 'build artefacts'       '/(web-dist|web-backup[^/]*|preimages)/'
refuse_files 'macOS resource forks'  '(^|/)\._'

exit $status
