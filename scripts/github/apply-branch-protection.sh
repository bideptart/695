#!/usr/bin/env bash
#
# Puts the branch rules on GitHub that docs/DEPLOYMENT.md describes, so that
# develop, staging and main can only move by a pull request that passed CI.
#
#   bash scripts/github/apply-branch-protection.sh            # show what would be set
#   bash scripts/github/apply-branch-protection.sh --apply    # set it
#
# Needs the GitHub CLI (`gh`), signed in as somebody with admin rights on the
# repository. The server's deploy key cannot do this and should not be able to.
#
# What each branch gets:
#   - no direct pushes: changes arrive by pull request
#   - the CI jobs must be green, on a branch that is up to date with its target
#   - approvals (main and staging: 1 by default; develop: 0)
#   - a new push dismisses an approval given to the old one
#   - every review conversation resolved
#   - no force-push, no deletion
#   - the rules apply to administrators too
#
# Approvals: one person cannot approve their own pull request. If only one
# GitHub account works on this repository, APPROVALS_MAIN=1 means nothing can
# ever be merged into main - set the counts to what the team can actually meet:
#
#   APPROVALS_MAIN=1 APPROVALS_STAGING=0 bash scripts/github/apply-branch-protection.sh --apply
#
# Branch protection on a PRIVATE repository needs a paid GitHub plan (Pro, Team
# or Enterprise). On the free plan the API answers 403 and this script says so;
# .husky/pre-push and the promotion-guard CI job are then the only guards.
set -euo pipefail

REPO="${GITHUB_REPO:-bideptart/695}"
APPROVALS_MAIN="${APPROVALS_MAIN:-1}"
APPROVALS_STAGING="${APPROVALS_STAGING:-1}"
APPROVALS_DEVELOP="${APPROVALS_DEVELOP:-0}"
APPLY=0
[ "${1:-}" = "--apply" ] && APPLY=1

command -v gh >/dev/null || { echo "STOPPING: the GitHub CLI (gh) is not installed. https://cli.github.com" >&2; exit 1; }
gh auth status >/dev/null 2>&1 || { echo "STOPPING: not signed in. Run: gh auth login" >&2; exit 1; }

# The names GitHub shows for the jobs in .github/workflows/ci.yml.
# promotion-guard only runs on pull requests, which is where it is required.
CHECKS='["build-and-test","deploy-scripts","secrets-scan","promotion-guard"]'

rules() { # $1 = approvals
  cat <<EOF
{
  "required_status_checks": { "strict": true, "contexts": $CHECKS },
  "enforce_admins": true,
  "required_pull_request_reviews": {
    "dismiss_stale_reviews": true,
    "require_code_owner_reviews": false,
    "required_approving_review_count": $1
  },
  "restrictions": null,
  "required_linear_history": false,
  "allow_force_pushes": false,
  "allow_deletions": false,
  "required_conversation_resolution": true
}
EOF
}

for pair in "main:$APPROVALS_MAIN" "staging:$APPROVALS_STAGING" "develop:$APPROVALS_DEVELOP"; do
  branch="${pair%%:*}"; approvals="${pair##*:}"
  echo
  echo "== $REPO  $branch  (approvals required: $approvals)"
  if [ $APPLY = 0 ]; then
    echo "   currently:"
    gh api "repos/$REPO/branches/$branch/protection" \
      --jq '"     checks: \(.required_status_checks.contexts // []), approvals: \(.required_pull_request_reviews.required_approving_review_count // "none"), admins included: \(.enforce_admins.enabled)"' \
      2>/dev/null || echo "     not protected (or this account cannot read it)"
    echo "   would set:"
    rules "$approvals" | sed 's/^/     /'
    continue
  fi
  if rules "$approvals" | gh api -X PUT "repos/$REPO/branches/$branch/protection" \
       -H 'Accept: application/vnd.github+json' --input - >/dev/null; then
    echo "   protected"
  else
    echo "   FAILED. A 403 here on a private repository usually means the plan does not"
    echo "   include branch protection; a 404 means this account is not an admin."
    exit 1
  fi
done

echo
if [ $APPLY = 0 ]; then
  echo "Nothing was changed. Re-run with --apply."
else
  echo "Done. Also set, by hand, in Settings -> General -> Pull Requests:"
  echo "  - allow merge commits (promotions keep their history), allow squash (features)"
  echo "  - automatically delete head branches"
  echo "and make 'develop' the default branch, so new pull requests aim at it."
fi
