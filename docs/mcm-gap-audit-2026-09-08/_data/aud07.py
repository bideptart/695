# -*- coding: utf-8 -*-
SHEET = "07 Messaging & collab"
M = "7. Messaging & collaboration"
S3 = "docs/status-by-feature-2026-09-03.md"

ROWS = [
[M, "SMS / MMS business texting", 'EXCLUDED',
 "Inbox with send-SMS modal; Company > Messaging: inbound/outbound SMS/MMS switch (app-only), unregistered-sending warning (active), HELP message (coming-soon); SMS logs report; bulk messaging.",
 "sms-api (47 endpoints: send-telnyx, send-didww, webhooks inbound telnyx/didww, omni). default-api smsV1Route 73.",
 "n/a", "Unknown today.",
 "Per-licence rates, 250 included, segment billing, opt-out list check (ref 7.1).",
 "EXCLUDED BY OWNER 10 Sep 2026 — will be proven separately, not in this build. Previous status: NOT DETERMINED, previous priority: 1. 3 Sep: '0 messages ever logged; Telnyx credentials blank'. Today: TELNYX_SEND_SMS_API_KEY / DIDWW_SMS_* variable NAMES are present in sms-api .env (values not read); message store is Mongo and the sms-api .env carries no MONGO_URI under the usual names, so I could not count messages this pass.",
 "Unknown", "Needs one real send + one inbound.",
 "3 Sep audit count = 0; env var names checked today; Mongo count not obtained (ECONNREFUSED on local 27017 — data is elsewhere).", "Not verified", 3, S3],

[M, "A2P 10DLC registration", "PARTIAL",
 "Compliance > 10DLC brands, campaigns, reseller screens; Number Management-style registration status: not present.",
 "sms-api brand/campaign endpoints against TCR; TendDlcBrandRepository hard-codes subscriberOptout:false, subscriberHelp:false, keyword fields null; Joi for those fields commented out.",
 "n/a", "Registration submits; opt-out never handled.",
 "STOP/HELP keyword handling, per-number registration status column, published fee table (ref 7.2).",
 "BUILT 8 Sep (staged, sms-api): SmsOptoutModel + helpers/optout.ts; both inbound webhooks (DIDWW+Telnyx) record STOP/START/HELP; both send paths block opted-out numbers (fail-closed on lookup error); registration payload now declares subscriberOptout/help true with real keyword lists. REMAINING: auto-reply confirmation text from the inbound handler, and per-number registration status column.",
 "Was defect, now built (staged)", "sms-api built; needs deploy (webpack build) + a live STOP/send test.",
 "Built 8 Sep: sms-api tsc --noEmit clean (model+helper+guards+inbound hooks+payload). Mongo/live send not testable from here.", "Code (today)", 1, "memory sms-optout-not-handled"],

[M, "Team messaging (chat / channels)", "PRESENT",
 "Messenger (chat, drawers, sidebar); channels.", "chat-api (XMPP/prosody, 9 endpoints).",
 "n/a", "Unknown.", "Public/private channels with irreversible privacy, unified SMS+chat composer (ref 7.3).",
 "3 Sep: 'Chat channels — two endpoints missing; unverified'.", "Unknown", "—", "3 Sep audit; not re-tested.", "Not verified", 3, S3],

[M, "Video meetings", "PRESENT",
 "Video meetings pages (schedule, upcoming, ongoing, past, recordings, invites, calendar sync).",
 "video-api 43 endpoints (Google/Outlook calendar, recordings, summaries).",
 "meet2.mycountrymobile.com serves Jitsi Meet (title + 75 jitsi strings today); meet.mycountrymobile.com returns 200 but no Jitsi markers.",
 "Hosting exists; a meeting end-to-end not verified after the 7 Sep move.",
 "150 participants / 5 h caps, PSTN dial-in, waiting room, guest join (ref 7.4).", "7 Sep note said video was down until Jitsi existed on meet2 — it exists now.", "—",
 "Join one meeting from two browsers.", "curl today: meet2 = Jitsi Meet.", "Reachability (today)", 2, "memory meet-and-turn-hosting"],

[M, "Fax / eFax", "PRESENT",
 "Inbox send-fax modal; fax numbers (Telnyx) purchase; ATA fax article.",
 "faxRoute (10: send, webhooks inbound/failover, buy-did-numbers); fax billing logic LIVE (3 Sep: checks balance and deducts).",
 "n/a", "Unknown (send/receive not exercised).", "Local page allowance, per-page overage, fax line licence (ref 7.5).",
 "Fax via the open direct media route is one of the two legitimate reasons that route exists (X3).", "—", "Send one fax.", "3 Sep billing check; endpoint list today.", "Not verified", 3, S3],

[M, "Shared line appearance", "MISSING", "No shared or bridged line, no executive line key.", "—", "n/a", "n/a", "Group line keys (ref 7.6).", "—", "Gap", "Provisioning + line model.", "Desk-phone audit E.", "Prior audit 8 Sep", 3, "docs/desk-phone-audit-8sep2026/ours.py"],

[M, "Busy lamp field", "MISSING", "Nothing pushed to handsets; portal presence and phone DND are separate.", "—", "n/a", "n/a", "BLF keys (ref 7.7).", "—", "Gap", "Provisioning templates.", "Desk-phone audit D.", "Prior audit 8 Sep", 2, "docs/desk-phone-audit-8sep2026/ours.py"],

[M, "Paging / intercom", "MISSING", "Not built on the switch or in the config.", "—", "n/a", "n/a", "Multicast or server-mediated paging groups (ref 7.8).", "—", "Gap", "Router + templates.", "Routing-parity G; desk-phone audit D.", "Prior audit 8 Sep", 3, "docs/routing-parity-audit-8sep2026/ours.py"],

[M, "Digital channels (web chat, email, social)", "PARTIAL",
 "29 website widgets; 13 AI agents on channel 'chat'; social-media channels page; omni routes (Facebook, Instagram, WhatsApp templates).",
 "omniRoute (11), sms-api omni endpoints; chats / omni_chat_lists / omni_did_lists collections were EMPTY on 2 Sep.",
 "A chat can never reach a human queue: queue record has no channel field; agent picker has no capacity concept; no AI→human handoff.",
 "AI chat yes; human queueing no.",
 "One queue for voice + chat + email with per-channel capacity and SLAs (ref 7.9; omnichannel brief).", "Structural: queue model is telephony-only.", "Gap",
 "campaign-api queue model (channels[]) + agent capacity — staged plan exists.", "Omnichannel brief 2 Sep (live counts).", "Prior audit", 2, "docs/queue-omnichannel-build-brief.md"],
]
