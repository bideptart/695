#!/usr/bin/env bash
# Installs the phone-system code and jobs that 695 was missing or running an older copy of,
# taken from unified and adapted for this server (/root/UCAAS/services-104/phone-695).
#
#   bash /root/UCAAS/services-104/install-phone-bundle.sh
#   SECTIONS="A B" bash /root/UCAAS/services-104/install-phone-bundle.sh     # only some sections
#   ASSUME_YES=1   answer y to every prompt except the two marked (call path, profile restart)
#
# SECTIONS (each one asks before it does anything; the order is safest-first)
#   A  jobs & recording pipeline   asr-transcript-link, usage-meter, call-transcribe,
#                                  voicemail-process, transcode, newer recording-upload.sh and
#                                  cdr-ingest.py, nightly DB backup.            no calls affected
#   B  older tenant databases      adds the one column and two tables that 20 of 83 lack.
#                                  Additive only. Stops the "Unknown column" warning every 20 s.
#   C  admin portal IP allowlist   real-client-IP handling for Cloudflare, nginx geo block written
#                                  from Security -> Master OTP, and the trigger that applies it.
#                                  Rolls back by itself if nginx rejects it.
#   D  call path                   newer dialplan / queue / consent / campaign code, five newer
#                                  FreeSWITCH Lua scripts, voicemail PIN check, multiple
#                                  registrations. NEEDS ZERO CALLS. Rolls back on any failure.
#   E  LiveKit SIP media ports     moves them off 10000-20000, which collides with the video
#                                  bridge (UDP 10000) and half of FreeSWITCH's own range.
#   F  carrier trunk watchdog      OPT-IN (default n). Restarts FreeSWITCH, at 0 channels only,
#                                  when the external-carrier profile locks up.
#
# Every file it replaces is copied to $BK first, keeping its path, so backing out is
#   cp -a $BK/<path> /<path>
# Nothing here reaches unified: every address in the adapted files is this server's own.
set -euo pipefail

ROOT=/root/UCAAS/services-104
P=$ROOT/phone-695
LUA=$ROOT/etc-freeswitch/scripts
STAMP=$(date +%Y%m%d-%H%M%S)
BK=/root/UCAAS/backups/phone-bundle-$STAMP
SECTIONS=${SECTIONS:-"A B C D E F"}
ASSUME_YES=${ASSUME_YES:-0}
FS=mcm-freeswitch
mkdir -p "$BK"

say()  { printf '%s\n' "$*"; }
head1() { printf '\n=== %s ===\n' "$*"; }
die()  { printf '\nSTOPPED: %s\n' "$*" >&2; exit 1; }
ask()  { # ask "question" [strict]   strict = never auto-answered by ASSUME_YES
  if [ "$ASSUME_YES" = 1 ] && [ "${2:-}" != strict ]; then return 0; fi
  local a; read -r -p "$1 [y/N] " a; [ "${a:-N}" = y ]
}
wants() { case " $SECTIONS " in *" $1 "*) return 0 ;; *) return 1 ;; esac; }

backup() { # backup FILE...  copy each existing file into $BK, keeping its path
  local f; for f in "$@"; do [ -e "$f" ] && cp -a --parents "$f" "$BK" || true; done
}
put() { # put SRC DST MODE   back up DST, then replace it atomically
  [ -f "$1" ] || die "staged file missing: $1"
  backup "$2"; mkdir -p "$(dirname "$2")"
  install -m "$3" "$1" "$2.new-$$" && mv -f "$2.new-$$" "$2"
  say "  installed $2"
}
fs_count() { docker exec "$FS" fs_cli -x "show $1 count" 2>/dev/null | grep -oE '^[0-9]+' | head -1 || echo 999; }
need_idle() {
  local c ch; c=$(fs_count calls); ch=$(fs_count channels)
  say "  calls now: ${c:-?}   channels now: ${ch:-?}"
  [ "${c:-999}" = 0 ] && [ "${ch:-999}" = 0 ] || die "FreeSWITCH is not idle. Run this section when there are no calls (or use: WAIT_MIN=30 ...)."
}
wait_idle() {
  local end=$(( $(date +%s) + ${WAIT_MIN:-0} * 60 ))
  while [ "$(fs_count channels)" != 0 ] && [ "$(date +%s)" -lt "$end" ]; do say "  waiting for FreeSWITCH to go idle..."; sleep 20; done
  need_idle
}

