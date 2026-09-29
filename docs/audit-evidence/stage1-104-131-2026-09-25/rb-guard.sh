#!/usr/bin/env bash
# Auditor scratch: read guard alone, apply then rollback, whole tree vs the host md5 list.
set -uo pipefail
S="${S:?set S to a scratch directory; see README.txt}"
P="$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)/backend-patches/stage1-security-104-131"
export PYTHONDONTWRITEBYTECODE=1
rm -rf "$S/rb/g2"; mkdir -p "$S/rb/g2"; tar xzf "$S/myread/default-api-dist.tgz" -C "$S/rb/g2"
python3 "$P/patch_s1_company_settings_read_guard.py" "$S/rb/g2/dist" --apply >/dev/null; echo "apply exit $?"
bash "$P/rollback-s1-company-settings-read-guard.sh" "$S/rb/g2/dist" --apply >/dev/null; echo "rollback exit $?"
cd "$S/rb/g2"
find dist -type f -not -name '*.bak-MCM_COMPANY_SETTINGS_READ_GUARD_V1-*' -print0 | xargs -0 md5sum | LC_ALL=C sort -k2 > "$S/rb/g2-after.txt"
if cmp -s "$S/rb/g2-after.txt" "$S/myread/MD5SUMS.read-on-host"; then echo "read guard alone: byte-identical to the host md5 list ($(wc -l < "$S/rb/g2-after.txt") files)"; else echo "DIFFERENT"; diff "$S/rb/g2-after.txt" "$S/myread/MD5SUMS.read-on-host" | head; fi
