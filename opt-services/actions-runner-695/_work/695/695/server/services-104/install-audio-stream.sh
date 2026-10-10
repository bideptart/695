#!/usr/bin/env bash
# Adds mod_audio_stream to 695's FreeSWITCH - the module that streams live call
# audio out for transcription. Without it the console's live transcript panel is
# empty and the Copilot worker (running, subscribed) never receives a single turn.
#
# Why this is safe to run:
#   * Same FreeSWITCH 1.10.12 and the SAME Docker image (b31c743f4c91) as unified,
#     so unified's compiled module loads here.
#   * /etc/freeswitch/autoload_configs/modules.conf.xml here ALREADY lists
#     <load module="mod_audio_stream"/> - it just fails today because the .so is
#     absent. Nothing in the config changes.
#   * unified's recreate script (unmodified) waits for ZERO live calls before it
#     touches anything, backs up FreeSWITCH's database, verifies the module loaded
#     and the SIP profiles came back, and ROLLS BACK by itself if any check fails.
#     The old container is kept stopped for a manual revert.
#
#   bash /root/UCAAS/services-104/install-audio-stream.sh
#
# It waits up to 60 minutes for a moment with no calls (override: WAIT_MIN=5).
# Registrations drop for a few seconds while the container swaps and browsers
# re-register on their own.
set -euo pipefail

SRC=/root/UCAAS/services-104/freeswitch-mods
DST=/opt/freeswitch-mods

echo "=== staging the module into $DST ==="
mkdir -p "$DST/libs"
cp -f "$SRC/mod_audio_stream.so"        "$DST/mod_audio_stream.so"
cp -f "$SRC"/libs/libevent*.so.7        "$DST/libs/"
cp -f "$SRC/recreate-freeswitch.sh"     "$DST/recreate-freeswitch.sh"
chmod 755 "$DST/recreate-freeswitch.sh"
ls -la "$DST" "$DST/libs" | grep -E "\.so|\.sh"

echo
echo "=== calls in progress right now ==="
docker exec mcm-freeswitch fs_cli -x "show calls count" 2>/dev/null | tail -2 || true
read -r -p "Recreate the FreeSWITCH container with the module? [y/N] " ans
[ "${ans:-N}" = "y" ] || { echo "files staged, container untouched"; exit 0; }

bash "$DST/recreate-freeswitch.sh"

echo
echo "=== verifying ==="
docker exec mcm-freeswitch fs_cli -x "module_exists mod_audio_stream"
docker exec mcm-freeswitch fs_cli -x "sofia status" | grep -c RUNNING | xargs echo "SIP profiles running:"
echo "Then place a test call with transcription on and watch:"
echo "  pm2 logs copilot-transcript-worker --lines 20 --nostream"
echo "  journalctl -u esl-manager --since '-2min' --no-pager | grep -i 'TRANSCRIPT'"