# ------------------------------------------------------------------ preflight (always)
head1 "preflight"
[ "$(id -u)" = 0 ] || die "run as root"
[ -d "$P" ] || die "$P not found"
python3 - "$P" <<'EOF' || die "a staged python file does not parse"
import ast, glob, sys
bad = 0
for f in glob.glob(sys.argv[1] + "/**/*.py", recursive=True):
    try: ast.parse(open(f).read(), f)
    except SyntaxError as e: print("  SYNTAX ERROR", f, e); bad += 1
sys.exit(1 if bad else 0)
EOF
say "  python files parse"
for f in $(find "$P" -name '*.sh' -o -name 'mcm-adminunified-allow-sync' | grep -v '\.py$'); do
  case "$f" in *mcm-adminunified-allow-sync) python3 -c "import ast,sys;ast.parse(open('$f').read())" ;; *) bash -n "$f" ;; esac || die "syntax error in $f"
done
say "  shell scripts parse"
python3 -c "import ast;ast.parse(open('$ROOT/top-up-old-tenant-schema.py').read())" || die "top-up script does not parse"
nginx -t >/dev/null 2>&1 || die "nginx -t fails BEFORE any change - fix that first"
say "  nginx config valid; backups go to $BK"
hits=$(grep -rnE "104\.194\.8\.181|134\.119\.214\.215|livekit\.cloud|[^a-z-]api2\.|sip2\.mycountry" "$P" --include='*.py' --include='*.sh' | grep -vE '^[^:]+:[0-9]+:[[:space:]]*#' || true)
[ -z "$hits" ] || die "an adapted file still names a unified address in code: $(printf '%s' "$hits" | head -3 | cut -c1-120)"
say "  no unified address in the adapted code"

# ------------------------------------------------------------------ A: jobs & recording pipeline
if wants A; then
head1 "A: jobs, recording pipeline, backups"
say "  Installs asr-transcript-link + usage-meter timers, the recording/voicemail transcription helpers,"
say "  the newer recording-upload.sh and cdr-ingest.py, and a nightly database backup. No call is touched."
say "  NOTE: after this, finished recordings are transcribed through default-api (call-transcribe /"
say "  voicemail-process). That uses whichever AI key the company/global settings hold - today the"
say "  shared Azure key - so transcription is billed there until that key is replaced."
if ask "Install section A?"; then
  command -v ffmpeg >/dev/null || die "ffmpeg is needed by transcode.py"
  # gate: the new cdr-ingest is what the 10-second timer will run next - it must at least run clean in dry-run
  python3 "$P/opt/cdr-ingest.py" >/dev/null 2>&1 || die "new cdr-ingest.py failed its dry run - nothing installed"
  say "  new cdr-ingest.py dry run: ok"
  mkdir -p /opt/call-json-cdr/failed_transcription /var/log
  put "$P/opt/transcode.py"                "/opt/transcode.py"                644
  put "$P/opt/call-transcribe.py"          "/opt/call-transcribe.py"          755
  put "$P/opt/voicemail-process.py"        "/opt/voicemail-process.py"        755
  put "$P/opt/recording-upload.sh"         "/opt/recording-upload.sh"         755
  put "$P/opt/cdr-ingest.py"               "/opt/cdr-ingest.py"               755
  put "$P/opt/asr-transcript-link.py"      "/opt/asr-transcript-link.py"      755
  put "$P/opt/usage-meter.py"              "/opt/usage-meter.py"              755
  put "$P/opt/usage_rating_evidence.py"    "/opt/usage_rating_evidence.py"    644
  put "$P/opt/test-outbound-trunk.sh"      "/opt/test-outbound-trunk.sh"      755
  put "$P/usr/local/sbin/mcm-db-backup.sh" "/usr/local/sbin/mcm-db-backup.sh" 755
  put "$P/etc/cron.d/mcm-db-backup"        "/etc/cron.d/mcm-db-backup"        644
  for u in asr-transcript-link.service asr-transcript-link.timer usage-meter.service usage-meter.timer; do
    put "$P/etc/systemd/system/$u" "/etc/systemd/system/$u" 644
  done
  systemctl daemon-reload
  systemctl enable --now asr-transcript-link.timer usage-meter.timer >/dev/null 2>&1
  say "  timers: asr-transcript-link $(systemctl is-active asr-transcript-link.timer), usage-meter $(systemctl is-active usage-meter.timer)"
  say "  first backup will run tonight 21:30 UTC into /home/mysql, /home/mongo, /home/redis (14 days kept)."
  say "  check in a few minutes:  journalctl -u usage-meter --since '-3min' --no-pager | tail -5"
