"""Prove patch_stageB_timers.py on a COPY of the live campaign-api bundle:
apply, apply again (idempotent), then decode every webpack eval("...") module
that carries a changed anchor and node --check its JavaScript, and grep the
Joi rule name the bundle uses for joi."""
import json, re, shutil, subprocess, sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
LIVE = HERE / "stageB-campaign-live-index.js"
COPY = HERE / "stageB-campaign-patched-index.js"
# AUDIT D-A8: this was an absolute path into an agent worktree that no longer
# exists, so this harness read a patcher that was not there and proved nothing.
PATCH = HERE.parent / "patch_stageB_timers.py"
if not PATCH.is_file():
    raise SystemExit(f"REFUSED: {PATCH} is not there, so there is nothing to prove.")
# The live campaign-api bundle is not committed (it is a large replica of a
# running service). Say so rather than raising FileNotFoundError from inside
# shutil, which reads as a broken harness rather than a missing input.
if not LIVE.is_file():
    raise SystemExit(
        f"REFUSED: {LIVE.name} is not in this tree.\n"
        "         Put a copy of campaign-api's live bundle beside this script to run it.\n"
        "         NOT RUN, NOT PASSED. This harness is not in the core gate."
    )

shutil.copy(LIVE, COPY)
print("== --check"); print(subprocess.run([sys.executable, str(PATCH), "--check", str(COPY)], capture_output=True, text=True).stdout.strip())
print("== apply"); print(subprocess.run([sys.executable, str(PATCH), str(COPY)], capture_output=True, text=True).stdout.strip())
print("== again"); print(subprocess.run([sys.executable, str(PATCH), str(COPY)], capture_output=True, text=True).stdout.strip())
src = COPY.read_text(encoding="utf-8")
markers = ["static reservationWindowSeconds(dialerSetting)", "const dueNow = { $not: { $gt: now } };", "startExecutionDate: { $not: { $gt: now } },\\n            $and: [", "contact_retry: joi_1.default.any().forbidden()"]
checked = 0
for m in re.finditer(r'eval\("((?:[^"\\]|\\.)*)"\)', src):
    body = m.group(1)
    if not any(mk in body for mk in markers):
        continue
    raw = HERE / f"stageB-module-{checked}.raw"
    raw.write_text(body, encoding="utf-8")
    # Decode the JS string literal the way the engine would, then compile the
    # module text without running it (vm.Script parses only).
    node_src = (
        "const fs=require('fs'),vm=require('vm');"
        "const body=fs.readFileSync(process.argv[1],'utf8');"
        "const js=new Function('return \"'+body+'\"')();"
        "const name=(js.match(/sourceURL=webpack:\\/\\/[^\\n]*/)||['?'])[0];"
        "try{new vm.Script(js);console.log('module',name,'-> syntax ok');}catch(e){console.log('module',name,'-> SYNTAX ERROR',e.message);process.exit(1);}"
        "if(js.includes('campaignTimerRules'))console.log('  joi import in that module:',js.includes('joi_1.default'),'| forbidden rule present:',js.includes('contact_retry: joi_1.default.any().forbidden()'));"
    )
    r = subprocess.run(["node", "-e", node_src, str(raw)], capture_output=True, text=True)
    print(r.stdout.strip() or r.stderr[:400])
    checked += 1
print("modules checked:", checked)
print("md5 live/patched:")
subprocess.run(["md5sum", str(LIVE), str(COPY)])
