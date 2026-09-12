#!/usr/bin/env python3
"""After a call recording is stored and linked, hand it to /opt/call-transcribe.py (9 Sep 2026).

Anchored, idempotent patch of /opt/recording-upload.sh on mcm-new. Dry run by default.
    python3 patch_recording_upload.py [path] [--apply]
"""
import hashlib, shutil, sys, time
PATH = next((a for a in sys.argv[1:] if not a.startswith("--")), "/opt/recording-upload.sh")
ANCHOR = ('  if printf \'%s\' "$attach" | grep -q \'"success":true\'; then\n'
          '    rm -f "$path"\n'
          '    echo "  [$uuid] OK — stored and linked"\n')
NEW = ('  if printf \'%s\' "$attach" | grep -q \'"success":true\'; then\n'
       '    echo "  [$uuid] OK — stored and linked"\n'
       '    # Transcription + call monitoring (9 Sep 2026): Company > Phone rules\n'
       '    # decides; the script prints what it did and never changes the outcome\n'
       '    # above. Runs before the local file is removed because it needs the audio.\n'
       '    MEDIA_ADDR="$MEDIA_ADDR" INTERNAL_ADDR="$INTERNAL_ADDR" KEY="$KEY" \\\n'
       '      timeout 400 python3 /opt/call-transcribe.py "$path" "$uuid" "$company" "$fname" 2>&1 || true\n'
       '    rm -f "$path"\n')
def md5(p): return hashlib.md5(open(p, "rb").read()).hexdigest()
s = open(PATH, encoding="utf-8").read(); print("file:", PATH, "md5:", md5(PATH))
if "call-transcribe.py" in s: print("already applied"); sys.exit(0)
if s.count(ANCHOR) != 1: print("FAIL: anchor found", s.count(ANCHOR), "times"); sys.exit(2)
out = s.replace(ANCHOR, NEW, 1); print("  [ ok ] uploader anchor; size change %+d" % (len(out) - len(s)))
if "--apply" not in sys.argv: print("DRY RUN. Nothing written."); sys.exit(0)
bak = "%s.bak-transcribe-%s" % (PATH, time.strftime("%Y%m%d-%H%M%S")); shutil.copy2(PATH, bak)
open(PATH, "w", encoding="utf-8").write(out); print("applied; backup", bak, "md5 now", md5(PATH))
