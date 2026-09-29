#!/bin/bash
# Wave 3 step 1 - copy the live runtime tree to Acepeak, streamed through 215.
# Key authentication both ends; no credential appears in this file.
# Code only. Nothing is started here. Secrets are rotated in step 2.
set -u
SRC="root@104.131.68.96"
DST="root@206.221.176.179"
SSHOPT="-o BatchMode=yes -o ConnectTimeout=15"
LOG=/tmp/claude-0/-home-ucaas-mycountrymobile-web/971b0e97-42d5-4199-b7b1-e801d7184be4/scratchpad/wave3-copy.log
exec > "$LOG" 2>&1
echo "=== copy started $(date -u) ==="

copy_tree () {
  local parent="$1" name="$2"
  echo "--- $parent/$name ---"
  ssh $SSHOPT $SRC "nice -n 19 ionice -c3 tar -C $parent -czf - $name" \
    | ssh $SSHOPT $DST "mkdir -p $parent && tar -C $parent -xzf -"
  echo "exit src=${PIPESTATUS[0]} dst=${PIPESTATUS[1]}  $(date -u)"
}

copy_tree /var/www prod
copy_tree /var/www web-portal
copy_tree /var/www admin-unified

# /opt, minus the pieces belonging to the old host rather than the platform
echo "--- /opt (platform services only) ---"
ssh $SSHOPT $SRC "nice -n 19 ionice -c3 tar -C /opt --exclude=digitalocean --exclude=containerd --exclude=__pycache__ -czf - \
  call-json-cdr call-manager-api call-recordings callcenter-config-shim esl-manager freeswitch-mods \
  fs-configuration-manager fs-directory-manager fs-xml-api-1.2.5 kamailio-live-calls mcm-livekit \
  mcm-repos queue-agent-service recording-control sip-probe status-monitor" \
  | ssh $SSHOPT $DST "mkdir -p /opt && tar -C /opt -xzf -"
echo "exit src=${PIPESTATUS[0]} dst=${PIPESTATUS[1]}  $(date -u)"

echo "=== copy finished $(date -u) ==="
