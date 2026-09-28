#!/bin/bash
# Compare this repository's copies against the live files on 181. Read-only on both hosts.
set -uo pipefail

SSH_HOST="${1:-mcm-api-new}"

# repo path <TAB> path on 181
MANIFEST="cdr-ingest.py	/opt/cdr-ingest.py
usage-meter.py	/opt/usage-meter.py
usage_rating_evidence.py	/opt/usage_rating_evidence.py
legacy/cdr-ingest-v2.py	/opt/cdr-ingest-v2.py
legacy/cdr-ingest-v3.py	/opt/cdr-ingest-v3.py
legacy/cdr-ingest-v4.py	/opt/cdr-ingest-v4.py
systemd/cdr-ingest.service	/etc/systemd/system/cdr-ingest.service
systemd/cdr-ingest.timer	/etc/systemd/system/cdr-ingest.timer
systemd/usage-meter.service	/etc/systemd/system/usage-meter.service
systemd/usage-meter.timer	/etc/systemd/system/usage-meter.timer"

cd "$(dirname "$0")/.." || exit 2

# Compare the host against the BASELINE - the first commit, which recorded what
# 181 was running - not against the working tree, which deliberately extends two
# of these files. The question this answers is "has the host changed since we
# recorded it", and the answer must not become noisy just because this
# repository moved on.
BASELINE="$(git rev-list --max-parents=0 HEAD 2>/dev/null | head -1)"
if [ -z "$BASELINE" ]; then
  echo "cannot find the first commit; is this a git checkout?"; exit 2
fi

REMOTE_PATHS=$(echo "$MANIFEST" | cut -f2 | tr '\n' ' ')
HOSTNAME_REMOTE=$(ssh -o BatchMode=yes "$SSH_HOST" 'hostname' 2>/dev/null) || {
  echo "cannot reach $SSH_HOST over ssh"; exit 2; }

# One round trip for every hash.
REMOTE_SHAS=$(ssh -o BatchMode=yes "$SSH_HOST" "sha256sum $REMOTE_PATHS 2>/dev/null") || {
  echo "cannot read the files on $HOSTNAME_REMOTE"; exit 2; }

echo "comparing $SSH_HOST (hostname: $HOSTNAME_REMOTE) against baseline ${BASELINE:0:9}, read-only"
echo

rc=0
same=0
while IFS=$'\t' read -r local remote; do
  [ -n "$local" ] || continue
  want=$(echo "$REMOTE_SHAS" | awk -v p="$remote" '$2 == p {print $1}')
  got=$(git show "$BASELINE:$local" 2>/dev/null | sha256sum | awk '{print $1}')
  if [ -z "$want" ]; then
    printf '  %-32s MISSING ON HOST  %s\n' "$local" "$remote"; rc=1
  elif [ -z "$got" ]; then
    printf '  %-32s MISSING IN REPO\n' "$local"; rc=1
  elif [ "$want" = "$got" ]; then
    printf '  %-32s same\n' "$local"; same=$((same + 1))
  else
    printf '  %-32s DIFFERENT  repo=%s host=%s\n' "$local" "${got:0:12}" "${want:0:12}"; rc=1
  fi
done <<< "$MANIFEST"

echo
if [ "$rc" -eq 0 ]; then
  echo "all $same tracked files are byte-identical to $HOSTNAME_REMOTE"
else
  echo "DRIFT DETECTED. Read the difference before changing anything on either side."
fi
exit $rc
