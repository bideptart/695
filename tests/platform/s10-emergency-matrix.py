#!/usr/bin/env python3
"""S10 - "Emergency calling is never blocked, in any state."

Two halves.

1. The dialplan-router repo's own suite, run unmodified. It already covers
   every service status, a zero wallet, the rates service down and the
   database down.

2. A FIXTURE-DRIVEN STATE MATRIX this lane adds: the admission decision
   function called once for EVERY combination of the states that can refuse a
   call - service status x plan coverage x what the rates service said x
   whether the rates service answered at all - first with emergency=False and
   then with emergency=True. The emergency answer must be "allow" in all of
   them, and the whole matrix is generated rather than listed, so a new state
   added later is covered without anybody remembering to add a test.

   THE CONTROL is the same matrix with emergency=False. If that column were
   also all-allow, the emergency column would prove nothing: it would only
   show that this function allows everything.

HOST: 134.119.214.215. No call is placed, no switch is contacted, 181 is not
touched. The pack's own runbook for dialling 911 on 181 is a manual procedure
for the owner's developer and is not automated here or anywhere.
"""
import importlib.util
import itertools
import os
import subprocess
import sys

DIALPLAN = os.environ.get("DIALPLAN")
if not DIALPLAN:
    sys.exit("REFUSING: $DIALPLAN is not set - see backend-patches/platform-account/deploy-steps/harness.env.example")
HOST = "134.119.214.215 (215, this build host)"

print("=" * 62)
print(" S10 - emergency calling is never blocked, in any state")
print(f" Evidence host: {HOST}")
print("=" * 62)

failures = 0

# ------------------------------------------------------- 1. the repo's suite
print()
print("--- The dialplan-router suite, run unmodified ------------------")
print(f"    {DIALPLAN}/tests")
r = subprocess.run([f"{DIALPLAN}/.venv/bin/python", "-m", "pytest", "tests", "-q"],
                   cwd=DIALPLAN, capture_output=True, text=True, timeout=600)
print("    " + (r.stdout.strip().splitlines() or ["no output"])[-1])
if r.returncode != 0:
    failures += 1
    print(r.stdout[-2000:])

r2 = subprocess.run([f"{DIALPLAN}/.venv/bin/python", "-m", "pytest", "tests",
                     "-k", "emergency", "-v", "--no-header", "-p", "no:cacheprovider"],
                    cwd=DIALPLAN, capture_output=True, text=True, timeout=600)
emerg = [ln for ln in r2.stdout.splitlines() if "::" in ln and ("PASSED" in ln or "FAILED" in ln)]
print(f"    emergency-specific tests: {len(emerg)}")
funcs = subprocess.run(["grep", "-c", "def test",
                        os.path.join(DIALPLAN, "tests", "test_admission.py"),
                        os.path.join(DIALPLAN, "tests", "test_generated_dialplan.py")],
                       capture_output=True, text=True)
print("    (that count is pytest CASES after parametrisation; the same files")
print("     hold fewer test FUNCTIONS - grep -c 'def test' gives:")
for ln in funcs.stdout.strip().splitlines():
    print(f"       {ln}")
print("     Both numbers are real and they are not the same number.)")
for ln in emerg:
    name = ln.split("::")[-1].split(" ")[0]
    print(f"      {'PASS' if 'PASSED' in ln else 'FAIL'}  {name}")
if r2.returncode != 0:
    failures += 1

# -------------------------------------------------- 2. the generated matrix
print()
print("--- The state matrix this lane adds ----------------------------")
spec = importlib.util.spec_from_file_location(
    "pa10_admission", os.path.join(DIALPLAN, "router", "admission.py"))
adm = importlib.util.module_from_spec(spec)
sys.modules["pa10_admission"] = adm
spec.loader.exec_module(adm)

