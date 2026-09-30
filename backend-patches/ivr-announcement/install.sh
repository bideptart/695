#!/bin/bash
# Install the rebuilt IVR renderer and prove nothing changed for existing menus.
# Re-runnable: if the new binary is already installed it says so and stops.
set -euo pipefail
B=/opt/fs-configuration-manager/fs-configuration-manager
N=/root/patches-staged/ivr-announcement/fs-configuration-manager.new
[ -f "$N" ] || { echo "ABORT: $N is missing"; exit 1; }

if [ "$(md5sum "$B" | cut -d' ' -f1)" = "$(md5sum "$N" | cut -d' ' -f1)" ]; then
  echo "already installed - nothing to do."; exit 0
fi

probe() {
  curl -s -o "$1" -w "%{http_code} %{size_download}\n" -X POST http://127.0.0.1:9012/v1/configuration \
    --data-urlencode "section=configuration" --data-urlencode "key_value=ivr.conf" \
    --data-urlencode "variable_current_application=ivr" \
    --data-urlencode "Menu-Name=f7bacad8-a558-4ac0-87a1-c1a77059dfa0" \
    --data-urlencode "variable_sip_h_X-Domain=1785223442786.mycountrymobile.com"
}

echo "-- baseline from the CURRENT renderer"
probe /tmp/ivr-before.xml

S=$(date +%Y%m%d-%H%M%S)
cp -p "$B" "$B.bak-announcement-$S"
echo "-- backup: $B.bak-announcement-$S  md5 $(md5sum "$B" | cut -d' ' -f1)"

install -m 0755 "$N" "$B"
echo "-- installed md5 $(md5sum "$B" | cut -d' ' -f1)"

systemctl restart fs-configuration-manager
sleep 4
echo "-- service: $(systemctl is-active fs-configuration-manager)"

echo "-- same menu through the NEW renderer"
probe /tmp/ivr-after.xml

echo
if diff -q /tmp/ivr-before.xml /tmp/ivr-after.xml >/dev/null; then
  echo "PASS: the rendered menu is byte-identical. No existing menu changed."
else
  echo "STOP: the rendered menu CHANGED when it should not have. Rolling back."
  diff /tmp/ivr-before.xml /tmp/ivr-after.xml | head -20
  install -m 0755 "$B.bak-announcement-$S" "$B"
  systemctl restart fs-configuration-manager
  echo "rolled back to $B.bak-announcement-$S"
  exit 1
fi
echo
echo "Menu entries now rendered:"
grep -oE '<entry action="[a-z-]+" digits="[0-9*#]+"' /tmp/ivr-after.xml | sort | uniq -c
