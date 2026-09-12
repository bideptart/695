# Deployment runbook — the 10 features built 8 Sep 2026

One controlled deploy. Apply in the order below. Everything here is staged and verified offline; only item 1's backend is already live. Nothing was deployed automatically.

**Golden rules** (from this project's own history):
- The router restart (step B) briefly interrupts call setup on the LIVE switch. Do it in a low-traffic window. Every router patch backs up the file and py-compiles the result, so rollback is a file copy + one more restart.
- Never rebuild `default-api` / `tenant-api` / `sms-api` from source without re-applying the dist-only patches listed under each — a plain rebuild wipes them.
- The website build comes from the shared working tree, which currently holds other sessions' in-progress screens. Build only when they confirm their work is shippable, or from a worktree seeded from the live dist. Never copy a worktree build over the live dist blind (the 7 Sep 03:23 incident).

---

## Already live — no action
1. **Number labels (backend).** `backend-patches/default-api/patch_did_label_update_route.py` applied to api2 dist + `pm2 reload default-api` at ~18:20. Verified: `PATCH /api/did/:uuid` → 401 (bound) vs bogus path 404. The frontend half ships in step D.

---

## A. Switch — apply the six router patches (idempotent, each backs up + py-compiles)
Copy the patch files to the switch and run each with no args (they default to `/opt/fs-xml-api-1.2.5/dialplan_service.py`). Order does not matter; each asserts its own anchors and is a no-op if already applied.

```
scp backend-patches/switch/patch_*.py mcm-new:/tmp/
ssh mcm-new '
  cd /tmp
  for p in patch_split_hours patch_after_ring_targets patch_transfer_to_voicemail \
           patch_geographic_routing patch_external_transfer_guard patch_user_call_blocking; do
    python3 $p.py --check /opt/fs-xml-api-1.2.5/dialplan_service.py && python3 $p.py
  done
'
```
Features added: split business hours (2.4), missed-call routing to outside/queue/menu (2.13), transfer-to-voicemail `*99<ext>` (3.5), geographic routing (2.7), external-transfer enforcement (3.6), per-user call blocking (3.15).

## B. Restart the router so the running process picks up A
Low-traffic window. `dialplan_service.py` mtime must end up older than the process start (verify-before-claiming rule).
```
ssh mcm-new 'systemctl restart fs-xml-api && sleep 2 && systemctl is-active fs-xml-api'
```
If the box's `systemctl` is the fake stub, use `supervisorctl restart fs-xml-api` instead.

## C. Verify the switch (behavioural)
- Split hours: a company with two periods in a day is open in both and closed in the gap.
- After-ring: a person whose missed-call rule is an outside number / queue / menu, called and not answered, reaches it.
- Transfer-to-voicemail: on a live call, the console "To voicemail" button (or dialling `*99<ext>`) drops the caller into that mailbox — a message lands flagged is_voicemail.
- Geographic routing: once a `geo_routes` rule exists on a number, a caller from a matching prefix reaches the rule's target.
- External transfer: with the company switch OFF, transferring a live call to an outside number is refused; with it on/unset, it connects.
- Per-user blocking: once a number is on a person's `blocked_numbers`, a call from it goes to their voicemail; others ring normally.

Rollback (any patch): `cp /opt/fs-xml-api-1.2.5/dialplan_service.py.bak-<tag>-<stamp> /opt/fs-xml-api-1.2.5/dialplan_service.py` then restart.

---

## D. Website (frontend) — one build, coordinated
Features: vanity search (1.13), number-label durability (1.14 FE), transfer-to-voicemail button (3.5), voicemail assign/resolve/notes UI (4.5). Files:
```
src/pages/admin-settings/numbers/all-numbers/add-number-new/step-one.tsx
src/pages/admin-settings/numbers/edit-label/index.tsx
src/pages/phone/console/stage-column.tsx
src/pages/phone/console/call-record.tsx
src/pages/phone/console/voicemail-workflow.tsx   (new)
src/services/api/index.tsx
src/services/api/routes.tsx
```
Whole tree `tsc -p tsconfig.app.json` is clean. Build with the correct `--mode` for the target portal (env baked in) and deploy to the live dist per the deploy note. The number-label FE falls back to the old behaviour until the backend route is live (it now is), so it is safe to ship before or after A.

## E. tenant-api — voicemail management endpoints (4.5 backend)
New files: `models/VoicemailActionModel.ts`, `repositories/VoicemailActionRepository.ts`, `controllers/VoicemailController.ts`, and 3 routes in `routers/api.ts`. `tsc --noEmit` clean. Storage table is created on first use (no migration).
- Preferred: build tenant-api through the real pipeline (whatever produces the relative-import dist), then **re-apply the dist-only patches** `backend-patches/tenant-api/patch_call_list_queue_fields.py` and `patch_voicemail_tab_direction.py`, then `pm2 reload tenant-api`.
- The source tree currently also holds another session's uncommitted tenant-api work — build only once that is settled, or cherry-pick these files.
Verify: assign a voicemail to a person + note + resolve; reload; it persists and shows the resolver.

## F. sms-api — STOP/HELP opt-out (7.2)
New: `models/SmsOptoutModel.ts`, `helpers/optout.ts`; hooks in `repositories/SmsRepository.ts` (send guards + inbound keyword) and a truthful `TendDlcBrandRepository` payload. `tsc --noEmit` clean. Build (webpack) + `pm2 reload sms-api`.
Verify: text STOP to a company number → a later send to that number is blocked; START re-enables.

---

## Not in this batch (owner decisions / large builds / other session)
- Per-user recording override (4.8) and two-party-consent (4.9): need a policy decision (a user must not be able to switch off company-mandated recording).
- Call waiting, executive assistant, advanced IVR workflows, omni queue: large multi-part builds, one at a time next.
- Module 9 (admin/RBAC/audit/SCIM/sites): the parallel session owns and is building it; 9.12 authorization codes is mine, not yet built.
- Owner-excluded 10 Sep: SMS end-to-end proof, E911 registration, plan-tier pricing (super-admin portal), recording retention/access window.
