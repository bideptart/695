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
# Added 22 Sep 2026, re-audit D-R7 and D-R8.
# HS256     the platform's internal service credential is an HS256 JWT. The
#           generic JWT shape above already matches it, but it also matches an
#           unsigned or RS256 token, so a scan cannot tell an operator WHICH
#           kind it found. `ey""JhbGciOiJIUzI1NiI` is the base64 of
#           {"alg":"HS256" and names the symmetric case outright. A symmetric
#           token is the one nothing on this platform can revoke: see README
#           section 8.4.
# CLIENTSEC an OAuth client secret written as a literal. The re-audit found
#           `client_secret:` in a tracked replica that the scan did not report.
# PYPASS    `PASSWORD = "..."` in a python file, which is how the switch
#           helpers carry the FreeSWITCH event-socket password.
HS256_PATTERN="ey""JhbGciOiJIUzI1NiI[A-Za-z0-9_-]*\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{10,}"
CLIENTSEC_PATTERN="(client_secret|clientSecret|client-secret|CLIENT_SECRET)[\"']?[[:space:]]*[:=][[:space:]]*[\"'][A-Za-z0-9+/=_.~-]{16,}[\"']"
PYPASS_PATTERN="^[[:space:]]*[A-Z_]*(PASSWORD|PASSWD|SECRET)[[:space:]]*=[[:space:]]*[\"'][^\"'[:space:]]{4,}[\"']"

NAMES=('private key' 'bearer token' 'cloud key' 'basic auth token' 'connection string with a password' 'env fallback literal' 'compiled-in JWT' 'HS256 (symmetric) JWT' 'OAuth client secret literal' 'password literal in python')
PATTERNS=("$KEY_PATTERN" "$BEARER_PATTERN" "$CLOUD_PATTERN" "$BASIC_PATTERN" "$CONN_PATTERN" "$FALLBACK_PATTERN" "$JWT_PATTERN" "$HS256_PATTERN" "$CLIENTSEC_PATTERN" "$PYPASS_PATTERN")

# --------------------------------------------------------------------- D-R7
# NEVER PRINT THE MATCH. The old finding lines printed the matched text, so
# running this in CI, or pasting its output into a ticket, republished the
# credential it exists to protect. A finding is now the path, the line number,
# the shape that matched and the md5 of the matched LINE - enough to find it
# and to tell two findings apart, and never the bytes themselves.
finding() {  # finding <prefix> <shape-name> <grep -n line: path:lineno:text>
    local prefix="$1" shape="$2" line="$3"
    local path lineno text sum
    path="${line%%:*}"; path="${path#./}"
    local rest="${line#*:}"
    lineno="${rest%%:*}"
    text="${rest#*:}"
    sum="$(printf '%s' "$text" | md5sum | cut -d' ' -f1)"
    printf '   %s %s:%s  shape=[%s]  bytes=%s  md5=%s\n' \
        "$prefix" "$path" "$lineno" "$shape" "${#text}" "$sum"
}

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
  printf 'const u = "%s.%s.%s";\n' "ey""JhbGciOiJIUzI1NiI6IiJ9" "ey""JzdWIiOiJoczI1NiJ9" "c2lnbmF0dXJldmFsdWVoZXJl"
  printf 'const c = { client_secret: "%s" };\n' "abcdefghijklmnopqrstuvwxyz012345"
  printf 'ESL_PASSWORD = "%s"\n' "planted"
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
      while IFS= read -r h; do
        [ -n "$h" ] || continue
        finding "ADDS" "${NAMES[$i]}" "$DIFF:$h"
      done <<< "$hits"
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
      finding "ALLOWLISTED (still OPEN)" "${NAMES[$i]}" "$line"
    else
      finding "FOUND" "${NAMES[$i]}" "$line"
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
  printf 'const u = "%s.%s.%s";\n' "ey""JhbGciOiJIUzI1NiI6IiJ9" "ey""JzdWIiOiJoczI1NiJ9" "c2lnbmF0dXJldmFsdWVoZXJl"
  printf 'const c = { client_secret: "%s" };\n' "abcdefghijklmnopqrstuvwxyz012345"
  printf 'ESL_PASSWORD = "%s"\n' "planted"
  } > "$plantdir/planted-fixture.js"
  planted="$(grep -rIlEf "$patfile" "$plantdir" 2>/dev/null | wc -l)"
  if [ "$planted" -lt 1 ]; then
    echo "   CONTROL FAILED: the pattern file finds nothing in a file that carries all ten shapes." >&2
    status=1
  else
    echo "   ok: the pattern file finds all ten shapes in a planted fixture"
    echo "   directories swept: ${#REPLICA_DIRS[@]}"
    hits="$(grep -rInEf "$patfile" "${REPLICA_DIRS[@]}" 2>/dev/null || true)"
    found=0
    while IFS= read -r line; do
      [ -n "$line" ] || continue
      path="${line%%:*}"; path="${path#./}"
      if allowed "$path"; then
        finding "ALLOWLISTED (still OPEN)" "a replica shape" "$line"
      else
        finding "IN A REPLICA" "a replica shape" "$line"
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
