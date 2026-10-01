#!/bin/bash
# Acepeak - fail2ban. The box is public, root password login is on, and it is
# already taking thousands of guesses an hour.
set -u
export DEBIAN_FRONTEND=noninteractive
LOG=/root/acepeak-setup/fail2ban.log
mkdir -p /root/acepeak-setup
exec > >(tee -a "$LOG") 2>&1
echo "=== fail2ban setup $(date -u) ==="

apt-get update -qq
apt-get install -y -qq fail2ban >/dev/null

# Never ban ourselves: 215 builds this machine, and the other two are the
# addresses its administrators have logged in from.
cat > /etc/fail2ban/jail.local <<'EOF'
[DEFAULT]
ignoreip  = 127.0.0.1/8 ::1 134.119.214.215 172.93.110.188 45.58.123.5
backend   = auto
banaction = iptables-multiport
findtime  = 10m
bantime   = 24h
maxretry  = 4

[sshd]
enabled  = true
port     = ssh
logpath  = /var/log/auth.log
maxretry = 4
bantime  = 24h

# Anyone who comes back after a ban gets a much longer one.
[recidive]
enabled  = true
logpath  = /var/log/fail2ban.log
banaction = iptables-allports
findtime = 1d
bantime  = 8w
maxretry = 3
EOF

systemctl enable --now fail2ban >/dev/null 2>&1
systemctl restart fail2ban
sleep 8

echo
echo "=== state ==="
systemctl is-active fail2ban | sed 's/^/service: /'
systemctl is-enabled fail2ban | sed 's/^/at boot: /'
fail2ban-client status 2>/dev/null
echo
fail2ban-client status sshd 2>/dev/null
echo
echo "=== allowlisted (these can never be banned) ==="
fail2ban-client get sshd ignoreip 2>/dev/null
echo "=== done $(date -u) ==="
