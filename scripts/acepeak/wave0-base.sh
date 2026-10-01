#!/bin/bash
# Acepeak unified platform - Wave 0: base operating system layer.
# Versions chosen to match the live unified backend (104.131.68.96) exactly.
set -u
export DEBIAN_FRONTEND=noninteractive
LOG=/root/acepeak-setup/wave0.log
mkdir -p /root/acepeak-setup
exec > >(tee -a "$LOG") 2>&1
echo "=== Wave 0 started $(date -u) ==="

step() { echo; echo "--- $* ---"; }

step "base tools"
apt-get update -qq
apt-get install -y -qq curl wget gnupg ca-certificates lsb-release software-properties-common \
  rsync unzip jq net-tools dnsutils htop build-essential ufw >/dev/null

step "apt keyrings and repositories (matching the live backend)"
install -m 0755 -d /etc/apt/keyrings /usr/share/keyrings

# Node 22.x
curl -fsSL https://deb.nodesource.com/gpgkey/nodesource-repo.gpg.key \
  | gpg --dearmor -o /usr/share/keyrings/nodesource.gpg
cat > /etc/apt/sources.list.d/nodesource.list <<'EOF'
deb [signed-by=/usr/share/keyrings/nodesource.gpg] https://deb.nodesource.com/node_22.x nodistro main
EOF

# MongoDB 7.0 (live box uses the jammy pocket on noble - matched deliberately)
curl -fsSL https://pgp.mongodb.com/server-7.0.asc | gpg --dearmor -o /usr/share/keyrings/mongodb-7.gpg
cat > /etc/apt/sources.list.d/mongodb-org-7.0.list <<'EOF'
deb [signed-by=/usr/share/keyrings/mongodb-7.gpg] https://repo.mongodb.org/apt/ubuntu jammy/mongodb-org/7.0 multiverse
EOF

# Kamailio 5.8
curl -fsSL http://deb.kamailio.org/kamailiodebkey.gpg | gpg --dearmor -o /usr/share/keyrings/kamailio.gpg
cat > /etc/apt/sources.list.d/kamailio.list <<'EOF'
deb [signed-by=/usr/share/keyrings/kamailio.gpg] http://deb.kamailio.org/kamailio58 noble main
EOF

# Docker
curl -fsSL https://download.docker.com/linux/ubuntu/gpg -o /etc/apt/keyrings/docker.asc
chmod a+r /etc/apt/keyrings/docker.asc
cat > /etc/apt/sources.list.d/docker.list <<'EOF'
deb [arch=amd64 signed-by=/etc/apt/keyrings/docker.asc] https://download.docker.com/linux/ubuntu noble stable
EOF

apt-get update -qq

step "node 22 + pm2"
apt-get install -y -qq nodejs >/dev/null
npm install -g pm2@7.0.4 --silent >/dev/null 2>&1

step "nginx + certbot"
apt-get install -y -qq nginx certbot python3-certbot-nginx >/dev/null

step "mysql 8.0"
apt-get install -y -qq mysql-server >/dev/null

step "mongodb 7.0"
apt-get install -y -qq mongodb-org >/dev/null

step "redis"
apt-get install -y -qq redis-server >/dev/null

step "kamailio 5.8 + modules"
apt-get install -y -qq kamailio kamailio-mysql-modules kamailio-tls-modules \
  kamailio-websocket-modules kamailio-presence-modules kamailio-json-modules \
  kamailio-utils-modules kamailio-extra-modules >/dev/null

step "coturn"
apt-get install -y -qq coturn >/dev/null

step "docker"
apt-get install -y -qq docker-ce docker-ce-cli containerd.io docker-buildx-plugin docker-compose-plugin >/dev/null

step "enable at boot"
systemctl enable --now mysql mongod redis-server nginx docker >/dev/null 2>&1
# kamailio and coturn stay STOPPED until configured - an unconfigured SIP edge on a public IP is a risk
systemctl disable --now kamailio coturn >/dev/null 2>&1
# pm2 boot start, which the live backend is MISSING
env PATH=$PATH:/usr/bin pm2 startup systemd -u root --hp /root >/dev/null 2>&1

echo
echo "=== versions installed ==="
for c in node npm pm2 nginx mysql mongod redis-server docker kamailio turnserver certbot; do
  printf "%-14s %s\n" "$c" "$(command -v $c >/dev/null 2>&1 && ($c --version 2>&1 | head -1) || echo MISSING)"
done
echo "=== Wave 0 finished $(date -u) ==="
