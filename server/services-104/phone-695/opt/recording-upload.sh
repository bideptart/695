#!/usr/bin/env bash
# recording-upload.sh — HOST-SIDE recording uploader for this server.
#
# WHY: the FreeSWITCH container is a stripped busybox image with no curl and no
# package manager, so the in-container hangup-hook uploader (upload_recording.lua)
# fails on every call ("/usr/bin/curl: not found") and .wav files strand in
# /opt/call-recordings/tmp/. The host HAS curl 8.5.0, so we run the identical
# 3-step presigned upload here instead. Mirrors the working cdr-ingest pattern.
#
#   bash recording-upload.sh              # DRY RUN: list what would upload, do nothing
#   bash recording-upload.sh --apply      # actually upload (and delete on success)
#   bash recording-upload.sh --apply --one <call_uuid>   # process a single file (safe first test)
#
# Idempotent: a successfully uploaded+linked file is deleted; failures are kept.
# Reads all endpoints/keys from the SAME config.lua the Lua hook uses, so no
# secret is hardcoded here and it can never drift from the real config.
set -uo pipefail

CFG="/etc/freeswitch/scripts/config.lua"
TMPDIR="/opt/call-recordings/tmp"
CDRDIR="/opt/call-recordings/cdr"          # processed/ holds company_uuid per call
MIN_AGE_SECONDS=30                          # skip recordings still being written
MIN_SIZE=4096                               # same silence threshold as the Lua hook
APPLY=0; ONE=""
while [ $# -gt 0 ]; do
  case "$1" in
    --apply) APPLY=1; shift;;
    --one) ONE="$2"; shift 2;;
    *) echo "unknown arg: $1"; exit 2;;
  esac
done

command -v curl >/dev/null || { echo "FAIL: host curl not found"; exit 3; }
[ -f "$CFG" ] || { echo "FAIL: $CFG not found"; exit 3; }

# Pull config values from config.lua (var = "value")
luaval() { grep -oP "^\\s*$1\\s*=\\s*\"\\K[^\"]+" "$CFG" 2>/dev/null | head -1; }
# Addresses come from config.lua, but can be overridden via env — needed because
# the config's public fs_internal_api_addr (api.mycountrymobile.com/api/internal)
# has no /api/internal route, while default-api serves it directly on :3000.
#   MEDIA_ADDR=http://127.0.0.1:3000/api/media \
#   INTERNAL_ADDR=http://127.0.0.1:3000/api/internal bash recording-upload.sh ...
# Default to default-api on localhost:3000 — PROVEN to serve both routes. The
# config.lua public addresses are NOT used by default because its
# fs_internal_api_addr (api.mycountrymobile.com/api/internal) has no such route
# (nginx has no /api/internal location) → the historical 404. Override via env.
MEDIA_ADDR="${MEDIA_ADDR:-http://127.0.0.1:3000/api/media}"
INTERNAL_ADDR="${INTERNAL_ADDR:-http://127.0.0.1:3000/api/internal}"
KEY=$(luaval fs_internal_key)
[ -n "$MEDIA_ADDR" ] && [ -n "$INTERNAL_ADDR" ] && [ -n "$KEY" ] || {
  echo "FAIL: could not read fs_media_api_addr / fs_internal_api_addr / fs_internal_key from $CFG"; exit 3; }

echo "media api : $MEDIA_ADDR"
echo "internal  : $INTERNAL_ADDR"
echo "mode      : $([ "$APPLY" = 1 ] && echo APPLY || echo 'DRY RUN')"
echo

