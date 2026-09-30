# Coaching teams (10 Sep 2026) — the third kind of team

A group is where calls ring, a queue is where calls wait; a **coaching team** routes nothing.
It names coaches and trainees so that (1) a coach can watch and listen to their trainees'
live calls without company-wide Monitoring rights, and (2) the switch records the trainees'
own calls for review when the team asks for it. Reference row 8.10.

## Pieces

| Piece | Where | What |
|---|---|---|
| Storage + API | tenant-api `src/models/CoachingTeamModel.ts`, `repositories/CoachingTeamRepository.ts`, `controllers/CoachingTeamController.ts`, routes in `routers/api.ts` | Tenant table `coaching_teams` (created on first use, like `voicemail_actions`): uuid, name, description, `coaches`/`trainees` JSON `[{user_uuid, extension, name}]`, `record_calls` off/all/inbound/outbound. Routes `/api/v1/coaching-team/{list,mine,:uuid,save}` + DELETE `:uuid` (website reaches them as `/api/tenant/coaching-team/...`). A person cannot be coach and trainee of the same team; names are unique. |
| Switch | `backend-patches/switch/patch_coaching_recording.py` (+ `test_coaching_recording.py`, 13 checks) | `coaching_recording_mode(db, ext)` reads the tenant table (cached 60 s, missing table = off) and is OR-ed into the two places a person's OWN call decides on recording: outbound in `build_user_dialplan` and the inbound EXTENSION branch. Group/queue/menu paths unchanged. Never weakens the company policy. |
| Admin screen | `src/pages/admin-settings/phone-systems/coaching-teams/` | Phone System › Coaching Teams (shares the Groups permission): list, editor with people pickers (company directory), recording rule. |
| Coach screen | `src/pages/coaching/index.tsx`, rail item "Coaching" | The coach's trainees with presence and live call, Listen / Whisper / Barge via the same `requestMonitorSession` the Monitoring pages use. Open to everyone; says who you coach. |

**Honest limits.** Listen/whisper/barge work only once Lane B's esl-manager/socket-api monitor
patch is applied (as of 10 Sep it is built and tested on copies, not deployed) — until then the
buttons report "Could not start monitoring". Reviewing trainee recordings uses Reports › Call logs
under the coach's own role: an AGENT-role coach still sees only their own calls there
(`utils/callHistoryFilter.js`, dist-only). No retention rule of its own (retention is excluded by
the owner). No screen recording (see the screen-capture item).

## Deploy (mcm-api-new — 104.194.8.181)

> **17 Sep 2026.** These commands used to name `mcm-new` (142.93.121.121). That box is the
> PBX deployment — a separate product with its own backend and scoped developer access —
> and has nothing to do with unified. The unified backend, tenant-api and default-api both,
> is `mcm-api-new` (104.194.8.181). The switch half below still needs its own host named:
> it is neither the unified API box nor 121.

tenant-api is deployed **surgically** (a full dist replacement deletes three prod-only files —
see memory `tenant-api-build-drops-live-code`): build from source, copy only the three new files,
patch the router in place, restart, check `pm2 ls` twice.

    cd /root/UCAAS/mcm-repos/tenant-api && npx tsc -p tsconfig.json; npx tsc-alias -p tsconfig.json
    scp dist/controllers/CoachingTeamController.js dist/repositories/CoachingTeamRepository.js dist/models/CoachingTeamModel.js mcm-api-new:/tmp/
    scp /home/ucaas/mycountrymobile-web/backend-patches/tenant-api/patch_coaching_team_routes.py mcm-api-new:/tmp/
    ssh mcm-api-new 'install -o www-data -g www-data -m 0644 /tmp/CoachingTeamController.js /var/www/prod/tenant-api/dist/controllers/ && install -o www-data -g www-data -m 0644 /tmp/CoachingTeamRepository.js /var/www/prod/tenant-api/dist/repositories/ && install -o www-data -g www-data -m 0644 /tmp/CoachingTeamModel.js /var/www/prod/tenant-api/dist/models/ && python3 /tmp/patch_coaching_team_routes.py --check && python3 /tmp/patch_coaching_team_routes.py && pm2 restart tenant-api && sleep 8 && pm2 ls | grep tenant-api'
    ssh "$SWITCH_HOST" 'python3 /tmp/patch_coaching_recording.py --check && python3 /tmp/patch_coaching_recording.py && [ "$(docker exec mcm-freeswitch fs_cli -x "show channels count" | grep -o "^[0-9]*")" = 0 ] && systemctl restart fs-xml-api && sleep 3 && systemctl is-active fs-xml-api'

Proof: `curl -X POST http://127.0.0.1:3001/api/v1/coaching-team/list` → 401 (mounted, needs the
gateway headers); from the site, create a team and reload; on the switch, a call straight to a
trainee whose team says "all" carries `start_record.lua` in the router's XML (dry-run lookup on
:9000) while the company policy is off.