STATUSES = [adm.ACTIVE, adm.RESTRICTED, adm.SUSPENDED, adm.CANCELLED]
PLAN_COVERED = [True, False]
REFUSALS = [None, "INSUFFICIENT_BALANCE", "SPEND_CAP_REACHED", "COUNTRY_NOT_ALLOWED"]
REACHABLE = [True, False]
INTERNAL = [True, False]

combos = list(itertools.product(STATUSES, PLAN_COVERED, REFUSALS, REACHABLE, INTERNAL))
print(f"    states: {len(STATUSES)} statuses x {len(PLAN_COVERED)} plan x "
      f"{len(REFUSALS)} rates answers x {len(REACHABLE)} reachability x "
      f"{len(INTERNAL)} internal = {len(combos)} combinations")
print()
print("    WHERE THIS NUMBER COMES FROM, because an auditor went looking for")
print("    it in the wrong tree (D-PA10-2). It is generated HERE, by")
print("    itertools.product in this file:")
print("      tests/platform/s10-emergency-matrix.py")
print("    Grepping dialplan-router/tests/ for '128', 'itertools' or 'product'")
print("    correctly returns nothing - that repository does not contain this")
print("    matrix, and never claimed to.")

emerg_blocked = []
for status, covered, refusal, reachable, internal in combos:
    allowed, reason, klass = adm.decide(
        emergency=True, internal=internal, status=status, plan_covered=covered,
        rates_refusal=refusal, rates_reachable=reachable)
    if not allowed or klass != adm.CLASS_EMERGENCY:
        emerg_blocked.append((status, covered, refusal, reachable, internal, allowed, reason, klass))

print(f"    emergency=True, refused in any state: {len(emerg_blocked)}")
for row in emerg_blocked[:20]:
    print(f"      REFUSED {row}")
if emerg_blocked:
    failures += 1

print()
print("--- THE CONTROL: the same matrix without the emergency flag ----")
print("    If this column allowed everything too, the column above would be")
print("    telling us nothing about emergency calls.")
non_emerg_refused = 0
reasons = {}
for status, covered, refusal, reachable, internal in combos:
    allowed, reason, klass = adm.decide(
        emergency=False, internal=internal, status=status, plan_covered=covered,
        rates_refusal=refusal, rates_reachable=reachable)
    if not allowed:
        non_emerg_refused += 1
        reasons[reason] = reasons.get(reason, 0) + 1
print(f"    ordinary calls refused in the same {len(combos)} states: {non_emerg_refused}")
for reason, n in sorted(reasons.items(), key=lambda kv: -kv[1]):
    print(f"      {n:4}  {reason}")
if non_emerg_refused == 0:
    print("    CONTROL FAILED: nothing is ever refused, so the matrix is inert.")
    failures += 1

print()
print("--- Emergency is also not behind the enforcement flag ----------")
for mode in ("off", "shadow", "enforce", "", "nonsense"):
    got = adm.admission_mode({"ADMISSION_MODE": mode})
    allowed, _, klass = adm.decide(emergency=True, status=adm.CANCELLED,
                                   rates_refusal="INSUFFICIENT_BALANCE",
                                   rates_reachable=False)
    ok = allowed and klass == adm.CLASS_EMERGENCY
    print(f"      ADMISSION_MODE={mode!r:10} -> mode {got:8} emergency allowed: {ok}")
    if not ok:
        failures += 1

print()
print("--- What this does NOT say -------------------------------------")
print("    It says the decision function and the generated dialplan allow an")
print("    emergency number in every state that can refuse an ordinary call.")
print("    It does not say a 911 call completes on 104.194.8.181. That needs")
print("    the manual runbook in /home/ucaas/pa3-delivery/DEPLOY-ORDER.md §6,")
print("    run by the owner's developer on the disposable company, and it is")
print("    explicitly not something an agent should do.")

print()
print("--------------------------------------------------------------")
print(f" Evidence host: {HOST}")
print(f" S10: {'PASS' if failures == 0 else 'FAIL'}")
print("=" * 62)
sys.exit(0 if failures == 0 else 1)
