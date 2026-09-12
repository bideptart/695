# -*- coding: utf-8 -*-
SHEET = "04 Voicemail & recording"
M = "4. Voicemail & recording"
VM = "memory voicemail-pipeline-fixed (5 Sep)"
RP = "docs/routing-parity-audit-8sep2026/ours.py (8 Sep)"

ROWS = [
[M, "Personal voicemail", "WORKING",
 "Leave a message, greeting (default / recorded / uploaded), playback in Inbox > Voicemails; direct internal calls fall back to voicemail.",
 "cdr-ingest flags is_voicemail; recording-upload.sh ships msg_*.wav; default-api attachRecording marks the row.",
 "save-voicemail.lua (mod_voicemail is NOT loaded — modules.conf.xml line 26 still commented; the in-house lua path is what works).",
 "Yes.",
 "Voicemail PIN (coming-soon badge), email notification rules, per-message forward/flag/star (ref 4.1).",
 "Stale finding alert: company-build-list (1 Sep) 'voicemail itself does not work — mod_voicemail commented out' is superseded by the lua pipeline. The module line is still commented; that is fine.",
 "Gap (PIN, email)", "notification-api (patch existed 3 Sep).",
 "Proven 5 Sep (1000→5541 offline → 24 s message, row is_voicemail=1). Today: 50 msg_*.wav on disk = 50 voicemail rows across 23 tenants since 1 Sep; mod_voicemail 0 in show modules.",
 "Live (prior 5 Sep) + disk/DB (today)", 3, VM + "; docs/company-build-list.md"],

[M, "Shared / group voicemail", "MISSING",
 "No group or shared mailbox; unanswered group calls go to a person's voicemail, an extension, a number or hang up.", "None.", "None.", "n/a",
 "Team mailbox with shared read state; desk-phone group-VM line key (ref 4.2).", "—", "Gap", "Router + a mailbox owner concept.",
 "Routing-parity H 'Shared or group mailbox: missing'; D 'Group voicemail: missing'.", "Prior audit 8 Sep", 2, RP],

[M, "Visual voicemail", "WORKING",
 "Inbox > Voicemails tab lists messages with playback; From/To cells resolve contact names.",
 "tenant-api call-list filter is_voicemail; media URL ${MEDIA_URL}/<company>/recording/<file>.", "n/a", "Yes.",
 "Transcript beside the audio (see next row); mobile view (Voicemail Management not on mobile).", "—", "—", "—",
 "Playback via /api/media/<co>/recording/msg_*.wav = 200 audio/wav on 5 Sep.", "Live (prior 5 Sep)", 3, VM],

[M, "Voicemail transcription", "MISSING",
 "Company > Ringing & voicemail 'Voicemail to text' card is badged app-only — but no transcription service exists on this portal.",
 "asr-manager repo exists; service inactive on mcm-new; no /opt asr dir.",
 "Router transcri 0 / asr 0 (control queue_media 6).", "No.",
 "Included transcription in every voicemail (ref 4.4).",
 "BADGE WRONG: 'app-only' means 'works in this app'; the truth is 'coming soon'. 3 Sep: 0 transcripts ever.",
 "Gap + label", "asr-manager (Deepgram) + notification.",
 "systemctl is-active asr-manager → inactive (today); greps today; 3 Sep count.", "Grep/service (today)", 2, "docs/status-by-feature-2026-09-03.md; docs/company-build-list.md"],

[M, "Voicemail management (assign / resolve)", "PARTIAL", "Voicemail record panel now has Assigned-to (people picker), Resolved toggle (shows who resolved it), and a Note, per message (call-record.tsx + voicemail-workflow.tsx, built 8 Sep). Empty/last-agent seeding, dirty-check, honest error if the route is not live yet.", "tenant-api: VoicemailController + VoicemailActionRepository + VoicemailActionModel; POST/GET /api/tenant/voicemail/action(+/actions). Storage table created on first use (sync IF NOT EXISTS) so NO per-tenant migration needed.", "n/a", "Built; needs tenant-api deploy to go live.",
 "Resolution reports and an unresolve audit trail (ref 4.5) — the current row is state, not history.", "Stored separate from call_history on purpose (that table has no migration path and is CDR-written).", "Was gap, now built", "FE ships with next site build; backend needs a tenant-api release.", "Built 8 Sep: tenant-api tsc --noEmit clean; frontend tsc -p tsconfig.app.json clean across the tree. Not yet deployed.", "Code (today)", 3, "—"],

[M, "Greetings (per user / line / menu)", "WORKING",
 "Account > Greetings (own recordings); per-extension admin editor; Company > Greetings; queue media (welcome / hold / waiting / ring tone / repeating); menu greeting; stock library.",
 "tenant-api /greeting/*; ivrfiles per tenant seeded from a default seeder.",
 "Router fetch_greeting 7, welcome 5 (queue_media.fetch_greeting). Queue welcome/hold proven 3–6 Sep; personal VM greeting played on VOICEMAIL branch (3 Sep).",
 "Yes for queue/person/menu. COMPANY-level greeting on an inbound number: not determined (1 Sep said never played; router now has welcome reads).",
 "TTS for greetings (Deepgram commented out); reusable prompt library.",
 "Greeting-select save bug (uuid/is_default stripped) fixed 5 Sep — regression risk if the three screens drift again.", "—", "—",
 "Greps today; queue media proven 3–6 Sep; greeting-select fix 5 Sep.", "Live (prior) + grep today", 3, RP + "; memory greeting-select-loses-is-default-on-save"],

[M, "Manual / on-demand recording", "WORKING",
 "Console Record button; 'Recorded' label; recordings in call history; Recordings tab.",
 "recording-control service :9100; recording-upload.sh; default-api attachRecording (idempotent since 5 Sep).",
 "ondemand 6 in router; announcement plays; file in /opt/call-recordings/tmp, uploaded + linked by timer.", "Yes.",
 "Download-all for transferred calls; pause/resume.", "Recording is opt-in again since 1 Sep 11:41 (tracker F9) — confirm the badge says so.", "—", "—",
 "5 Sep feature test: Record → announcement → file → uploaded + linked. Today: 231 rows with recording_file across tenants since 1 Sep.",
 "Live (prior 5 Sep) + DB (today)", 3, VM],

[M, "Automatic / always-on recording", "WORKING",
 "Company Rules > Phone rules: automatic / on-demand / announce; queue recording tab; per-person recording (stored, company row wins).",
 "company_settings recording section (server-locked).", "Router recording_mode 6 reads the company mode; announcement + coverage live since 1 Sep. Automatic end-to-end not proven this pass.",
 "Yes — both directions carry the record actions when the company mode is on.", "Per-user automatic recording as an add-on; exception list; agent pause with company-level sync (ref 4.8).",
 "Person-level recording setting is stored-only (router reads company row only) and the Preferences card has no badge (personal-settings-stored-only).", "Label + gap", "Router (person-level read).",
 "PROVEN 10 Sep by live lookups: company with automatic mode 'all' — inbound and outbound dialplans both carry recording_follow_transfer, start_record.lua, the upload_recording hangup hook and the notice; control company (automatic off) has none of them on either direction. Router reads only users.settings.international_calling and display_number — the person-level recording key is ignored (60 users carry it).", "Live lookup (10 Sep)", 2, "memory personal-settings-stored-only; docs/company-build-list.md"],

[M, "Recording consent greeting / two-party consent", "PARTIAL",
 "Recording announcement on start/stop (company setting); coverage person/menu/queue/external.", "company_settings.", "Live since 1 Sep.", "Yes.",
 "Area-code-driven two-party-consent skip; verified-greeting badge; transcribe-only wording (ref 4.9).", "—", "Gap", "Router (area-code list).",
 "location-caller-id memory 3 Sep: 'recording announcement already live since 1 Sep'.", "Prior live", 3, "memory location-caller-id-and-line-hours-live"],

[M, "Recording storage, access window & retention", 'EXCLUDED',
 "Company > Policies: 'Who may listen' (app-only), 'Data retention' (coming-soon). Storage plan buckets (5/10/20 GB).",
 "tenant-api RecordingAccessFilter strips the file name for unauthorised roles (live, source in backend-patches). BUT GET /api/media/direct/:uuid/:type/:file_name has NO auth (tracker X3).",
 "n/a", "Access gate yes at one layer; open at another.",
 "Retention policies per target in 1-day increments; access window; customer-managed keys (ref 4.10).",
 'EXCLUDED BY OWNER 10 Sep 2026 — parked by owner for now. Previous status: PARTIAL, previous priority: 1. X3 FIXED: the open-recording hole is closed (probed today: recording 401, fax 404). What remains MISSING is retention: no per-target retention window, no purge job, no access-window, no customer-managed keys.',
 "Defect", "default-api mediaRoute.ts (allow-list) — hours of work.",
 "RE-PROBED TODAY: GET /api/media/direct/anyco/recording/test.wav -> 401, fax -> 404. The open-recording hole (X3) is CLOSED and live (allow-list = fax + video_recording only, source and dist both). Retention policies still absent.", "Prior live (1–2 Sep)", 3, "docs/admin-audit-tracker.md X3; memory direct-media-route-unauthenticated; server-side-recording-gate-exists"],

[M, "Recording backup / export", "MISSING",
 "No bulk backup to customer storage; recordings live in our Wasabi bucket; per-recording download only.", "media-api presign/upload.", "n/a", "n/a",
 "Push to customer-owned bucket, 2-year backfill (ref 4.11).", "Storage is .wav (57 MB/h) — MP3 would cut cost 6× (billing-plan-spec).", "Gap", "media-api.",
 "No backup endpoint in media-api (7 endpoints listed today).", "Code (today)", 3, "docs/billing-plan-spec.md"],
]