# Find the company_uuid for a call from its CDR (a_<uuid>.cdr.xml under cdr/**)
company_for() {
  local uuid="$1" f
  # The switch's hangup hook (upload_recording.lua) drops <uuid>.wav.company
  # next to the recording naming the company it belongs to. Prefer it: it is
  # right at hangup, while the CDR this used to depend on is written by another
  # service on its own timer and is simply absent while that service is down.
  # Trusted only after it looks like a uuid - it is still a file on disk.
  local side="$TMPDIR/$uuid.wav.company" fromside
  if [ -f "$side" ]; then
    fromside=$(tr -d ' \t\r\n' < "$side" 2>/dev/null | head -c 36)
    if printf '%s' "$fromside" | grep -qE '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'; then
      echo "$fromside"; return 0
    fi
    echo "  [$uuid] company file present but not a uuid - ignoring it" >&2
  fi
  for f in "$CDRDIR"/processed/a_"$uuid".cdr.xml "$CDRDIR"/a_"$uuid".cdr.xml \
           "$CDRDIR"/processed/*"$uuid"*.cdr.xml; do
    [ -f "$f" ] || continue
    # The CDR is XML: <company_uuid>…</company_uuid>. (The old pattern looked
    # for company_uuid=… and matched nothing, which stranded every recording.)
    local found
    found=$(grep -oE '<company_uuid>[0-9a-f-]{36}' "$f" 2>/dev/null | head -1 | cut -d'>' -f2)
    [ -n "$found" ] && { echo "$found"; return 0; }
  done
  return 1
}

upload_one() {  # $1 = full path to wav
  local path="$1" uuid company ask result url fname code attach
  uuid="$(basename "$path" .wav)"

  local size; size=$(stat -c %s "$path" 2>/dev/null || echo 0)
  if [ "$size" -lt "$MIN_SIZE" ]; then
    echo "  [$uuid] only ${size}B (silence/truncated) — would discard"
    [ "$APPLY" = 1 ] && rm -f "$path" "$path.company"
    return 0
  fi

  company="$(company_for "$uuid")"
  if [ -z "$company" ]; then
    # No CDR names a company for this call. A fresh file may still get its CDR
    # (cdr-ingest runs every 10 s), so keep retrying for two days. After that
    # nothing will ever place it: move it aside once, so the timer stops
    # re-reporting it every minute, and leave it on disk for a human.
    if [ "$APPLY" = 1 ] && [ -n "$(find "$path" -mtime +2 2>/dev/null)" ]; then
      mkdir -p "$TMPDIR/unresolved"
      mv -f "$path" "$TMPDIR/unresolved/"
      [ -f "$path.company" ] && mv -f "$path.company" "$TMPDIR/unresolved/"
      echo "  [$uuid] UNRESOLVED — no CDR after 2 days, moved to $TMPDIR/unresolved/ (not deleted)"
      return 2
    fi
    echo "  [$uuid] SKIP — no company_uuid found in CDRs (kept for retry)"
    return 2
  fi

  if [ "$APPLY" != 1 ]; then
    echo "  [$uuid] would upload (${size}B, company=$company)"
    return 0
  fi

  # 1) ask for a presigned URL
  ask=$(curl -s --max-time 30 -X POST "$MEDIA_ADDR/direct/upload/url" \
        -H 'Content-Type: application/json' \
        -H "Authorization: Bearer $KEY" \
        -d "{\"uuid\":\"$company\",\"type\":\"recording\",\"file_name\":\"$uuid.wav\"}")
  # result lives at data.data.result or data.result
  url=$(printf '%s' "$ask" | grep -oP '"url"\s*:\s*"\K[^"]+' | head -1)
  fname=$(printf '%s' "$ask" | grep -oP '"file_name"\s*:\s*"\K[^"]+' | head -1)
  if [ -z "$url" ] || [ -z "$fname" ]; then
    echo "  [$uuid] ERR — no upload url in response (kept). resp: $(printf '%s' "$ask" | head -c 160)"
    return 1
  fi

  # 2) PUT the file (-f: non-2xx is an error, not a written error page)
  code=$(curl -s -f --max-time 300 -X PUT "$url" \
         -H 'Content-Type: audio/wav' -T "$path" -o /dev/null -w '%{http_code}')
  if ! printf '%s' "$code" | grep -qE '^2[0-9][0-9]$'; then
    echo "  [$uuid] ERR — storage refused (http $code) — file KEPT at $path"
    return 1
  fi

  # 3) link it to the call
  attach=$(curl -s --max-time 30 -X POST "$INTERNAL_ADDR/call-recording" \
           -H 'Content-Type: application/json' \
           -H "Authorization: Bearer $KEY" \
           -d "{\"call_uuid\":\"$uuid\",\"company_uuid\":\"$company\",\"file_name\":\"$fname\"}")
  if printf '%s' "$attach" | grep -q '"success":true'; then
    echo "  [$uuid] OK — stored and linked"
    # Transcription + call monitoring (9 Sep 2026): Company > Phone rules
    # decides; the script prints what it did and never changes the outcome
    # above. Runs before the local file is removed because it needs the audio.
    MEDIA_ADDR="$MEDIA_ADDR" INTERNAL_ADDR="$INTERNAL_ADDR" KEY="$KEY" \
      timeout 400 python3 /opt/call-transcribe.py "$path" "$uuid" "$company" "$fname" 2>&1 || true
    rm -f "$path" "$path.company"
    return 0
  else
    # DO NOT delete on link failure in a backfill. Unlike the live hook, here a
    # 404/again-and-again link failure would orphan the file in storage AND lose
    # the local copy. Keep it so it can be re-linked once the endpoint is fixed.
    echo "  [$uuid] KEPT — uploaded to storage but link failed (file NOT deleted): $(printf '%s' "$attach" | head -c 120)"
    return 1
  fi
}

# ---------------------------------------------------------------------------
# Voicemails. save-voicemail.lua records a caller's message to
#   /opt/call-recordings/storage/voicemail/default/<company_uuid>/msg_<call uuid>.wav
# and nothing ever moved it on: the Voicemails tab reads the call log's
# is_voicemail flag and recording_file, so every message stayed invisible.
# Same three-step upload as a recording, then the link marks the call as a
# voicemail. The .wav is KEPT in place (the phone-side mailbox reads it from
# disk); a sidecar <file>.uploaded says it has been done.
# ---------------------------------------------------------------------------
VMDIR="/opt/call-recordings/storage/voicemail/default"
upload_voicemail() {  # $1 = full path to msg_<uuid>.wav
  local path="$1" company uuid ask url fname code attach size
  company="$(basename "$(dirname "$path")")"
  uuid="$(basename "$path" .wav)"; uuid="${uuid#msg_}"
  size=$(stat -c %s "$path" 2>/dev/null || echo 0)
  if [ "$size" -lt "$MIN_SIZE" ]; then
    echo "  [vm $uuid] only ${size}B — skipped (not marked)"
    return 2
  fi
  if ! printf '%s' "$company" | grep -qE '^[0-9a-f-]{36}$'; then
    echo "  [vm $uuid] folder $company is not a company uuid — skipped"
    return 2
  fi
  if [ "$APPLY" != 1 ]; then
    echo "  [vm $uuid] would upload (${size}B, company=$company)"
    return 0
  fi
  ask=$(curl -s --max-time 30 -X POST "$MEDIA_ADDR/direct/upload/url"         -H 'Content-Type: application/json' -H "Authorization: Bearer $KEY"         -d "{\"uuid\":\"$company\",\"type\":\"recording\",\"file_name\":\"msg_$uuid.wav\"}")
  url=$(printf '%s' "$ask" | grep -oP '"url"\s*:\s*"\K[^"]+' | head -1)
  fname=$(printf '%s' "$ask" | grep -oP '"file_name"\s*:\s*"\K[^"]+' | head -1)
  if [ -z "$url" ] || [ -z "$fname" ]; then
    echo "  [vm $uuid] ERR — no upload url (kept). resp: $(printf '%s' "$ask" | head -c 160)"
    return 1
  fi
  code=$(curl -s -f --max-time 300 -X PUT "$url" -H 'Content-Type: audio/wav' -T "$path" -o /dev/null -w '%{http_code}')
  if ! printf '%s' "$code" | grep -qE '^2[0-9][0-9]$'; then
    echo "  [vm $uuid] ERR — storage refused (http $code) — kept"
    return 1
  fi
  attach=$(curl -s --max-time 30 -X POST "$INTERNAL_ADDR/call-recording"            -H 'Content-Type: application/json' -H "Authorization: Bearer $KEY"            -d "{\"call_uuid\":\"$uuid\",\"company_uuid\":\"$company\",\"file_name\":\"$fname\",\"is_voicemail\":true}")
  if printf '%s' "$attach" | grep -q '"success":true'; then
    touch "$path.uploaded"
    echo "  [vm $uuid] OK — stored and marked as voicemail"
    # Transcribe and email (5 Sep 2026). Never changes the outcome above: the
    # message is already stored and linked; this prints what it managed to do.
    MEDIA_ADDR="$MEDIA_ADDR" INTERNAL_ADDR="$INTERNAL_ADDR" KEY="$KEY" \
      timeout 180 python3 /opt/voicemail-process.py "$path" "$uuid" "$company" "$fname" 2>&1 || true
    return 0
  fi
  echo "  [vm $uuid] KEPT — uploaded but link failed: $(printf '%s' "$attach" | head -c 120)"
  return 1
}

vm_ok=0; vm_fail=0; vm_skip=0
if [ -z "$ONE" ] && [ -d "$VMDIR" ]; then
  while IFS= read -r f; do
    [ -f "$f.uploaded" ] && continue
    upload_voicemail "$f"; rc=$?
    case "$rc" in 0) vm_ok=$((vm_ok+1));; 2) vm_skip=$((vm_skip+1));; *) vm_fail=$((vm_fail+1));; esac
  done < <(find "$VMDIR" -mindepth 2 -maxdepth 2 -name 'msg_*.wav' -type f -mmin +1 2>/dev/null | sort)
  echo "voicemails: ok=$vm_ok skipped=$vm_skip failed=$vm_fail"
fi

# A company file whose recording is long gone is cruft. Two days is the same
# patience the unresolved rule uses, so nothing in flight is ever swept.
if [ "$APPLY" = 1 ]; then
  while IFS= read -r s; do
    [ -f "${s%.company}" ] || rm -f "$s"
  done < <(find "$TMPDIR" -maxdepth 1 -name '*.wav.company' -type f -mtime +2 2>/dev/null)
fi

# Build the work list
if [ -n "$ONE" ]; then
  FILES=("$TMPDIR/$ONE.wav")
else
  mapfile -t FILES < <(find "$TMPDIR" -maxdepth 1 -name '*.wav' -type f \
                        -mmin +$(awk "BEGIN{print $MIN_AGE_SECONDS/60}") 2>/dev/null | sort)
fi
[ "${#FILES[@]}" -eq 0 ] && { echo "no eligible .wav files in $TMPDIR"; exit 0; }

echo "eligible files: ${#FILES[@]}"
ok=0; fail=0; skipped=0
for f in "${FILES[@]}"; do
  [ -f "$f" ] || { echo "  (missing: $f)"; continue; }
  upload_one "$f"; rc=$?
  case "$rc" in 0) ok=$((ok+1));; 2) skipped=$((skipped+1));; *) fail=$((fail+1));; esac
done
echo
echo "done. ok=$ok  skipped(no CDR yet)=$skipped  failed=$fail"
[ "$APPLY" != 1 ] && echo "DRY RUN — nothing uploaded. Re-run with --apply (test one first: --apply --one <uuid>)."
# Only a real upload/link error is a failure for systemd. A file that is merely
# waiting for its CDR is normal and must not mark the unit failed every minute.
[ "$fail" -eq 0 ] && [ "${vm_fail:-0}" -eq 0 ]
