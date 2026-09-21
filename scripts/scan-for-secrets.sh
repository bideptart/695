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
# Added 21 Sep 2026 after the internal-secret incident and audit D-A4.
# BASIC     the other half of `Authorization:`; the bearer pattern missed it.
# CONN      a connection string carrying a password. This is what the scan did
#           NOT flag in kamailio.cfg, which an outside pattern found instead.
# FALLBACK  `process.env.X || "<long literal>"`. A compiled-in fallback is how a
#           live internal secret reached committed replicas of a service bundle:
#           it is a credential that works even when the environment is empty.
BASIC_PATTERN="Ba""sic [A-Za-z0-9+/=]{16,}"
CONN_PATTERN="(mysql|mongodb(\+srv)?|postgres(ql)?|redis|amqp|mssql)://[A-Za-z0-9_.-]+:[^@/\"'[:space:]]{3,}@"
# A filesystem path, a git SHA or a uuid after `||` is not a credential, and a
# pattern that cannot tell them apart produces a list nobody reads. The first
# character is required NOT to be `/` or `.`, and the value must contain at
# least one character that a 40-hex SHA or a uuid does not.
FALLBACK_PATTERN="(process\.env\.[A-Za-z_][A-Za-z0-9_]*|getenv\([\"'][A-Za-z_][A-Za-z0-9_]*[\"']\))[[:space:]]*(\|\||\?\?)[[:space:]]*[\"'][A-Za-z0-9+_=][A-Za-z0-9+/=_.-]{23,}[\"']"
# A compiled-in JWT. The env-fallback pattern above is line-based and CANNOT
# see `process.env.X ||` followed by a newline and then the literal, which is
# exactly how the internal service secret sat in socket-api's bundle. This one
# matches the token itself, wherever it is.
JWT_PATTERN="ey""J[A-Za-z0-9_-]{8,}\.ey""J[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{10,}"

NAMES=('private key' 'bearer token' 'cloud key' 'basic auth token' 'connection string with a password' 'env fallback literal' 'compiled-in JWT')
PATTERNS=("$KEY_PATTERN" "$BEARER_PATTERN" "$CLOUD_PATTERN" "$BASIC_PATTERN" "$CONN_PATTERN" "$FALLBACK_PATTERN" "$JWT_PATTERN")

status=0

# --- the control, before anything else ---
control="$(mktemp)"
{
  printf -- '-----%s RSA PRIVATE KEY-----\n' "$B"
  printf 'Authorization: %s abcdefghijklmnopqrstuvwxyz0123456789ABCD\n' "Bea""rer"
  printf 'aws_secret_access_key = "%s"\n' "wJalrXUtnFEMIK7MDENGbPxRfiCYEXAMPLEKEY"
  printf 'Authorization: %s YWJjZGVmZ2hpamtsbW5vcHFy\n' "Ba""sic"
  printf '#!trydef DBURL "mysql://someuser:somepassword@localhost/somedb"\n'
  printf 'const s = process.env.SOME_SECRET || "%s";\n' "0123456789abcdef0123456789abcdefAAAA"
  printf 'const t = "%s.%s.%s";\n' "ey""JhbGciOiJIUzI1NiJ9" "ey""JzdWIiOiJjb250cm9sIn0" "ZmFrZXNpZ25hdHVyZXZhbHVl"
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
  done < <(git grep -nE "${PATTERNS[$i]}" -- . ':(exclude)tests/fixtures' ':(exclude)scripts/scan-for-secrets.sh' ':(exclude).github/secret-scan-allowlist.txt' || true)
  if [ "$found" = 1 ]; then status=1; else echo "   none new: ${NAMES[$i]}"; fi
done

# ---------------------------------------------------------------------------
# THE REPLICA TREES, SWEPT ON THEIR OWN.
#
# 21 Sep 2026: a live internal service secret was found inside committed
# replicas of a service bundle — not written by anyone here, compiled into the
# bytes that were copied off the host. The whole-tree sweep above covers these
# paths, but they get their own section for two reasons: the result is reported
# separately so a zero over them is visible rather than implied, and the sweep
# runs from a PATTERN FILE with a planted fixture beside the real directories,
# because an inline double-quoted ERE was once mangled by the shell and
# returned a zero that meant nothing.
echo "== replica trees (live-bytes and rescued dist), swept with a planted control =="
REPLICA_DIRS=()
while IFS= read -r d; do REPLICA_DIRS+=("$d"); done < <(
  find . -type d \( -name 'live-bytes*' -o -name 'live-bytes-181' -o -name 'rescued-dist-only-source' \) \
    -not -path './node_modules/*' -not -path './.git/*' | sort
)
if [ "${#REPLICA_DIRS[@]}" -eq 0 ]; then
  echo "   REFUSED: no replica trees found, so this section's zero would mean nothing." >&2
  status=1
else
  patfile="$(mktemp)"; plantdir="$(mktemp -d)"
  [ -n "${plantdir:-}" ] && [ -d "${plantdir:-}" ] || { echo "REFUSED: mktemp -d produced no directory." >&2; exit 2; }
  for p in "${PATTERNS[@]}"; do printf '%s\n' "$p"; done > "$patfile"
  {
    printf -- '-----%s RSA PRIVATE KEY-----\n' "$B"
    printf 'Authorization: %s abcdefghijklmnopqrstuvwxyz0123456789ABCD\n' "Bea""rer"
    printf 'aws_secret_access_key = "%s"\n' "wJalrXUtnFEMIK7MDENGbPxRfiCYEXAMPLEKEY"
    printf 'Authorization: %s YWJjZGVmZ2hpamtsbW5vcHFy\n' "Ba""sic"
    printf 'DBURL "mongodb://someuser:somepassword@localhost/somedb"\n'
    printf 'const s = process.env.SOME_SECRET || "%s";\n' "0123456789abcdef0123456789abcdefAAAA"
    printf 'const t = "%s.%s.%s";\n' "ey""JhbGciOiJIUzI1NiJ9" "ey""JzdWIiOiJjb250cm9sIn0" "ZmFrZXNpZ25hdHVyZXZhbHVl"
  } > "$plantdir/planted-fixture.js"
  planted="$(grep -rIlEf "$patfile" "$plantdir" 2>/dev/null | wc -l)"
  if [ "$planted" -lt 1 ]; then
    echo "   CONTROL FAILED: the pattern file finds nothing in a file that carries all seven shapes." >&2
    status=1
  else
    echo "   ok: the pattern file finds all seven shapes in a planted fixture"
    echo "   directories swept: ${#REPLICA_DIRS[@]}"
    hits="$(grep -rInEf "$patfile" "${REPLICA_DIRS[@]}" 2>/dev/null || true)"
    found=0
    while IFS= read -r line; do
      [ -n "$line" ] || continue
      path="${line%%:*}"; path="${path#./}"
      if allowed "$path"; then
        echo "   ALLOWLISTED (still OPEN): ${line:0:160}"
      else
        echo "   IN A REPLICA: ${line:0:160}"
        found=1
      fi
    done <<< "$hits"
    if [ "$found" = 1 ]; then status=1; else echo "   none new in any replica tree"; fi
  fi
  rm -f "$patfile"; rm -rf "$plantdir"
fi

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
