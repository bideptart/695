#!/usr/bin/env python3
"""Mount /api/internal/call-transcribe and /api/internal/call-monitor (9 Sep 2026).

Anchored, idempotent patch of default-api's dist/routers/internalRoute.js.
The controller file CallTranscribe.js from this folder must first be copied to
dist/controllers/CallTranscribe/index.js. Dry run by default.

    python3 patch_call_transcribe_route.py [path] [--apply]   then  pm2 restart default-api
"""
import hashlib, shutil, sys, time
PATH = next((a for a in sys.argv[1:] if not a.startswith("--")), "/var/www/prod/default-api/dist/routers/internalRoute.js")
ANCHOR = "exports.default = internalRoute;\n"
ADD = ('/* Call transcription and call monitoring: the switch\'s uploader posts each\n'
       '   finished recording here; Company > Phone rules decides whether anything\n'
       '   happens. See controllers/CallTranscribe. */\n'
       'const CallTranscribe_1 = __importDefault(require("../controllers/CallTranscribe"));\n'
       'internalRoute.post("/call-transcribe", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(CallTranscribe_1.default.transcribe));\n'
       'internalRoute.post("/call-monitor", PrivateCallAuth_1.PrivateCallAuth, (0, responseHelper_1.catchErrors)(CallTranscribe_1.default.monitor));\n')
def md5(p): return hashlib.md5(open(p, "rb").read()).hexdigest()
s = open(PATH, encoding="utf-8").read(); print("file:", PATH, "md5:", md5(PATH))
if "call-transcribe" in s: print("already applied"); sys.exit(0)
if s.count(ANCHOR) != 1: print("FAIL: anchor found", s.count(ANCHOR), "times"); sys.exit(2)
out = s.replace(ANCHOR, ADD + ANCHOR, 1); print("  [ ok ] route anchor; size change %+d" % (len(out) - len(s)))
if "--apply" not in sys.argv: print("DRY RUN. Nothing written."); sys.exit(0)
bak = "%s.bak-call-transcribe-%s" % (PATH, time.strftime("%Y%m%d-%H%M%S")); shutil.copy2(PATH, bak)
open(PATH, "w", encoding="utf-8").write(out); print("applied; backup", bak, "md5 now", md5(PATH))
