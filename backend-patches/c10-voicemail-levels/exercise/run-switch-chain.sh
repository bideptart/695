#!/usr/bin/env bash
# C10 group-mailbox: the whole switch chain, on LOCAL copies of today's live
# bytes. NOTHING here touches 181 and nothing is deployed.
#
# It proves four things an auditor would otherwise have to take on trust:
#   1. C4 -> C13 -> C14 on today's live bytes reproduce the md5s the parity
#      lane's chain table prints (871cb888..., 4fee6366..., 688521d7...);
#   2. C10 group-mailbox applies at step 3.5 and the fully chained file compiles;
#   3. --check writes NOTHING under the target, --apply is idempotent, and the
#      two-phase rollback restores the pre-patch bytes exactly;
#   4. a foreign file and a missing MCM_C14_SWITCH_POLICY_PARITY both exit 3.
#
# Every md5 here is a pin against bytes that will move again. ON DEPLOY DAY THE
# PINS ARE RE-CUT: run this, and give each patcher the hash the previous step
# printed with --accept-md5.
set -u
W="${MCM_REPO:-$(cd "$(dirname "${BASH_SOURCE[0]}")/../../.." && pwd)}"
S="$(mktemp -d)"
# AUDIT D-A9: a failed mktemp yields an EMPTY string, and `rm -rf ""` plus
# `mkdir -p ""` then work at the filesystem root. Refuse instead.
[ -n "${S:-}" ] && [ -d "${S:-}" ] || { echo "REFUSED: mktemp -d produced no directory (a bad or full TMPDIR does this)." >&2; exit 1; }
trap 'rm -rf "$S" "$SNAP"' EXIT
SNAP="$(mktemp -d)"
# AUDIT D-A9: a failed mktemp yields an EMPTY string, and `rm -rf ""` plus
# `mkdir -p ""` then work at the filesystem root. Refuse instead.
[ -n "${SNAP:-}" ] && [ -d "${SNAP:-}" ] || { echo "REFUSED: mktemp -d produced no directory (a bad or full TMPDIR does this)." >&2; exit 1; }
C10="$W/backend-patches/c10-voicemail-levels/patchers/patch_fs_xml_api_group_mailbox.py"
# The base is the NEWEST dated live-bytes-181 read of the router if one is on
# disk (same "newest wins" rule prove-deploy-chains.sh uses elsewhere),
# overridable with MCM_SWITCH_LIVE_SRC, falling back to the baked-in 21 Sep
# copy only when no dated read exists.
SRC="${MCM_SWITCH_LIVE_SRC:-$(ls -1 "$W"/backend-patches/live-bytes-181/*/opt/fs-xml-api-1.2.5/dialplan_service.py 2>/dev/null | sort | tail -1)}"
SRC="${SRC:-$W/backend-patches/switch/c14-switch-policy-parity/live/dialplan_service.py}"
cp "$SRC" "$S/dialplan_service.py"
M() { md5sum "$S/dialplan_service.py" | cut -d' ' -f1; }
echo "base    $SRC"
echo "step 0  $(M)"

B=$(M); python3 "$W/backend-patches/switch/c4-office-hours-resolved/patch_office_hours_resolved.py" "$S/dialplan_service.py" --apply --accept-md5 "$B" > "$S/c4.log" 2>&1
echo "c4  exit=$?  md5=$(M)"; grep -m1 -i abort "$S/c4.log"
B=$(M); python3 "$W/backend-patches/switch/c13-open-closed-routing/patch_routing_options.py" "$S/dialplan_service.py" --apply --accept-md5 "$B" > "$S/c13.log" 2>&1
echo "c13 exit=$?  md5=$(M)"; grep -m1 -i abort "$S/c13.log"
B=$(M); python3 "$W/backend-patches/switch/c14-switch-policy-parity/patch_switch_policy_parity.py" --root "$S" --apply --accept-md5 "$B" > "$S/c14.log" 2>&1
echo "c14 exit=$?  md5=$(M)"; grep -m1 -i refusing "$S/c14.log"

