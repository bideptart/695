# Mobile app — reference product review and feasibility

**Date:** 19 September 2026
**Status:** RESEARCH. Nothing built, nothing claimed, nothing deployed.
**Asked for:** review the reference mobile application the owner linked, establish
how it is built and what it contains, then decide whether to build our own for
Android and iOS against the existing unified platform.

---

## 0. What the link actually is

The owner supplied `play.google.com/store/apps/details?id=co.switchapp`.

**`co.switchapp` is the reference product's Android package.** The package name is
a legacy of the company's original name before it rebranded; the listing itself
resolves to the reference vendor's business communication app.

Triangulated across five independent sources, all agreeing on package → app →
vendor: the Play listing itself, apkcombo, apkmonk, apkfab and apkpure.

This matters because the project **already** benchmarks against this same vendor
in `docs/Billing-Deep-Audit-vs-Dialpad.docx`. This is not a new reference
product. It is the one we have been measuring against all along, now viewed
through its mobile client.

Per `_SHARED_RULES.md`: the vendor may be named in research documents like this
one. It must **never** appear in product UI text, code comments or commit
messages.

---

## 1. What the reference mobile app is, measured

| Fact | Android | iOS |
|---|---|---|
| Package / bundle | `co.switchapp` | App Store id `921879637` |
| Latest version seen | 60.0.0.1 (apkpure, 21 Jul 2026 scan) | 69.0.1 (~17 Sep 2026) |
| Download size | 118.9 MB | 351.1 MB |
| Minimum OS | Android 10.0+ | iOS 17.0+, iPadOS 17.0+, visionOS 1.0+ |
| Rating | 4.39 / 5, ~600k downloads | 4.6 / 5, ~4,500 ratings |
| Languages | not stated in sources read | 10 |
| Category | Communication | Business |

**Installed size is the headline number.** 119 MB on Android and 351 MB on iOS is
not a thin client wrapped around a website. That is a native binary carrying a
bundled media stack.

---

## 2. How it is built — evidence, and where inference begins

### Stated by sources

An Android library inventory reports the app carrying **41 libraries, including
Kotlin, Android Jetpack, Jetpack Compose and WebRTC**. (AppBrain's technology
section; the page blocks direct fetch, so this is via search-result summary and
is **weaker evidence than a direct read**. Treat as indicative, not proven.)

The iOS app's declared privacy manifest collects contact info, the contacts
list, audio data, photos/videos, user and device identifiers, usage and
diagnostics — consistent with a full-featured native telephony client, not a
wrapper.

### Inferred — clearly labelled as inference

These are **not** vendor statements. They are what the observed behaviour and the
platform rules require of *any* app that behaves this way:

1. **Native, not a WebView.** Kotlin + Jetpack Compose on Android. The size,
   minimum-OS floor and background-call behaviour all point the same way on iOS.
2. **WebRTC for media.** Confirmed as a bundled library on Android, and it
   accounts for a large share of the binary size.
3. **CallKit on iOS and ConnectionService on Android.** The app shows the
   operating system's own incoming-call screen and coexists with carrier calls.
   The sources note carrier calls take precedence and the best the app can do is
   hold its own call — that is precisely the documented behaviour of an app
   integrated with the system telephony framework.
4. **PushKit VoIP push on iOS, high-priority FCM on Android.** A phone that is
   asleep cannot hold a signalling socket open. Ringing a sleeping handset is
   only possible if the network wakes it. There is no other mechanism.
5. **No VPN support on mobile** is stated by the vendor's own support material,
   which is consistent with a stack that pins its own media paths.

---

## 3. What the reference mobile app contains

Compiled from the store listings and the vendor's public feature pages. The help
centre is behind Cloudflare and returned HTTP 403 to every fetch attempt,
including with a browser user-agent and a primed cookie jar, so the deeper
per-screen articles were **not** read. That is a gap in this review and is stated
rather than papered over.