fi
fi

# ------------------------------------------------------------------ B: older tenant databases
if wants B; then
head1 "B: older tenant databases (additive schema top-up)"
python3 "$ROOT/top-up-old-tenant-schema.py" | tail -6
if ask "Apply these additions? (adds a nullable column and empty tables; nothing is dropped or changed)"; then
  python3 "$ROOT/top-up-old-tenant-schema.py" --apply | tail -3
  say "  re-check (should plan nothing):"
  python3 "$ROOT/top-up-old-tenant-schema.py" | tail -2
fi
fi

# ------------------------------------------------------------------ C: admin portal IP allowlist
if wants C; then
head1 "C: admin portal IP allowlist (Security -> Master OTP -> Admin portal access)"
say "  Today admin-695 is gated by a map on the X-Forwarded-For header, which a caller can write themselves."
say "  This adds Cloudflare real-IP handling, then gates admin-695 on the verified client address, with the"
say "  list editable from the admin page. The current 10 addresses are carried over so nobody is locked out."
say "  db-695 keeps its existing gate. The real-IP change is nginx-wide but only trusts Cloudflare's ranges."
if ask "Install section C?"; then
  REAL=/etc/nginx/conf.d/00-cloudflare-realip.conf
  GEO=/etc/nginx/conf.d/00-mcm-adminunified-allow.conf
  LB=/etc/nginx/conf.d/695-ucaas-lb.conf
  STATE=/var/lib/mcm-admin-access
  backup "$REAL" "$GEO" "$LB"
  restore_nginx() { for f in "$REAL" "$GEO" "$LB"; do
      if [ -e "$BK$f" ]; then cp -a "$BK$f" "$f"; else rm -f "$f"; fi; done; nginx -t >/dev/null 2>&1 && nginx -s reload || true; }

  # 1. Cloudflare's published ranges -> real_ip (validated before anything is written)
  v4=$(curl -fsS -m 20 https://www.cloudflare.com/ips-v4) || die "could not fetch Cloudflare's IPv4 ranges - nothing changed"
  v6=$(curl -fsS -m 20 https://www.cloudflare.com/ips-v6) || die "could not fetch Cloudflare's IPv6 ranges - nothing changed"
  n4=$(printf '%s\n' "$v4" | grep -cE '^[0-9]{1,3}(\.[0-9]{1,3}){3}/[0-9]{1,2}$' || true)
  n6=$(printf '%s\n' "$v6" | grep -cE '^[0-9a-fA-F:]+/[0-9]{1,3}$' || true)
  [ "$n4" -ge 10 ] && [ "$n6" -ge 3 ] || die "Cloudflare range list looks wrong ($n4 v4, $n6 v6) - nothing changed"
  {
    echo "# GENERATED $(date -u +%FT%TZ) from https://www.cloudflare.com/ips-v4 and ips-v6."
    echo "# Makes \$remote_addr the verified client address for requests that arrive through Cloudflare."
    echo "# CF-Connecting-IP is believed ONLY from these ranges; from anywhere else it is ignored."
    printf '%s\n' "$v4" "$v6" | grep -E '^[0-9a-fA-F:.]+/[0-9]+$' | sed 's/^/set_real_ip_from /; s/$/;/'
    echo "real_ip_header CF-Connecting-IP;"
    echo "real_ip_recursive off;"
  } > "$REAL"
  say "  wrote $REAL ($n4 IPv4 + $n6 IPv6 ranges)"

  # 2. state dir, units, sync script; seed the wanted list from the current allowlist
  mkdir -p "$STATE"; chmod 755 "$STATE"
  put "$P/usr/local/sbin/mcm-adminunified-allow-sync"          /usr/local/sbin/mcm-adminunified-allow-sync 755
  put "$P/etc/systemd/system/mcm-adminunified-allow.service"   /etc/systemd/system/mcm-adminunified-allow.service 644
  put "$P/etc/systemd/system/mcm-adminunified-allow.path"      /etc/systemd/system/mcm-adminunified-allow.path 644
  if [ ! -f "$STATE/desired.json" ]; then
    python3 - "$STATE/desired.json" <<'EOF' || { restore_nginx; die "could not seed the allowlist - nginx restored"; }
import json, re, sys, datetime, ipaddress
src = open("/etc/nginx/conf.d/00-mcm-xff-allowlist.conf").read()
ips = []
for m in re.finditer(r"~\(\^\|,\\s\*\)((?:\d{1,3}\\\.){3}\d{1,3})\(,\|\$\)\s+1;", src):
    ip = m.group(1).replace("\\.", ".")
    ipaddress.ip_address(ip)
    if ip not in ips: ips.append(ip)
if len(ips) < 3:
    sys.exit("found only %d addresses in the existing allowlist - refusing to seed" % len(ips))
json.dump({"ips": ips, "updated_by": None, "updated_by_email": "seeded from the previous nginx allowlist",
           "updated_at": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%S.000Z")},
          open(sys.argv[1], "w"), indent=2)
print("  seeded %d addresses from the previous allowlist" % len(ips))
EOF
    chmod 644 "$STATE/desired.json"
  else
    say "  $STATE/desired.json already exists - keeping it"
  fi

  # 3. write the geo block (sync script tests nginx and rolls itself back), then start watching
  nginx -t >/dev/null 2>&1 || { restore_nginx; die "nginx rejects the real-IP file - restored, nothing else changed"; }
  systemctl daemon-reload
  systemctl start mcm-adminunified-allow.service || { restore_nginx; die "sync failed - restored. See: cat $STATE/status.json"; }
  systemctl enable --now mcm-adminunified-allow.path >/dev/null 2>&1
  say "  geo block: $(python3 -c "import json;print(json.load(open('$STATE/status.json'))['message'])")"

  # 4. point ONLY the admin-695 HTTPS server block at the new variable
  python3 - "$LB" <<'EOF' || { restore_nginx; die "could not patch the admin vhost - restored"; }
import re, sys
p = sys.argv[1]; s = open(p).read()
blocks = re.split(r"(?m)^(?=server \{)", s)
hits = 0
for i, b in enumerate(blocks):
    if "server_name admin-695.mycountrymobile.com;" in b and "$mcm_restricted_allow = 0" in b:
        blocks[i] = b.replace("$mcm_restricted_allow = 0", "$mcm_adminunified_allow = 0"); hits += 1
if hits != 1: sys.exit("expected to patch exactly one admin-695 block, found %d" % hits)
open(p, "w").write("".join(blocks)); print("  admin-695 now gated on $mcm_adminunified_allow")
EOF
  if ! nginx -t >/dev/null 2>&1; then restore_nginx; die "nginx -t failed after patching the admin vhost - restored"; fi
  nginx -s reload
  say "  nginx reloaded."
  say ""
  say "  NOW CHECK (from an address on the list, e.g. yours): open https://admin-695.mycountrymobile.com"
  say "  and the page under Security -> Master OTP -> Admin portal access. If admin shows 403:"
  say "     for f in $REAL $GEO $LB; do [ -e $BK\$f ] && cp -a $BK\$f \$f || rm -f \$f; done; nginx -t && nginx -s reload"
  say "  From a phone on mobile data (an address NOT on the list) it should still be 403."
fi
fi

# ------------------------------------------------------------------ D: call path
if wants D; then
head1 "D: call path (dialplan, queue, consent, campaign code + Lua + voicemail PIN + multiple registrations)"
say "  Replaces the code that routes every call. Already verified before this script was written:"
say "    - every staged Python file imports against 695's own sibling modules and returns HTTP 200 on 7 replayed"
say "      real/variant requests; all 5 Lua files compile inside FreeSWITCH; unit tests for the untouched modules pass."
say "  BEHAVIOUR THAT WILL CHANGE (this is unified's behaviour, on the copied tenant data):"
say "    - calls are recorded wherever the company/site/user/campaign recording policy says so (announcement WAV is present);"
say "    - G.729 is no longer offered on outbound legs; outbound legs get a 90 s ring limit and a 4 h hard cap;"
say "    - *97 voicemail runs the PIN check (users with no PIN keep the no-challenge path);"
say "    - a desk phone with no handset login no longer adds a bare user/<ext> leg (the browser fan-out survives)."
say "  11 of the OLD person_endpoints unit tests assert that last behaviour and will fail on the new code by design."
say "  Needs ZERO calls; rolls back automatically if a service will not start or answers with an error."
if ask "Install section D now (FreeSWITCH is idle)?" strict; then
  wait_idle
  FXA=/opt/fs-xml-api-1.2.5; QAS=/opt/queue-agent-service
  [ -d "$FXA" ] && [ -d "$QAS" ] || die "expected $FXA and $QAS"
  SOFIA=/etc/freeswitch/autoload_configs/sofia.conf.xml
  PEPPER=/etc/freeswitch/.voicemail-pin-pepper
  rollback_d() {
    say "  ROLLING BACK section D from $BK"
    for f in "$FXA"/{dialplan_service,queue_media,person_endpoints}.py "$QAS/queue_agent_service.py" \
             /etc/freeswitch/scripts/{callcenter-queue,cc_agent_leg,cc_answer_stamp,upload_recording}.lua "$SOFIA"; do
      [ -e "$BK$f" ] && cp -a "$BK$f" "$f"; done
    rm -f "$FXA/campaign_connect.py" "$FXA/consent_notice.py" /etc/freeswitch/scripts/verify-voicemail-pin.lua
    systemctl restart fs-xml-api queue-agent-service || true
  }
  backup "$FXA"/{dialplan_service,queue_media,person_endpoints,campaign_connect,consent_notice}.py "$QAS/queue_agent_service.py" \
         /etc/freeswitch/scripts/{callcenter-queue,cc_agent_leg,cc_answer_stamp,upload_recording,verify-voicemail-pin}.lua "$SOFIA" "$FXA/.env"

  # own voicemail-PIN pepper (unified's is a secret of theirs; this one only hashes PINs into dialplan XML)
  if [ ! -s "$PEPPER" ]; then ( umask 077; head -c 32 /dev/urandom | base64 > "$PEPPER" ); chmod 600 "$PEPPER"; say "  created this server's own voicemail PIN pepper"; fi

  # Lua first (read per call, so it is live the moment it lands; the dialplan that calls it follows in seconds)
  for l in callcenter-queue cc_agent_leg cc_answer_stamp upload_recording verify-voicemail-pin; do
    put "$LUA/$l.lua" "/etc/freeswitch/scripts/$l.lua" 755
  done
  for f in dialplan_service queue_media person_endpoints campaign_connect consent_notice; do
    put "$P/opt/fs-xml-api-1.2.5/$f.py" "$FXA/$f.py" 644
  done
  put "$P/opt/queue-agent-service/queue_agent_service.py" "$QAS/queue_agent_service.py" 644
  grep -q '^CAPTAIN_AI_SIP_URL=' "$FXA/.env" || { printf '\n# AI voice: 695 dials its OWN LiveKit SIP (mcm-livekit-sip), never a hosted one.\nCAPTAIN_AI_SIP_URL=127.0.0.1:6060\n' >> "$FXA/.env"; say "  set CAPTAIN_AI_SIP_URL=127.0.0.1:6060"; }

  # multiple registrations: one new line inside the INTERNAL profile only; our IPs and ACL are left alone
  python3 - "$SOFIA" <<'EOF' || { rollback_d; die "could not edit sofia.conf.xml - rolled back"; }
import re, sys, xml.etree.ElementTree as ET
p = sys.argv[1]; s = open(p).read()
i = s.index('<profile name="internal">'); j = s.index("</settings>", i)
if 'name="multiple-registrations"' in s[i:j]:
    print("  sofia: multiple-registrations already present"); sys.exit(0)
line = ('        <!-- keep every registration of a login (one per browser tab/device), so user/<login> reaches them all -->\n'
        '        <param name="multiple-registrations" value="true"/>\n      ')
s = s[:j] + line + s[j:]
ET.fromstring(s)   # must still be well-formed XML
open(p, "w").write(s); print("  sofia: added multiple-registrations to the internal profile")
EOF

  say "  restarting fs-xml-api and queue-agent-service..."
  systemctl restart fs-xml-api queue-agent-service
  sleep 6
  for u in fs-xml-api queue-agent-service; do
    [ "$(systemctl is-active $u)" = active ] || { journalctl -u $u --since '-1min' --no-pager | tail -5; rollback_d; die "$u did not come up - rolled back"; }
  done
  if journalctl -u fs-xml-api -u queue-agent-service --since '-40sec' --no-pager 2>/dev/null | grep -qE 'Traceback|"level": "fatal"'; then
    journalctl -u fs-xml-api -u queue-agent-service --since '-40sec' --no-pager | grep -E 'Traceback|fatal' | head -3
    rollback_d; die "the new code logged an error at start - rolled back"
  fi
  say "  both services active, no startup errors"
  # smoke: replay the newest real dialplan request FreeSWITCH sent (if the journal still has one)
  python3 - <<'EOF' || { rollback_d; die "the new dialplan service failed a real request - rolled back"; }
import json, subprocess, urllib.parse, urllib.request, sys
out = subprocess.run(["journalctl","-u","fs-xml-api","--since","-2 days","--no-pager","-o","cat"],capture_output=True,text=True).stdout
last = None
for line in out.splitlines():
    if '"dialplan request"' in line:
        try: last = json.loads(line[line.index("{"):]).get("params")
        except Exception: pass
if not last: print("  smoke: no logged dialplan request to replay - skipped"); sys.exit(0)
req = urllib.request.Request("http://127.0.0.1:9000/v1/dialplan", urllib.parse.urlencode(last).encode())
try:
    with urllib.request.urlopen(req, timeout=15) as r: body = r.read().decode("utf8", "replace"); code = r.status
except Exception as e: print("  smoke FAILED:", e); sys.exit(1)
n = body.count("<action ")
print("  smoke: real request replayed -> HTTP %s, %d actions" % (code, n)); sys.exit(0 if code == 200 and n > 0 else 1)
EOF
  say ""
  say "  The Lua scripts and Python are live. multiple-registrations needs the internal SIP profile restarted:"
  say "  that drops browser/desk registrations until they re-register (browsers: within 2 minutes)."
  if ask "Restart the internal SIP profile now? (FreeSWITCH is idle)" strict; then
    need_idle
    docker exec "$FS" fs_cli -x "sofia profile internal restart" | head -2
    sleep 8
    docker exec "$FS" fs_cli -x "sofia status" | grep -E "internal +profile|external-carrier|inbound"
    say "  registrations will refill as browsers reconnect:  docker exec $FS fs_cli -x 'sofia status profile internal reg' | grep 'Total items'"
  else
    say "  skipped. When idle:  docker exec $FS fs_cli -x 'sofia profile internal restart'"
  fi
  say ""
  say "  TO BACK OUT SECTION D:  restore from $BK (paths are kept), then:"
  say "     systemctl restart fs-xml-api queue-agent-service   (and the sofia restart above if you restarted it)"
  say "  Test a browser-to-browser call, an outbound call, a queue call and *97 before you leave."
fi
fi

# ------------------------------------------------------------------ E: LiveKit SIP media ports
if wants E; then
head1 "E: LiveKit SIP media ports"
Y=/opt/mcm-livekit/configs/livekit-sip.yaml
say "  livekit-sip uses UDP 10000-20000 for call audio. The Jitsi video bridge holds UDP 10000 and FreeSWITCH uses"
say "  16384-32768, so the first AI call would fight one of them. Moves it to 12000-16000 (2,000 calls' worth)."
if grep -q '^rtp_port: 10000-20000' "$Y" 2>/dev/null; then
  if ask "Change it and restart mcm-livekit-sip? (AI voice only; nothing else uses this container)"; then
    backup "$Y"
    sed -i 's/^rtp_port: 10000-20000/rtp_port: 12000-16000/' "$Y"
    docker restart mcm-livekit-sip >/dev/null; sleep 4
    say "  mcm-livekit-sip: $(docker inspect -f '{{.State.Status}}' mcm-livekit-sip), listening on 6060: $(ss -ltn | grep -c ':6060 ')"
    python3 /root/UCAAS/services-104/provision-livekit-sip.py | head -3
  fi
else
  say "  already changed (or the file differs) - nothing to do: $(grep -E '^rtp_port' "$Y" 2>/dev/null)"
fi
fi

# ------------------------------------------------------------------ F: carrier watchdog (opt-in)
if wants F; then
head1 "F: carrier trunk watchdog (opt-in)"
say "  Every 30 s it looks for FreeSWITCH's 'Cannot locate any authentication credentials' lockup on the"
say "  external-carrier profile. After ~90 s of it, with 0 channels and a 5 minute cool-down, it runs"
say "  'docker restart mcm-freeswitch'. It exists for one carrier's occasional 401 challenge; if nothing"
say "  like that happens here it does nothing. It is an AUTOMATIC RESTART of the call server - so default is no."
if ASSUME_YES=0 ask "Install the watchdog?" strict; then
  mkdir -p /var/lib/carrier-trunk-watchdog
  put "$P/opt/carrier-trunk-watchdog.sh" /opt/carrier-trunk-watchdog.sh 755
  put "$P/etc/systemd/system/carrier-trunk-watchdog.service" /etc/systemd/system/carrier-trunk-watchdog.service 644
  put "$P/etc/systemd/system/carrier-trunk-watchdog.timer"   /etc/systemd/system/carrier-trunk-watchdog.timer 644
  systemctl daemon-reload; systemctl enable --now carrier-trunk-watchdog.timer >/dev/null 2>&1
  say "  timer: $(systemctl is-active carrier-trunk-watchdog.timer)"
fi
fi

head1 "done"
say "  backups of everything replaced: $BK"