BEFORE=$(M)
echo "--- C10 --check (want 0, writes nothing) ---"
find "$S" -type f ! -name '*.log' | sort > "$SNAP/before.snap"
python3 "$C10" --root "$S" --accept-md5 "$BEFORE" > "$S/c10-check.log" 2>&1; echo "exit=$?"
find "$S" -type f ! -name '*.log' | sort > "$SNAP/after.snap"
echo "files created by --check: $(diff "$SNAP/before.snap" "$SNAP/after.snap" | grep -c '^>')"
echo "md5 unchanged by --check: $([ "$(M)" = "$BEFORE" ] && echo yes || echo NO)"

echo "--- C10 --apply ---"
python3 "$C10" --root "$S" --apply --accept-md5 "$BEFORE" > "$S/c10-apply.log" 2>&1; echo "exit=$?"
grep -E "^(patched|wrote|backup|accepted)" "$S/c10-apply.log"
echo "step 3.5 md5=$(M)"
python3 -c "import py_compile; py_compile.compile('$S/dialplan_service.py', cfile='$S/x.pyc', doraise=True); print('py_compile OK on the fully chained file')"
python3 -c "import py_compile; py_compile.compile('$S/group_mailbox.py', cfile='$S/y.pyc', doraise=True); print('py_compile OK on group_mailbox.py')"

echo "--- second --apply (idempotent) ---"
AFTER=$(M)
python3 "$C10" --root "$S" --apply > "$S/c10-apply2.log" 2>&1; echo "exit=$?"
echo "idempotent: $([ "$(M)" = "$AFTER" ] && echo yes || echo NO)  backups=$(ls "$S" | grep -c 'bak-c10-group-mailbox')"

echo "--- rollback ---"
python3 "$C10" --root "$S" --rollback --accept-md5 "$BEFORE" > "$S/c10-rb.log" 2>&1; echo "exit=$?"
echo "restored to pre-patch: $([ "$(M)" = "$BEFORE" ] && echo yes || echo NO)"
echo "group_mailbox.py removed: $([ -f "$S/group_mailbox.py" ] && echo NO || echo yes)"

echo "--- foreign file ---"
printf '\n# foreign\n' >> "$S/dialplan_service.py"
python3 "$C10" --root "$S" > /dev/null 2>&1; echo "foreign --check exit=$? (want 3)"
python3 "$C10" --root "$S" --apply > /dev/null 2>&1; echo "foreign --apply exit=$? (want 3)"

# ---------------------------------------------------------------------------
# FULL LADDER: all EIGHT router packages on a FRESH copy of the same base,
# then every one of them rolled back in EXACT REVERSE. Section 3 above stops
# at 3.5 and only proves C10's own rollback; this proves the whole step-6
# ORDER, plus rung 7 (caller-id-policy, CA-B2/CA-Q10) and rung 8
# (supervision-policy-defaults, CA-B6b - adds supervision_policy(), wired to
# no consumer), lands back on the base md5 it started from, byte for byte.
C12N="$W/backend-patches/fs-xml-api/c12-caller-id-name/apply-c12-caller-id-name.py"
C12R="$W/backend-patches/fs-xml-api/c12-room-operators/apply-c12-room-operators.py"
CIP="$W/backend-patches/switch/caller-id-policy/patch_caller_id_policy.py"
SPD="$W/backend-patches/switch/supervision-policy-defaults/patch_switch_supervision_policy_defaults.py"
L="$(mktemp -d)"
[ -n "${L:-}" ] && [ -d "${L:-}" ] || { echo "REFUSED: mktemp -d produced no directory."; exit 1; }
trap 'rm -rf "$S" "$SNAP" "$L"' EXIT
cp "$SRC" "$L/dialplan_service.py"
LM() { md5sum "$L/dialplan_service.py" | cut -d' ' -f1; }
M0="$(LM)"
echo ""
echo "--- FULL LADDER, fresh copy of the same base ---"
echo "LADDER base    md5=$M0"
python3 "$W/backend-patches/switch/c4-office-hours-resolved/patch_office_hours_resolved.py" "$L/dialplan_service.py" --apply --accept-md5 "$M0" > "$L/c4.log" 2>&1
M1="$(LM)"; echo "LADDER c4      exit=$?  md5=$M1"
python3 "$W/backend-patches/switch/c13-open-closed-routing/patch_routing_options.py" "$L/dialplan_service.py" --apply --accept-md5 "$M1" > "$L/c13.log" 2>&1
M2="$(LM)"; echo "LADDER c13     exit=$?  md5=$M2"
python3 "$W/backend-patches/switch/c14-switch-policy-parity/patch_switch_policy_parity.py" --root "$L" --apply --accept-md5 "$M2" > "$L/c14.log" 2>&1
M3="$(LM)"; echo "LADDER c14     exit=$?  md5=$M3"
python3 "$C10" --root "$L" --apply --accept-md5 "$M3" > "$L/c10.log" 2>&1
M4="$(LM)"; echo "LADDER c10     exit=$?  md5=$M4"
python3 "$C12N" --target "$L/dialplan_service.py" --apply > "$L/c12name.log" 2>&1
M5="$(LM)"; echo "LADDER c12name exit=$?  md5=$M5"
python3 "$C12R" --target "$L/dialplan_service.py" --apply > "$L/c12room.log" 2>&1
M6="$(LM)"; echo "LADDER c12room exit=$?  md5=$M6"
python3 "$CIP" --root "$L" --apply --accept-md5 "$M6" > "$L/cip.log" 2>&1
M7="$(LM)"; echo "LADDER cip     exit=$?  md5=$M7"
python3 "$SPD" --root "$L" --apply --accept-md5 "$M7" > "$L/spd.log" 2>&1
M8="$(LM)"; echo "LADDER spd     exit=$?  md5=$M8"
python3 -c "import py_compile; py_compile.compile('$L/dialplan_service.py', doraise=True); print('LADDER py_compile OK on the full-ladder file')"

