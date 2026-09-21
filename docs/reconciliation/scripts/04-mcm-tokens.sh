#!/bin/bash
# PA-5 / W1.1 — widest net for live-evidence strings: every MCM_* token that any
# backend-patches/<bundle> file mentions, plus the dist paths the bundle names.
# These are the strings the patchers inject into the compiled build, so finding
# one inside a running dist is direct evidence the bundle was applied.
# READ-ONLY: git ls-tree / git show only.
set -u
REPO=/home/ucaas/mycountrymobile-web
BEST=${1:?ref}
OUT=${2:?absolute out}
cd "$REPO" || exit 1
printf 'bundle\tref\ttoken\n' > "$OUT"

scan() {
  local ref=$1 bundle=$2
  git ls-tree -r --name-only "$ref" -- "backend-patches/$bundle" 2>/dev/null \
  | grep -E '\.(py|sh|js|cjs|patch|ts|md)$' \
  | while read -r p; do git show "$ref:$p" 2>/dev/null; done \
  | grep -aoE 'MCM_[A-Z0-9_]{3,}' | sort -u \
  | while read -r t; do printf '%s\t%s\t%s\n' "$bundle" "$ref" "$t" >> "$OUT"; done
}

for b in $(git ls-tree -d --name-only "$BEST:backend-patches" 2>/dev/null | sed 's|backend-patches/||'); do scan "$BEST" "$b"; done
scan refs/remotes/origin/build/c1-screens-wiring-20260921 c1-role-model
scan refs/remotes/origin/build/lane-q-main-line-20260920 main-line
scan refs/remotes/origin/claude/remove-credit-cards-unified-b9f591 trial-purchase-lock
scan refs/remotes/origin/feature/webrtc-complete-phone-20260920 webrtc-tenant-park-20260920
echo "wrote $OUT: $(( $(wc -l < "$OUT") - 1 )) rows"
