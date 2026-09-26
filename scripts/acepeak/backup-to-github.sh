#!/bin/bash
# Save the Acepeak portal source to GitHub. Runs every 2 hours from cron.
# Commits only when something actually changed, so the history stays readable.
set -u
REPO=/home/ucaas/Ucaas_acepeak
LOG=/var/log/acepeak/github-backup.log
export GIT_SSH_COMMAND="ssh -i /root/.ssh/acepeak_github -o IdentitiesOnly=yes -o BatchMode=yes"

mkdir -p "$(dirname "$LOG")"
say() { echo "$(date -u '+%Y-%m-%d %H:%M:%S UTC')  $*" >> "$LOG"; }

cd "$REPO" 2>/dev/null || { say "ERROR repo missing: $REPO"; exit 1; }

# A secret must never reach GitHub, whatever .gitignore says today.
if git ls-files --error-unmatch .env >/dev/null 2>&1; then
  say "REFUSED .env is tracked by git - fix that before backing up"
  exit 1
fi

if [ -z "$(git status --porcelain)" ]; then
  say "no change"
  exit 0
fi

COUNT=$(git status --porcelain | wc -l)
git add -A

# Second guard, after staging: nothing secret-looking may be committed.
if git diff --cached --name-only | grep -qiE '(^|/)\.env|\.pem$|\.key$|id_rsa|id_ed25519'; then
  say "REFUSED a staged file looks like a secret; nothing committed"
  git reset >/dev/null 2>&1
  exit 1
fi

git -c user.name="acepeak-server" -c user.email="noreply@acepeak.com" \
    commit -q -m "Automatic backup from the Acepeak server $(date -u '+%Y-%m-%d %H:%M UTC')

$COUNT file(s) changed on 206.221.176.179.
Committed by cron so the source is never only on one disk." 2>>"$LOG"

if git push -q origin HEAD 2>>"$LOG"; then
  say "pushed  $COUNT file(s)  $(git log -1 --format=%h)"
else
  say "COMMITTED but PUSH FAILED ($COUNT files, $(git log -1 --format=%h)) - is the deploy key added to GitHub with write access?"
  exit 1
fi
