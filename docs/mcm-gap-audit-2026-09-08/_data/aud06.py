# -*- coding: utf-8 -*-
SHEET = "06 Devices & endpoints"
M = "6. Devices & endpoints"
DP = "docs/desk-phone-audit-8sep2026/ours.py + rows.py (8 Sep); memory desk-phone-provisioning-state"

ROWS = [
[M, "Desk phone provisioning", "WORKING",
 "Company > Desk phones: add one (MAC, brand, model, owner, label, serial, location), add many (CSV up to 1,000 rows), credentials dialog, rotate secret, Registered column.",
 "sipDeviceRoute (11 endpoints); provisioningRoute GET /* on api2 /prov/ with per-device Basic auth; ~100 models across 5 vendors served by a catalogue endpoint.",
 "Per-vendor file names served; config sets account, prov URL, NTP, admin password; registration expiry 300 s. fs-directory-manager fans out ext_p1/ext_p2 logins.",
 "Yes — proven with Yealink, Poly, Poly OBi, Cisco SPA, Grandstream UAs; T46U fetched and re-fetched its file 8 Sep.",
 "Zero-touch via vendor RPS/ZTP; activation-code claim; firmware floor and push; generic SIP device type (ref 6.1/6.2).",
 "'Self setup' switch is screen-only (own-phones endpoint open to any signed-in person). Handset admin password card badged coming-soon but IS pushed (verified on T46U) — badge wrong the other way.",
 "Gap + label", "Vendor accounts (RPS) — blocked on accounts, not code.",
 "Desk-phone audit B 'Provisioning server: proven'; 7 registrations live today (fs_cli).", "Live (prior 8 Sep) + today", 2, DP],

[M, "BYOD vs vendor-supplied handsets", "PRESENT",
 "Every phone is treated as brought by the customer; no byod flag; no purchase flow.", "—", "—", "n/a",
 "Purchase-from-us path and a per-device flag (ref 6.2).", "—", "Gap", "BYOD FLAG BUILT 14 Sep: sip_devices.supplied_by ('customer' = they brought it, default; 'us' = we supplied it) — source (lib/model/service/controller/migration) + dist patch backend-patches/default-api/patch_sip_device_supplied_by.py (staged on 104, --check ok, 7/7 unit on the patched validator; column added on first use); screen: Supplied by select on Add/Edit, 'Supplied by us' in the list, supplied_by CSV column. Self-setup refusal is already server-side (selfSetupAllowed). LIVE 14 Sep 14:10 (owner applied, restart verified). Purchase-from-us stays out (procurement).", "Desk-phone audit A.", "Prior audit 8 Sep", 3, DP],

[M, "Line keys, BLF & sidecars", "MISSING",
 "Nothing pushed; a phone shows one line and whatever its own web page holds.", "No line-key model in sip_devices.", "n/a", "n/a",
 "Speed dial, BLF, group lines, park keys, EA keys, expansion modules (ref 6.3).", "—", "Gap", "Provisioning templates (per-vendor key syntax).", "Desk-phone audit D.", "Prior audit 8 Sep", 2, DP],

[M, "Guest login / hot-desking", "MISSING", "A phone belongs to one person until an admin changes it.", "—", "n/a", "n/a",
 "PIN login on the handset with 24 h auto-logout (ref 6.4).", "—", "Gap", "Provisioning + directory.", "Desk-phone audit E.", "Prior audit 8 Sep", 3, DP],

[M, "Room / common-area phones", "WORKING",
 "Room phones tab: no owner, own extension (checked for collisions), same add/edit screen.",
 "sip_devices user_uuid NULL + sip_username.",
 "STALE-FINDING CORRECTION: the router NOW has a room_phone_by_extension branch wired into the internal-call path (dialplan_service.py:2524 + 2768-2794), live since the 13:04 restart today. The 8 Sep desk-phone audit predates it. A live room device to prove it end-to-end was not found this pass, so PRESENT not WORKING.",
 "Yes (dialplan level).", "Room licence, own hours/greeting/voicemail, main-line operator role (ref 6.5).",
 "Was audited as ignored on 8 Sep; the branch was added and is now proven with a real room device. A handset on the room login to hear it ring is the only step left.", "Was gap, now built", "Router branch live.",
 "PROVEN 10 Sep by live lookup: 1000 → 2002 (sip_devices 2002_p1 'Switch-test room', no owner) returns extension room-2002 bridging user/2002_p1; control 1000 → 2003 → unknown-extension, NO_ROUTE_DESTINATION. Room-phone extras remain ON HOLD per owner 8 Sep.", "Live lookup (10 Sep)", 2, DP],

[M, "Desktop app / softphone", "WORKING",
 "Browser console is the primary endpoint (WebRTC over WSS :8080); native desktop app: NOT DETERMINED.",
 "sip_credentials handed out by default-api; TURN on sip2 (coturn on mcm-new).",
 "FreeSWITCH registrations (users appear as <ext>_web); 7 registered today. TURN UDP-only, no TCP/TLS fallback (calls-drop-at-15-seconds).",
 "Yes.", "Native Mac/Windows apps, 30-day session policy, remote device logout (ref 6.6).",
 "Strict corporate networks: call connects and stays silent (no TURN TCP fallback) — 3 Sep PARTIAL still applies. Jitsi install overwrote coturn once (7 Sep) — TURN config is fragile.",
 "Gap", "coturn config (tcp/tls listeners) — config only.",
 "fs_cli show registrations = 7 total today; outbound call in router log 14:09 today.", "Live (today)", 3, "memory portal-to-sip-server-map; calls-drop-at-15-seconds; jitsi-install-breaks-coturn"],

[M, "Mobile apps", "BROKEN",
 "iOS/Android apps exist; not in use (100% of logins in the week before 3 Sep were web).",
 "Login requires a Turnstile captcha token since 3 Sep; the mobile apps do not send one → login fails.",
 "Mobile app leg is never dialled by the router.", "No.",
 "Native apps with data/carrier calling modes, E911 hand-off (ref 6.7).", "Captcha switch-on knowingly broke mobile login (captcha-enforcement memory).", "Defect + gap",
 "Mobile app release (send captchaToken) + router device leg.", "captcha-enforcement-on memory 3 Sep; routing-parity F.", "Prior audit", 2, "memory captcha-enforcement-on; docs/routing-parity-audit-8sep2026/ours.py"],

[M, "Browser / WebRTC calling & CTI", "WORKING",
 "Web console; HubSpot dialer (/hubspot-dialer) and CRM widget (/crm-widget) routes; Chrome extension: NOT DETERMINED.",
 "crm-integration-api; contact-api webhooks.", "Same WebRTC path as the console.", "Yes (console).",
 "Domain-allowlisted browser extension for arbitrary CRMs (ref 6.8).", "—", "—", "—", "Console calls proven repeatedly 5–8 Sep.", "Live (prior)", 3, "memory routing-rules-proven-5-sep"],

[M, "ATA / analogue adapters", "PARTIAL",
 "Cisco SPA112/122 in the catalogue; take the same config as a phone.", "sip_devices.", "Untested; no fax handling for them.", "Unknown.",
 "Tested ATA recipes, fax over ATA (ref 6.9).", "—", "Gap", "Test + fax path.", "Desk-phone audit G.", "Prior audit 8 Sep", 3, DP],

[M, "Device administration & credentials", "PARTIAL",
 "Per-device secret shown once, rotate, remove/reassign, last-seen, provisioning fetch log; company handset admin password pushed.",
 "sipDeviceRoute rotate-secret, remove, update.",
 "TCP transport company-wide (SIP_PHONE_TRANSPORT default tcp; templates can do tls/5061 but the env is not set); SRTP: see srtp-optional-breaks-every-call before touching. RESYNC BUILT 14 Sep: POST /api/sip-device/resync sends SIP NOTIFY check-sync over the API's existing ESL link (lib/eslRegistrations.eslApi, proven live: 'show registrations' 4,214 bytes) after confirming the phone is registered on the internal profile; phones re-fetch config, some models restart. No registration alerts yet.",
 "Partly. Resync from the portal: built and staged (not installed).", "Reboot from portal, firmware control, alerts, per-site update windows (ref 6.10).",
 "Calls to handsets are unencrypted (TCP signalling, RTP in the clear) - a config decision with a known trap (SRTP-optional 488s). 14 Sep: 'switch resync did not act' resolved - there was no resync path at all; sofia check_sync per registration works (note: the bare 'sofia profile internal check_sync' syncs EVERY registration - never run it without a user@realm).", "Gap (security)", "Backend INSTALLED 14 Sep 14:02 (by the parallel session from the staged patch; POST /api/desk-phones/resync -> 401 = mounted, lib/checkSync.js loads and rejects injection). Website: 'Resync' button on Company > Desk phones for registered rows - DEPLOYED 14 Sep 14:06 (bundle index-D3dEu7Ha); the button appears once the backend install is done and a phone is registered. Still open: firmware floor/push (template line), registration alerts (needs the last_seen sweep to notify), per-site update windows, TLS/SRTP (config + call test).",
 "14 Sep: live dist read (sipDeviceRoute/Controller/Service, lib/eslRegistrations, lib/provisioningTemplates), fs_cli sofia status (27 registrations on internal), API ESL round-trip, patch --check on live md5s f18f0ce8/7c306cc2/ee38b8e7. Earlier: Desk-phone audit C/I/J (8 Sep).", "Prior audit 8 Sep", 2, DP],
]
