#!/usr/bin/env bash
# Prove that the redacted replicas in this repository differ from the REAL live
# bytes ONLY by the 259-byte placeholder.
#
# The live secret is read from 104.194.8.181 over ssh into memory and is never
# printed, never written to disk and never passed on a command line. The only
# output is file paths, lengths, md5s and a yes/no.
#
# Run from server 215, in a checkout of this branch:
#   bash backend-patches/c1-guard-dist/exercise/verify-redaction.sh
#
# Exit codes: 0 every replica verified, 1 a replica did not verify, 2 usage.
# See docs/INCIDENT-INTERNAL-SECRET-IN-REPO-2026-09-21.md.
set -u

HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PKG="$(cd "$HERE/.." && pwd)"
HOST="${MCM_SECRET_HOST:-mcm-api-new}"

python3 "$HERE/verify-redaction.py" "$PKG" "$HOST"
exit $?
