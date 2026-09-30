# Nightly settings + code snapshot to GitHub

`mcm-live-snapshot.sh` is installed on 104.131.68.96 as /usr/local/sbin/mcm-live-snapshot.sh, run by /etc/cron.d/mcm-live-snapshot
daily at 14:30 UTC = 20:00 IST (owner, 30 Sep). It pushes to git@github.com:floatchatai/unified.git (branch main) with the
deploy key /root/.ssh/mcm_live_snapshot (ssh alias github-live-snapshot). Log: /var/log/mcm-live-snapshot.log.

What goes in: /etc/kamailio, /etc/freeswitch (no sounds/tls), /opt service code, /var/www/prod live code, systemd units, nginx,
cron, firewall, fail2ban, Jitsi/prosody/TURN, generated inventories (pm2 list, docker inspect + docker-compose for FreeSWITCH,
.env key names, packages, versions, listening ports).

What never goes in: .env values, TLS/private keys, Firebase/service-account JSON, databases, call records (call-json-cdr),
recordings, sound files, node_modules, logs, *.bak.

Three safety layers before any push: every secret value from every .env is replaced; a secret-value gate re-checks the whole
snapshot for those values; gitleaks must report no leaks. Any failure stops the push. `--dry-run` builds and checks without pushing.

## Full coverage of 104.131.68.96 (cross-checked 30 Sep 2026)

| What | Backup | Where | When (UTC) |
|---|---|---|---|
| MySQL (86 DBs), MongoDB, Redis | mcm-db-backup.sh | 96 /home + 215 /home/mcm-offsite-backups | 21:30 |
| Database archives | mcm-db-to-drive.py | Google Drive | 22:30 |
| Git repositories on the server | mcm-code-backup.sh | GitHub bideptart/mcm-backend (server-96/*) | every 2 h |
| Settings + live code + web builds + inventories | mcm-live-snapshot.sh | GitHub floatchatai/unified | 14:30 (20:00 IST) |
| Secrets + small state (.env, TLS, LiveKit, Firebase, SSH keys, kamailio.db, prosody, esl data) | mcm-secrets-backup.sh (age-encrypted) | 96 /home/mcm-secrets + 215 /home/mcm-offsite-backups/secrets | 21:45 |
| Call recordings | recording-upload.sh → media-api storage | object storage | every 5 min |

Decryption key for the secrets archive: 215 /root/.config/mcm-secrets-backup/age-key.txt (keep an offline copy).
Restore: `age -d -i age-key.txt secrets-<ts>.tar.gz.age | tar xzf - -C /`.
gitleaks.toml: default rules; only the heuristic generic-api-key rule is relaxed for built web-app JS (proven: a real private key is still caught).
