# Nightly settings + code snapshot to GitHub

`mcm-live-snapshot.sh` is installed on 104.131.68.96 as /usr/local/sbin/mcm-live-snapshot.sh, run by /etc/cron.d/mcm-live-snapshot
at 22:15 UTC (after the 21:30 database backup). It pushes to git@github.com:floatchatai/unified.git (branch main) with the
deploy key /root/.ssh/mcm_live_snapshot (ssh alias github-live-snapshot). Log: /var/log/mcm-live-snapshot.log.

What goes in: /etc/kamailio, /etc/freeswitch (no sounds/tls), /opt service code, /var/www/prod live code, systemd units, nginx,
cron, firewall, fail2ban, Jitsi/prosody/TURN, generated inventories (pm2 list, docker inspect + docker-compose for FreeSWITCH,
.env key names, packages, versions, listening ports).

What never goes in: .env values, TLS/private keys, Firebase/service-account JSON, databases, call records (call-json-cdr),
recordings, sound files, node_modules, logs, *.bak.

Three safety layers before any push: every secret value from every .env is replaced; a secret-value gate re-checks the whole
snapshot for those values; gitleaks must report no leaks. Any failure stops the push. `--dry-run` builds and checks without pushing.
