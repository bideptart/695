#!/bin/bash
# Save the Acepeak portal source to GitHub. Runs every 2 hours from cron.
#
# The first version only looked at whether FILES had changed. When a push
# failed, the commit stayed local, the working tree was clean, and every run
# after that logged "no change" while unpushed commits piled up. So it now
# checks both: is there anything to commit, AND is there anything to push.
set -u
REPO=/home/ucaas/Ucaas_acepeak
LOG=/var/log/acepeak/github-backup.log
export GIT_SSH_COMMAND="ssh -i /root/.ssh/acepeak_github -o IdentitiesOnly=yes -o BatchMode=yes -o StrictHostKeyChecking=accept-new"

mkdir -p "$(dirname "$LOG")"
say() { echo "$(date -u '+%Y-%m-%d %H:%M:%S UTC')  $*" >> "$LOG"; }

cd "$REPO" 2>/dev/null || { say "ERROR repo missing: $REPO"; exit 1; }

# A secret must never reach GitHub, whatever .gitignore says today.
if git ls-files --error-unmatch .env >/dev/null 2>&1; then
  say "REFUSED .env is tracked by git - fix that before backing up"
  exit 1
fi

# 0. Refresh backend/ from the working source tree, so the repository follows
#    what is actually on the machine rather than a one-off snapshot.
#    Secrets and build output are excluded here, not left to .gitignore.
SRC=/home/ucaas/UCAAS/mcm-repos
if [ -d "$SRC" ]; then
  rsync -a --delete \
    --exclude ".git/" --exclude "node_modules/" \
    --exclude ".env" --exclude ".env.*" --exclude "*.env" \
    --exclude "*.pem" --exclude "*.key" --exclude "id_rsa*" --exclude "id_ed25519*" \
    --exclude "*credential*.json" --exclude "*service-account*.json" \
    --exclude "*.log" --exclude "*.zip" --exclude "*.bundle" \
    "$SRC/" "$REPO/backend/" 2>>"$LOG"
  # A .git FILE is a worktree pointer and survives the directory exclude.
  find "$REPO/backend" -name ".git" -exec rm -rf {} + 2>/dev/null
  # Lock files pin exact dependency versions; each service's own .gitignore
  # drops them, and losing them makes a rebuild unreproducible.
  find "$REPO/backend" -name "package-lock.json" -not -path "*/node_modules/*" \
    -print0 2>/dev/null | xargs -0 -r git -C "$REPO" add -f 2>/dev/null
fi

# 1. Commit anything new.
if [ -n "$(git status --porcelain)" ]; then
  COUNT=$(git status --porcelain | wc -l)
  git add -A
  if git diff --cached --name-only | grep -qiE '(^|/)\.env|\.pem$|\.key$|id_rsa|id_ed25519'; then
    say "REFUSED a staged file looks like a secret; nothing committed"
    git reset >/dev/null 2>&1
    exit 1
  fi
  git -c user.name="acepeak-server" -c user.email="noreply@acepeak.com" \
      commit -q -m "Automatic backup from the Acepeak server $(date -u '+%Y-%m-%d %H:%M UTC')

$COUNT file(s) changed on 206.221.176.179.
Committed by cron so the source is never only on one disk." 2>>"$LOG"
  say "committed $COUNT file(s) as $(git log -1 --format=%h)"
fi

# 2. Push whatever is not yet on the remote - even if nothing changed this run.
#    Counted against every remote, so a failed push is never forgotten.
UNSAVED=$(git rev-list --count HEAD --not --remotes 2>/dev/null || echo 0)
if [ "$UNSAVED" = "0" ]; then
  say "up to date - nothing waiting"
  exit 0
fi

if git push -q origin HEAD 2>>"$LOG"; then
  say "pushed - $UNSAVED commit(s) are now on GitHub"
else
  say "PUSH FAILED - $UNSAVED commit(s) exist ONLY on this machine. Is the deploy key added to GitHub with write access?"
  exit 1
fi
