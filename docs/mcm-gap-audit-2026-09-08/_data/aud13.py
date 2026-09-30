# -*- coding: utf-8 -*-
SHEET = "13 MCM-only (ahead)"
M = "13. MCM-only strengths"

ROWS = [
[M, "Regulatory identity & address verification", "AHEAD",
 "Numbers > Identities / Addresses / Verification: personal vs business identity, proof upload with type taxonomy, supporting documents, per-country needs_registration, verification_status on the number row.",
 "IdentityRoute (18) genuinely calls the carrier (axios ×19, WholesaleApiLog).", "n/a", "Yes.",
 "Both references push this off-product to support.", "Two unrelated things are both called 'address' (regulatory holder vs emergency dispatch) — rename (numbers audit F7).", "Label", "—",
 "Tracker Numbers 'Not a defect — checked and fine'.", "Prior audit", 3, "docs/numbers-and-identity-audit-2026-09-08.md §7"],

[M, "Seven queue ring strategies + 11 timeout destinations + per-queue timezone", "AHEAD",
 "Queue editor offers 7 strategies (ref: 5), 11 failover destinations incl. AI agent, per-queue timezone override, required dispositions.",
 "campaign-api queue schema.", "6 of 7 strategies real (least-talk-time dead — see 2.10).", "Mostly.", "—", "—", "—", "—",
 "queue-vs-genesys sheet 2 Sep; performance research.", "Prior audit", 3, "docs/queue-vs-genesys-sheet.md"],

[M, "Outbound dialer with TCPA controls", "AHEAD",
 "14 Sep: campaign change history LIVE - every save writes a field-level CHANGE row (who/when/from->to) and the History tab lists them above the standing state (campaign-api f010300d + gateway route). Campaigns: preview / progressive (proven 6 Sep) / predictive / manual; abandon cap hard-clamped 3%, persistent counters, per-lead calling window by area code, consent gating, DNC lists, AMD (mod_avmd loaded).",
 "campaign-api (67) on branch feat/outbound-dialer, byte-identical to production 7 Sep.", "esl-manager originates; DialerEngine paces.",
 "Yes (progressive proven).", "Dialpad's dialer is progressive-only with no abandon cap at all.",
 "Progressive dials with nobody joined ('joined' is frontend-only; /join/upsert route exists in default-api but campaign join is not checked by the engine — campaign-join memory). Two campaign stacks ship; legacy is the default landing for bare /campaign (7 Sep) — ledger says fixed 9d3bb62.",
 "Defect", "campaign-api loadAgents (join check).", "dialer-tcpa memory 7 Sep; ledger 8 Sep.", "Prior live (6–7 Sep)", 2, "memory dialer-tcpa-compliance-state; campaign-join-is-never-told-to-the-server; two-campaign-stacks-legacy-is-dead"],

[M, "AI receptionist / AI agents (voice + chat)", "AHEAD",
 "Knowledge base, AI receptionist, AI agents (29; 13 chat), playground, domains, sessions; per-session billing that actually meters, guards balance and charges the wallet.",
 "aiRoute (66) + aiV2Route (31) + livekitRoute; livekit_agent_sessions (101 docs).", "NOT a router target: a number pointed at AI fails (no AI branch).",
 "AI works; routing to it does not.", "References route to an AI agent as a menu/fallback destination.",
 "AI calls appear in no call report (different DB). Wire AI as a routable target (routing-parity C).", "Gap", "Router AI branch.",
 "ai-billing memory 4 Sep (49 charged sessions, $0.84 taken); performance research 3.3.", "Prior live (4 Sep)", 2, "memory ai-billing-is-the-working-meter; docs/performance-reports-research.md"],

[M, "Honest status badges on settings", "AHEAD",
 "Setting cards carry Active / In this app only / Coming soon / Off with a written contract (setting-card.tsx): 45 coming-soon and 17 app-only badges across 21 files today.",
 "—", "—", "Yes.", "Neither reference labels inert controls at all.",
 "Badges drift: ring time (was wrongly Active, may now be wrongly app-only), voicemail-to-text (app-only but nothing transcribes), handset admin password (coming-soon but pushed), transfer switches (Active but app-only). Change the badge in the same commit as the behaviour.", "Label", "—",
 "Badge inventory today.", "Code (today)", 2, "src/components/mcm/setting-card.tsx; docs/company-build-list.md"],
]