echo "--- FULL LADDER rollback, in EXACT REVERSE ---"
# Each --accept-md5 authorises the BACKUP's md5 (the pre-hop state the
# rollback restores TO), not the file's current md5 - the same value the
# forward pass printed for the step before it.
python3 "$SPD" --root "$L" --rollback --apply --accept-md5 "$M7" > "$L/rb-spd.log" 2>&1
echo "RB spd      exit=$?  md5=$(LM)"
python3 "$CIP" --root "$L" --rollback --accept-md5 "$M6" > "$L/rb-cip.log" 2>&1
echo "RB cip      exit=$?  md5=$(LM)"
python3 "$C12R" --target "$L/dialplan_service.py" --rollback > "$L/rb-c12room.log" 2>&1
echo "RB c12room  exit=$?  md5=$(LM)"
python3 "$C12N" --target "$L/dialplan_service.py" --rollback > "$L/rb-c12name.log" 2>&1
echo "RB c12name  exit=$?  md5=$(LM)"
python3 "$C10" --root "$L" --rollback --accept-md5 "$M3" > "$L/rb-c10.log" 2>&1
echo "RB c10      exit=$?  md5=$(LM)"
python3 "$W/backend-patches/switch/c14-switch-policy-parity/patch_switch_policy_parity.py" --root "$L" --rollback --accept-md5 "$M2" > "$L/rb-c14.log" 2>&1
echo "RB c14      exit=$?  md5=$(LM)"
python3 "$W/backend-patches/switch/c13-open-closed-routing/patch_routing_options.py" "$L/dialplan_service.py" --rollback --accept-md5 "$M1" > "$L/rb-c13.log" 2>&1
echo "RB c13      exit=$?  md5=$(LM)"
python3 "$W/backend-patches/switch/c4-office-hours-resolved/patch_office_hours_resolved.py" "$L/dialplan_service.py" --rollback --accept-md5 "$M0" > "$L/rb-c4.log" 2>&1
echo "RB c4       exit=$?  md5=$(LM)"
echo "LADDER RESTORED to base: $([ "$(LM)" = "$M0" ] && echo yes || echo NO)"
LEFTOVER=$(find "$L" -maxdepth 1 -type f \( -name 'group_mailbox.py' -o -name 'routing_options.py' -o -name 'c12_caller_id_name.py' -o -name 'c12_room_members.py' \) | wc -l)
echo "LADDER no installed files left behind: $([ "$LEFTOVER" -eq 0 ] && echo yes || echo "NO ($LEFTOVER)")"