**Calling** — place and receive calls; call transfer; call forwarding; call
routing; custom caller ID; merge calls into a group call; hold; call recording;
device switching mid-call between desktop, desk phone and handset (their "call
flip"); do-not-disturb with auto-reply.

**Messaging** — SMS and MMS to outside numbers; internal instant messaging.

**Voicemail** — visual voicemail; automatic transcription; custom greeting;
a copy of the audio and the transcript emailed.

**Meetings** — video conferencing from the handset.

**Intelligence** — automatic live call transcription; AI call summaries and
recaps generated after the call.

**Contacts** — company directory; rich contact profiles carrying CRM data,
email and calendar context.

**Supervision** — remote call monitoring and coaching from the handset.

### The rule worth extracting

The feature list is the least interesting thing here. The important observation
is **what they deliberately left off the handset**.

> **The mobile app carries the conversation. The web portal carries the
> configuration.**

Calls, messages, voicemail, contacts, meetings, presence and supervision are on
the phone. Routing design, queue construction, number porting, billing and
tenant administration are the web portal's job. Their own support material says
admin is *technically reachable* on mobile but is *designed for* the portal.

That single line decides the scope of our app and is the most valuable finding in
this document. Our web console has **70+ routes**. A mobile app built to that
shape would be unusable and would take a year. A mobile app built to the rule
above is roughly **six screens**.

A second rule, equally load-bearing:

> **A device is an endpoint, not a user.** One person has a desk phone, a browser
> and a handset registered at once. They ring together. "Move this call to my
> phone" is not a feature bolted on afterwards — it falls out of that design for
> free.

---

## 3b. AI on the handset — does the reference put it there?

Asked directly by the owner. The answer is not yes or no. **There are three kinds
of AI in a product like this and they live in three different places.** Conflating
them is how a mobile project doubles in size for nothing.

| Kind | Where it lives | What it is |
|---|---|---|
| Assists the person on the call | **On the handset** | Live transcript, post-call recap, sentiment, coaching prompts |
| Handles the customer instead of a person | **On the server** | Chatbot, AI agent, AI receptionist |
| Builds and configures the AI | **On the web portal** | Knowledge base, prompts, guardrails, playground, assistant setup |

### Kind 1 — confirmed present on their mobile app

Both store listings — Google Play and the App Store — state the app performs
**automatic call transcription**, produces call summaries, and supports **remote
call monitoring and coaching** from the handset. This is the app describing
itself and is the strongest evidence obtainable without decompiling it.

### Kind 2 — the chatbot is not "on" the phone, and architecturally cannot be

A chatbot runs server-side and converses with **the customer**, on a web widget,
by SMS, by email or answering a phone line. Whether the operator is holding a
handset is irrelevant to it.

Their AI agent page states that on escalation *"the AI Agent transfers the
conversation to a human with full context and a complete transcript."* **That
handover is the handset's actual role** in the chatbot story — receiving the
conversation with history attached, wherever the person is signed in.

### Kind 3 — not stated, and not guessed

Their feature page lists 14 agent-facing AI capabilities and 2 customer-facing
ones and **says nothing about mobile availability for any of them**. The help
centre would say and it returned 403 to every attempt. So beyond transcription,
recap and coaching, **this is NOT DOCUMENTED** and is recorded as unknown rather
than inferred.

### Consequence for our build

Our AI surface is **broader** than what the reference puts on a handset:
`captain/*` (assistants, inboxes, conversations, playground, guardrails,
response guidelines, documents, FAQs, actions, widgets, scenarios), plus
`ai-receptionist`, `ai-agent`, `ai-bot-session`, `AI-settings`, the knowledge
base, and `unified3-ai-service`. That is roughly **25 screens of configuration**.

**All of it stays on the web portal.** That is a saving, not a compromise, and it
is exactly the division the reference product uses.

### The piece of luck — verified in our own source

Live call transcription **already reaches the client over the socket**:
`esl-manager` `AzureTranscriptController` produces transcript events, and
`socket-api` `SocketController` relays `transcript`, `transcript-stop`,
`transcript-restart` and `transcript-prerecorded` through NATS.

A mobile client subscribes exactly as the browser does. **The one kind of AI that
genuinely belongs on a handset needs no new backend work.** Live transcript and
the written recap come almost free.

Placement in the app: **AI is not a seventh screen.** The transcript appears
inside the call screen; the recap lands in the call record; an AI-escalated
conversation arrives in Messages with its history attached and rings like
anything else.

---

## 4. Audit of our own platform against it

This is the part that decides whether the build is months or years. **Our backend
is far more ready for a mobile app than anyone on this project appears to
realise.**

Evidence is from the recovered backend source at `/home/ucaas/UCAAS/mcm-repos/`
on **server 215**, and from the frontend at `/home/ucaas/mycountrymobile-web` on
**215**. Nothing in this section was tested against the running system on 181.
Everything here is **source evidence only** and is therefore OPEN, not CONFIRMED.

| Their capability | What exists here | Does anything act on it | Missing | Buildable now |
|---|---|---|---|---|
| SIP registration per device | **Yes.** `default-api` returns `sip_credentials` `{wss_url, domain, extension, password}` at login; the web client registers as `sip:{extension}_web@{domain}` | Yes — live calling works in the browser today | A second device suffix for the handset | Yes |
| Per-device identity | **Yes.** `IUser.device_type: "A" \| "I" \| "W" \| "D"` — Android, iOS, Web, Desk. `DeviceSecurityModel` stores one row per device | Yes — login writes it | Nothing | Yes |
| iOS VoIP push (PushKit) | **Yes, already written.** `notification-api` `NotificationService` builds an APNs message with `"apns-push-type": "voip"`, `apns-priority: 10`, `VOIP_APNS_TOPIC` and a `.pem` credential | Route `POST /notification/push` exists, commented `// VoIP & call` | Real Apple credentials; nothing in the **call path** calls it | Yes |
| Android FCM high-priority | **Yes, already written.** Same service, `deviceType === "A"` branch | Same route | Nothing in the call path calls it | Yes |
| VoIP device token storage | **Yes.** `device_token` and `device_token_voip` columns on `User` and `DeviceSecurityModel`; the login validator accepts both and **requires** `device_type` | Yes — login persists them | Nothing | Yes |
| Media / WebRTC | **Yes.** FreeSWITCH + Kamailio on 181, Kamailio is the public SIP edge on `0.0.0.0:5060/5061` | Yes — 16 live channels observed 18 Sep | Mobile NAT keepalive behaviour unknown | Probably |
| Messaging | **Yes.** `sms-api`, `chat-api`, and push already fires on inbound SMS | Yes | Mobile client | Yes |
| Voicemail + transcription | **Yes.** `default-api VoicemailProcess`, `asr-manager` | Yes | Mobile client | Yes |
| Call recording | **Yes**, 666 recordings uploaded in 14 days to 18 Sep | Yes | Mobile client | Yes |
| Contacts / directory | **Yes.** `contact-api`, `directory-manager` | Yes | Mobile client | Yes |
| Video meetings | **Yes.** `video-api`, Jitsi | Yes | Mobile client | Yes |
| AI transcription / recaps | **Yes.** `esl-manager` Azure transcription, `unified3-ai-service` | Yes | Mobile client | Yes |
| **Inbound call wakes a sleeping handset** | **NO** | **No** | **The whole link** | **This is the one real build** |
| Native call screen (CallKit / ConnectionService) | No — browser only | No | Everything | Yes, in the app |
| The app itself | **Does not exist** | — | Everything | — |

### The two findings that matter

**Finding A — the backend was built for a mobile app that was never built.**
The login endpoint does not merely tolerate `device_type`; Joi **requires** it,
and validates it against `A`, `I`, `W`, `D`. Somebody designed this API expecting
Android and iOS clients. The VoIP push service is written, with an Apple VoIP
topic and a PEM file path. This is not a greenfield mobile project. It is a
**half-finished one where the hard backend half is the half that exists**.

Searched for mobile app source across `/home/ucaas` — Xcode projects, Gradle
builds, `pubspec.yaml`, Podfiles, Capacitor configs. **Zero results.** Control:
the identical `find` returned many `package.json` files, so the search works and
the zero is real. There is no mobile app source on 215, and none of the 27
Bitbucket repositories is a mobile client.

**Finding B — the inbound-call push link is genuinely missing.**
An initial grep suggested `esl-manager` referenced push in 11 files. **That was
wrong** — every hit was JavaScript `Array.push()`. Re-tested against the actual
notification endpoint: the callers of `notification-api` are `chat-api`,
`campaign-api`, `contact-api` and `default-api`'s SMS path. **No service in the
call path calls it.** Control: `device_token_voip` returns 20 files with the same
search shape, so the search works and the zero is real.

Consequence, in plain terms: **today, an incoming call would only ring the app
while the app is open on screen.** Lock the phone and the call is missed. Closing
that gap is the critical path for the entire project.

---

## 5. How we should build it — recommendation

**Recommended: React Native, one codebase, both stores.**

| Approach | Verdict |
|---|---|
| **React Native** ✅ | Matches the TypeScript/React skill already on this project. Shares the API layer, types and business logic with the web console. The two hard parts have mature, well-trodden libraries: `react-native-callkeep` (CallKit **and** ConnectionService), `react-native-webrtc`, `react-native-voip-push-notification` (PushKit), `@react-native-firebase/messaging`. JsSIP — **the exact library the web console already uses** — runs on React Native with the WebRTC shims, so the signalling logic in `dialpad-context.tsx` is largely portable. |
| Native Kotlin + Swift | What the reference vendor does, and the best possible result. Roughly double the work and needs two specialist teams. Correct at 600,000 downloads; wrong at zero. |
| Flutter | Technically just as capable. Introduces Dart, which appears in none of our 29 repositories. No reason to pay that cost. |
| Capacitor / WebView wrapper ❌ | **Do not do this.** A WebView cannot drive CallKit or ConnectionService properly, background audio is unreliable, and Apple routinely rejects repackaged websites under guideline 4.2. Our console is a 70-route desktop application — the wrong shape for a handset regardless. This is the option that looks cheapest and fails latest. |

### What the app should contain — six screens, not seventy

Following the rule extracted in section 3:

1. **Keypad / call** — dial, in-call controls, hold, transfer, merge, move-to-device
2. **Recents** — call history, tap to redial, recordings
3. **Messages** — SMS/MMS and internal chat
4. **Voicemail** — visual list with transcripts
5. **Contacts** — company directory and personal contacts
6. **Me** — presence, do-not-disturb, call forwarding, device settings

Administration stays in the web portal. That is deliberate, it is what the
reference does, and it is what makes the app shippable this year.

### Build order — the risky thing first

The usual instinct is to build the screens first because they are visible. That
is backwards. The screens are the easy part and the push link is the part that
can fail.

- **Stage 0 — prove the ring.** Before any app design work: build the inbound
  call → `notification-api /notification/push` link, and prove one locked
  handset rings. A throwaway test app is enough. **If this does not work,
  nothing else matters.**
- **Stage 1 — one working call.** Register the handset as a second SIP endpoint
  (`{extension}_mobile@{domain}`, alongside the existing `_web`), CallKit and
  ConnectionService wired, answer and talk both directions.
- **Stage 2 — the six screens**, against APIs that already exist.
- **Stage 3 — store submission**, review, and phased release.

---

## 6. What this needs that we do not have

Stated plainly so none of it is a surprise later.

- **Apple Developer Program** — 99 USD/year. Required before an iOS build can
  reach any device that is not physically plugged in.
- **A PushKit VoIP certificate** from Apple. The code already expects
  `VOIP_PEM_FILE_NAME` and `VOIP_APNS_TOPIC`; those need real Apple credentials.
- **Google Play Developer account** — 25 USD once.
- **Kamailio behaviour for mobile registrations** is unverified. Handsets move
  between networks and sit behind carrier NAT. Whether our edge keeps those
  registrations alive, or whether we move to push-based registration
  (RFC 8599), is an open question for the VoIP engineer.
- **App Store review for a VoIP app** is stricter than average, and the first
  submission is rarely the one that passes.

---

## 7. The honest conflict the owner must weigh

`docs/WORKING-AGREEMENT.md` section 7 sets a stabilisation order, and item 10
reads: *"Only then restart normal feature development."*

Items 1 to 9 are **not** finished. There are still no GitHub Actions, no
browser tests, no single test gate, 54 worktrees and 86 unorganised modified
files. A mobile application for two platforms is the largest new feature line
this project could open.

Raising this is not a refusal, and it is not a recommendation to stop. It is the
agreement the owner signed on 18 September, and the owner is the one entitled to
set it aside. **It is stated here so the decision is made deliberately rather
than by drift.**

Two things make the case less stark than it looks:

- **Stage 0 is not feature work.** Proving the push link is a backend
  investigation on 181, in the same family as the recording-upload diagnosis
  already in progress. It can be done without opening the mobile build.
- The mobile app is a **new codebase in a new repository**. It does not add to
  the 86 unorganised files or the 54 worktrees, and it cannot destabilise the
  live console.

---

## 8. What was NOT checked

- The reference vendor's help centre. Cloudflare returned 403 to every attempt.
  Per-screen detail on their mobile app is therefore **absent** from this review.
- The reference Android binary was not downloaded or decompiled. The library
  list is second-hand via a search summary and is the weakest evidence here.
- Nothing in section 4 was tested on the running system on **181**. It is all
  source evidence from **215**. The push service may be written and not
  deployed, or deployed and misconfigured. **Stage 0 must establish this against
  181 before any build begins.**
- Whether any Apple or Google developer account already exists for the business.
- Whether a mobile app was previously built by an outside contractor. The
  backend evidence strongly suggests one was at least specified.

---

## 9. Status

**OPEN.** This is research. No branch, no code, no deployment. The next action is
the owner's decision, not a build.

---

## 10. BUILD RECORD — 19 September 2026

The owner approved building without further questions, on the recommendation
above. This records what was actually done. Status words are used exactly.

### Stage 1 — prove the ring. Partly settled, on 181.

Read-only checks on **104.194.8.181** (`reliablesite`):

| Check | Result | Status |
|---|---|---|
| `notification-api` process | online, pm2 id 6, pid 410518, 18h uptime | **TESTED** |
| `POST /api/v1/notification/push` | live — probe returned `422 {"error":{"message":"Domain is required"}}` | **TESTED** |
| Firebase credentials | present: `public/ucaas-f36a6-firebase-adminsdk-fbsvc-0bfb2e2d4e.json`, project `ucaas-f36a6` | **TESTED** |
| Apple VoIP certificate | **ABSENT.** `VOIP_PEM_FILE_NAME` unset; no `.pem`/`.p8`/`.p12` in the service. Control: same search for `.json` found 2 files | **OPEN — blocked on Apple** |
| Inbound call → push | still missing; code written, not applied | **OPEN** |

**Verdict: Android can be made to ring. iOS cannot until an Apple Developer
account exists.** The remaining work on Android is applying `backend-link/`.

### What was built

New repository: **`/home/ucaas/mycountrymobile-mobile`**, commit `a47db77`,
41 files. React Native, one codebase for both platforms.

- Six screens — Keypad, Recents, Messages, Voicemail, Contacts, Me — plus
  Login, In-call and Conversation.
- JsSIP over WSS registering as `{extension}_mobile@{domain}`, alongside the
  browser's `_web`.
- CallKit and ConnectionService wired to SIP in both directions.
- Apple VoIP push and Android FCM, reported to CallKit inside the push
  callback as iOS requires.
- Live call transcript over the existing socket relay — no new backend.
- Every endpoint read from the web console's route table, none invented.
- `backend-link/` — the missing inbound-call → push link, complete.

### Verification

| Check | Result |
|---|---|
| `tsc --noEmit` | **exit 0** — passes. Caught and fixed one real error (`react-native-callkeep` requires `additionalPermissions`) |
| `eslint src` | **0 errors**, 27 inline-style warnings. Two real errors found and fixed properly, not silenced |
| Ran on a device | **Never.** No phone has run this |

So: **TESTED** for automated checks. **CLAIMED** for everything behavioural.
Nothing here is CONFIRMED — that is the auditor's word.

### Backup — done before any testing, per section 2

Pushed to `github.com/bideptart/mycountrymobile-web` branch **`mobile-app-v1`**.
Verified by round-trip: local and remote both `a47db779ae26c236373f82cf101e5fdbe4fa1557`.

### What was deliberately NOT done

- **`backend-link/` was not applied to the backend repositories.** On 19 Sep
  `esl-manager` had 7 uncommitted files and `default-api` had **153**, both
  from other agents. The working agreement requires preserving unfinished work
  and forbids two builders in the same files. The code is complete and waiting.
- **Nothing was deployed.** No approval was sought or given for a deployment,
  and the push link sits in the live call path.
- **No Apple or Google developer account was bought.** Not something an agent
  should do with the owner's money unasked.

### Next action

Apply `backend-link/`, switch `MOBILE_CALL_PUSH_ENABLED=true`, and ring one
locked Android handset — with the sign-out control, so the ring proves the push
caused it. Until that passes, the app is unproven regardless of how it looks.
