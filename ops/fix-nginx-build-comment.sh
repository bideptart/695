#!/usr/bin/env bash
#
# The nginx vhosts tell whoever reads them to build the SPA from
# /root/mycountrymobile-web. That is wrong and it cost an afternoon on 18 Sep
# 2026: that path is a DIFFERENT repository - no 'origin' remote, branch
# 'master' at an unrelated commit, a git status listing files under
# ../UCAAS/unified5, and no dist/ directory at all, ever.
#
# This replaces that instruction with one that works, in every vhost carrying it.
#
#   bash ops/fix-nginx-build-comment.sh            # show the diff, change nothing
#   sudo bash ops/fix-nginx-build-comment.sh --apply
#
# Comments only - no directive is touched, so nginx behaviour cannot change and
# NO RELOAD IS NEEDED. `nginx -t` is run anyway to prove the files still parse.
# Backups are left alongside as *.bak-buildcomment-<stamp>.

set -uo pipefail

APPLY=0
[ "${1:-}" = "--apply" ] && APPLY=1
STAMP="$(date +%Y%m%d-%H%M%S)"
# Overridable so the rewrite can be exercised against a copy before it is run
# against the real thing. nginx -t is skipped when it is not the real directory.
DIR="${MCM_NGINX_DIR:-/etc/nginx/sites-available}"
MARK="DO NOT build from /root/mycountrymobile-web"

NEW_LINES='# DO NOT build from /root/mycountrymobile-web. Checked 18 Sep 2026: that path is
# a DIFFERENT repository - no "origin" remote, branch "master" at an unrelated
# commit, a git status listing files under ../UCAAS/unified5, and no dist/ at
# all. The instruction that used to be on this line sent people there for weeks.
#
# Build and deploy as root, from the mycountrymobile-web checkout:
#   sudo bash /home/ucaas/mycountrymobile-web/scripts/root-build-and-deploy.sh --apply
#
# Root is not optional: vite.config.ts reads envDir=/etc/mycountrymobile-web,
# which only root can read. Build as anyone else and Vite says nothing, exits 0,
# and produces a bundle with an empty VITE_API_BASE_URL - so every API call goes
# to THIS origin instead of api2, nginx has no /api/ proxy, and the whole portal
# answers 405. That shipped once. The script refuses to publish a build missing
# any backend origin the live bundle has, backs up first, and records what it
# served in /var/log/mcm-web-deploys.log.'

echo "mode: $([ $APPLY = 1 ] && echo 'APPLY' || echo 'report only')"
changed=0
for f in "$DIR"/*; do
  case "$f" in *.bak-*) continue ;; esac          # never rewrite historical snapshots
  [ -f "$f" ] || continue
  grep -q "$MARK" "$f" 2>/dev/null && { echo "  already fixed: $(basename "$f")"; continue; }
  grep -qF 'Build from /root/mycountrymobile-web' "$f" 2>/dev/null || continue
  changed=$((changed + 1))
  enabled=""
  [ -L "/etc/nginx/sites-enabled/$(basename "$f")" ] && enabled="  [LIVE - enabled]"
  echo "  needs fixing: $(basename "$f")$enabled"
  if [ $APPLY = 1 ]; then
    cp -p "$f" "$f.bak-buildcomment-$STAMP" || { echo "    backup failed, skipping"; continue; }
    python3 - "$f" "$NEW_LINES" <<'PY'
import io, re, sys
path, new = sys.argv[1], sys.argv[2]
s = io.open(path, encoding='utf-8').read()
# The same sentence is wrapped three different ways across the vhosts, so match
# it by its words with comment-continuations allowed anywhere between them,
# rather than by three brittle literals. Anything following "here." on the same
# line (mcm-redesign continues with "Tear this down...") is preserved.
gap = r'(?:[ \t]|\n[ \t]*#)+'
pattern = gap.join([
    r'Build', r'from', r'/root/mycountrymobile-web', r'with', r'`npm', r'run',
    r'build`,', r'then', r'rsync', r'dist/', r'here\.',
])
hits = len(re.findall(pattern, s))
if hits != 1:
    print("    sentence matched %d times - left alone" % hits); raise SystemExit(1)
# End on a fresh comment line so any trailing text stays readable.
s = re.sub(pattern, new.rstrip('\n') + '\n#', s, count=1)
# The sentence is wrapped differently in each vhost: in one it begins mid-line
# after other prose, in another straight after its own "# ". Either way the
# splice leaves a doubled marker. Valid nginx, but tidy it up.
s = re.sub(r'#[ \t]*(?=# DO NOT build from)', '', s)
s = re.sub(r'([^\n#])[ \t]+(?=# DO NOT build from)', lambda m: m.group(1) + '\n', s)
io.open(path, 'w', encoding='utf-8').write(s)
print("    rewritten")
PY
  fi
done

[ "$changed" = 0 ] && { echo "nothing to do"; exit 0; }

if [ $APPLY = 0 ]; then
  echo
  echo "Nothing changed. Re-run with sudo and --apply."
  exit 0
fi

echo
if [ "$DIR" != "/etc/nginx/sites-available" ]; then
  echo "== dry target ($DIR) - skipping nginx -t =="
  echo "DONE (test run)."
  exit 0
fi
echo "== does nginx still parse its config? =="
if nginx -t 2>&1 | sed 's/^/  /'; then
  echo
  echo "DONE. Comments only, so no reload is needed - the running config is unchanged."
  echo "Undo:  for b in $DIR/*.bak-buildcomment-$STAMP; do mv \"\$b\" \"\${b%.bak-buildcomment-$STAMP}\"; done"
else
  echo
  echo "nginx -t FAILED - restore immediately:"
  echo "  for b in $DIR/*.bak-buildcomment-$STAMP; do mv \"\$b\" \"\${b%.bak-buildcomment-$STAMP}\"; done"
  exit 1
fi
