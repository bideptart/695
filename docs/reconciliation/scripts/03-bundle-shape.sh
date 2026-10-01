#!/bin/bash
# PA-5 / W1.1 — for every backend-patches/<bundle>: its file shape, its one-line
# description (README first prose line, else the patcher docstring), and the
# candidate live-evidence strings (MARKER, replacement files, patch-added lines).
# READ-ONLY: git ls-tree / git show only. Writes only to $OUT (absolute path).
set -u
REPO=/home/ucaas/mycountrymobile-web
BEST=${1:?best ref}
OUT=${2:?absolute output path}
cd "$REPO" || exit 1

printf 'bundle\tref\tnfiles\thas_readme\thas_apply\tn_patchfiles\tn_distfiles\tn_py\tn_sh\tdesc\n' > "$OUT"

one() {
  local ref=$1 bundle=$2
  local files nf rd ap np nd npy nsh desc
  files=$(git ls-tree -r --name-only "$ref" -- "backend-patches/$bundle" 2>/dev/null)
  [ -z "$files" ] && return
  nf=$(echo "$files" | wc -l)
  rd=no;  echo "$files" | grep -qiE "/README" && rd=yes
  ap=no;  echo "$files" | grep -qE "/apply[^/]*\.sh$" && ap=yes
  np=$(echo "$files" | grep -cE "\.patch$")
  nd=$(echo "$files" | grep -cE "/dist/")
  npy=$(echo "$files" | grep -cE "\.py$")
  nsh=$(echo "$files" | grep -cE "\.sh$")
  desc=""
  rp=$(echo "$files" | grep -iE "/README" | head -1)
  if [ -n "$rp" ]; then
    desc=$(git show "$ref:$rp" 2>/dev/null | sed -e 's/\r$//' | grep -vE '^\s*$' | head -2 | tr '\n' ' ' | sed 's/^#\+ *//' | cut -c1-180)
  fi
  if [ -z "$desc" ]; then
    fp=$(echo "$files" | grep -E "\.(py|sh)$" | head -1)
    [ -n "$fp" ] && desc=$(git show "$ref:$fp" 2>/dev/null | sed -e 's/\r$//' | grep -vE '^\s*$|^#!|^"""$|^set -|^import |^from ' | head -1 | sed 's/^#\+ *//;s/^"""//' | cut -c1-180)
  fi
  desc=$(echo "$desc" | tr '\t' ' ')
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' "$bundle" "$ref" "$nf" "$rd" "$ap" "$np" "$nd" "$npy" "$nsh" "$desc" >> "$OUT"
}

for b in $(git ls-tree -d --name-only "$BEST:backend-patches" 2>/dev/null | sed 's|backend-patches/||'); do one "$BEST" "$b"; done
one refs/remotes/origin/build/c1-screens-wiring-20260921 c1-role-model
one refs/remotes/origin/build/lane-q-main-line-20260920 main-line
one refs/remotes/origin/claude/remove-credit-cards-unified-b9f591 trial-purchase-lock
one refs/remotes/origin/feature/webrtc-complete-phone-20260920 webrtc-tenant-park-20260920
echo "wrote $OUT: $(( $(wc -l < "$OUT") - 1 )) rows"
