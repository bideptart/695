#!/bin/bash
# PA-5 / W1.1 — enumerate every remote branch and measure it against origin/main
# and the two integration branches. READ-ONLY: only git for-each-ref / rev-list /
# cherry / merge-base. Never checks out, stashes or commits.
# Run on 215 in /home/ucaas/mycountrymobile-web.
set -u
REPO=/home/ucaas/mycountrymobile-web
OUT=${1:-/tmp/pa5-branches.tsv}
cd "$REPO" || exit 1

MAIN=origin/main
I1=origin/integration/customer-account-20260921
I2=origin/integration/all-lanes-20260920

printf 'ref\tremote\tname\tsha\tahead\tbehind\tsubject\tcommitdate\tanc_main\tanc_i1\tanc_i2\tcherry_unmerged_vs_main\n' > "$OUT"

git for-each-ref --format='%(refname)' refs/remotes/ 2>/dev/null | while read -r ref; do
  short=${ref#refs/remotes/}
  remote=${short%%/*}
  name=${short#*/}
  sha=$(git rev-parse --verify -q "$ref^{commit}" 2>/dev/null)
  if [ -z "$sha" ]; then
    printf '%s\t%s\t%s\tBROKEN\t?\t?\tBROKEN-REF (missing object)\t?\t?\t?\t?\t?\n' "$ref" "$remote" "$name" >> "$OUT"
    continue
  fi
  counts=$(git rev-list --left-right --count "$MAIN...$sha" 2>/dev/null) || counts="? ?"
  behind=$(echo "$counts" | awk '{print $1}')
  ahead=$(echo "$counts" | awk '{print $2}')
  subj=$(git log -1 --format=%s "$sha" 2>/dev/null | tr '\t|\n' '   ')
  cdate=$(git log -1 --format=%cI "$sha" 2>/dev/null)
  am=no; git merge-base --is-ancestor "$sha" "$MAIN" 2>/dev/null && am=yes
  a1=no; git merge-base --is-ancestor "$sha" "$I1" 2>/dev/null && a1=yes
  a2=no; git merge-base --is-ancestor "$sha" "$I2" 2>/dev/null && a2=yes
  # patch-equivalence: how many of this branch's commits have no equivalent in main
  if [ "$ahead" = "0" ] || [ "$ahead" = "?" ]; then
    cu=$ahead
  elif [ "$ahead" -gt 400 ] 2>/dev/null; then
    cu=skipped-too-large
  else
    cu=$(git cherry "$MAIN" "$sha" 2>/dev/null | grep -c '^+')
  fi
  printf '%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\t%s\n' \
    "$ref" "$remote" "$name" "$sha" "$ahead" "$behind" "$subj" "$cdate" "$am" "$a1" "$a2" "$cu" >> "$OUT"
done
echo "wrote $OUT: $(( $(wc -l < "$OUT") - 1 )) rows"
