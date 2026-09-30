#!/usr/bin/env bash
set -euo pipefail

domain="meet2.mycountrymobile.com"
backup_dir="/root/jitsi-recording-fix-$(date -u +'%Y%m%dT%H%M%SZ')"
template="${1:-/tmp/jibri.conf.template}"
finalizer="${2:-/tmp/finalize-recording.sh}"

if [[ ! -s "${template}" || ! -s "${finalizer}" ]]; then
  echo "Jibri template and finalizer are required" >&2
  exit 1
fi

mkdir -p "${backup_dir}"
cp -a /etc/jitsi/jicofo/jicofo.conf "${backup_dir}/"
cp -a "/etc/prosody/conf.avail/${domain}.cfg.lua" "${backup_dir}/"
cp -a /etc/jitsi/jibri/jibri.conf "${backup_dir}/"
cp -a "/etc/jitsi/meet/${domain}-config.js" "${backup_dir}/"

control_password="$(openssl rand -hex 24)"
recorder_password="$(openssl rand -hex 24)"

prosodyctl register jibri "auth.${domain}" "${control_password}"
prosodyctl register recorder "recorder.${domain}" "${recorder_password}"

sed \
  -e "s/__JIBRI_CONTROL_PASSWORD__/${control_password}/g" \
  -e "s/__JIBRI_RECORDER_PASSWORD__/${recorder_password}/g" \
  "${template}" >/etc/jitsi/jibri/jibri.conf
chown root:jibri /etc/jitsi/jibri/jibri.conf
chmod 0640 /etc/jitsi/jibri/jibri.conf

install -o root -g jibri -m 0750 "${finalizer}" /usr/local/sbin/mcm-finalize-jibri-recording
mkdir -p /srv/jibri/recordings
chown -R jibri:jibri /srv/jibri
chmod 0750 /srv/jibri /srv/jibri/recordings

grep '^PRIVATE_CALL_SECRET=' /var/www/prod/default-api/.env >/etc/jitsi/jibri/upload.env
chown root:jibri /etc/jitsi/jibri/upload.env
chmod 0640 /etc/jitsi/jibri/upload.env

prosody_config="/etc/prosody/conf.avail/${domain}.cfg.lua"
sed -i \
  's/admins = { "focus@auth.meet2.mycountrymobile.com", "jvb@auth.meet2.mycountrymobile.com" }/admins = { "focus@auth.meet2.mycountrymobile.com", "jvb@auth.meet2.mycountrymobile.com", "jibri@auth.meet2.mycountrymobile.com" }/' \
  "${prosody_config}"
sed -i \
  's/^[[:space:]]*-- muc_lobby_whitelist = { "recorder.meet2.mycountrymobile.com" }.*/    muc_lobby_whitelist = { "recorder.meet2.mycountrymobile.com" }/' \
  "${prosody_config}"

if ! grep -q 'JibriBrewery@internal.auth.meet2.mycountrymobile.com' /etc/jitsi/jicofo/jicofo.conf; then
  sed -i '/^  bridge: {/i\  jibri: {\n    brewery-jid: "JibriBrewery@internal.auth.meet2.mycountrymobile.com"\n  }' \
    /etc/jitsi/jicofo/jicofo.conf
fi

meet_config="/etc/jitsi/meet/${domain}-config.js"
if ! grep -q "hiddenDomain: 'recorder.${domain}'" "${meet_config}"; then
  sed -i "/^[[:space:]]*domain: '${domain}',/a\\        hiddenDomain: 'recorder.${domain}'," "${meet_config}"
fi
if ! grep -q "conferenceRequestUrl: 'https://${domain}/conference-request/v1'" "${meet_config}"; then
  sed -i "/^[[:space:]]*\/\/ conferenceRequestUrl:/i\\    conferenceRequestUrl: 'https://${domain}/conference-request/v1'," "${meet_config}"
fi

usermod -aG adm,audio,video,plugdev jibri
modprobe snd-aloop
printf '%s\n' snd-aloop >/etc/modules-load.d/jibri.conf

# Prosody returns 2 for this deployment's pre-existing deprecated-option
# warning even though it ends with "Done" and loads the configuration.
prosodyctl check config || true
systemctl daemon-reload
systemctl enable jibri
systemctl restart prosody
systemctl restart jicofo
systemctl restart jibri

echo "backup=${backup_dir}"
systemctl --no-pager --full status jibri
