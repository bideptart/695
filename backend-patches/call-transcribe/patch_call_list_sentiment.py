#!/usr/bin/env python3
"""Call log rows carry the monitoring sentiment (9 Sep 2026).

Anchored, idempotent patch of tenant-api dist/repositories/CallListRepository.js
(a PROD-AHEAD file: never replace it whole). Adds `sentiment` and `sentiment_score`
to the columns the call log list selects, so the Status column can show the
monitoring verdict. Dry run by default.

    python3 patch_call_list_sentiment.py [path] [--apply]   then  pm2 restart tenant-api
"""
import hashlib, shutil, sys, time
PATH = next((a for a in sys.argv[1:] if not a.startswith("--")), "/var/www/prod/tenant-api/dist/repositories/CallListRepository.js")
ANCHOR = '                    "status", "transcript_file", "members", "digits_dialed", "seen_at",\n                    "ai_session_id", "ai_agent_id",\n'
NEW = ANCHOR + '                    "sentiment", "sentiment_score",\n'
def md5(p): return hashlib.md5(open(p, "rb").read()).hexdigest()
s = open(PATH, encoding="utf-8").read(); print("file:", PATH, "md5:", md5(PATH))
if NEW in s: print("already applied"); sys.exit(0)
# Two lists carry these columns: the Reports call log (getCallListNew) and the
# Phone page list (getPhoneCallList). Both get the verdict.
if s.count(ANCHOR) != 2: print("FAIL: anchor found", s.count(ANCHOR), "times, expected 2"); sys.exit(2)
out = s.replace(ANCHOR, NEW); print("  [ ok ] attributes anchor; size change %+d" % (len(out) - len(s)))
if "--apply" not in sys.argv: print("DRY RUN. Nothing written."); sys.exit(0)
bak = "%s.bak-sentiment-%s" % (PATH, time.strftime("%Y%m%d-%H%M%S")); shutil.copy2(PATH, bak)
open(PATH, "w", encoding="utf-8").write(out); print("applied; backup", bak, "md5 now", md5(PATH))
