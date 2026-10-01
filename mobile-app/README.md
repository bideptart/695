# My Country Mobile — handset app

Android and iOS client for the unified platform, from one React Native
codebase. It connects to the same API and the same switch as the web console
at `unified.mycountrymobile.com`.

**Status: built, not tested on a device, not released.** Nothing here has run
on a phone. See *Honest status* below before believing anything about it.

---

## The idea in one line

> The phone carries the conversation. The website carries the configuration.

Calls, messages, voicemail, contacts and availability are here. Call routing,
queues, numbers, billing and assistant setup stay on the website — deliberately,
because that is where that work is actually done, and because a seventy-screen
desktop console on a handset would be unusable.

Six tabs: **Keypad · Recents · Messages · Voicemail · Contacts · Me**

---

## How it connects to the existing platform

Nothing here invents a backend. Every endpoint was read from the web console's
own route table.

| What | Where it comes from |
|---|---|
| Sign-in | `POST /api/login`, with `device_type` `A` or `I` — the API already requires it |
| Phone account | `sip_credentials` returned at login: `wss_url`, `domain`, `extension`, `password` |
| Registration | `sip:{extension}_mobile@{domain}` over WSS, via JsSIP — the same library the web console uses |
| Recents | `POST /api/tenant/xml/call-logs` |
| Messages | `POST /api/v1/sms/list`, `POST /api/v1/sms/send` |
| Voicemail | `POST /api/tenant/voicemail/action` |
| Contacts | `POST /api/contact/list` and `POST /api/user/list` |
| Availability | `POST /api/user/update-status` |
| Live transcript | the existing socket relay — `esl-manager` produces it, `socket-api` relays it |
| Waking a sleeping phone | `notification-api` → Apple VoIP push / Android FCM |

### The `_mobile` suffix matters

The web console registers as `{extension}_web`. This app registers as
`{extension}_mobile`. If both used one identity, whichever registered last
would silently receive every call and the other would go dead with no error
shown anywhere. Separate identities make them **ring together** — which is also
what makes moving a live call between devices possible without building
anything for it.

---

## Honest status

Written in the project's own status words. Nothing here is CONFIRMED, because
confirming your own work is not allowed on this project.

| Part | Status | Note |
|---|---|---|
| App source, all six screens | **CLAIMED** | Complete and internally consistent. Never compiled — `node_modules` is not installed |
| Sign-in, SIP, call control | **CLAIMED** | Written against the real contracts read from source |
| `notification-api` deployed and live on 181 | **TESTED** | Process online 18h; push route answered a probe with a proper `422` |
| Android push credentials on 181 | **TESTED** | Firebase service account present, project `ucaas-f36a6` |
| **iOS VoIP push certificate** | **OPEN — blocked** | Absent on 181. Needs an Apple Developer account. Verified with a control |
| **Inbound call → push link** | **OPEN** | Written, in `backend-link/`. Not applied, not deployed |
| Anything on a real handset | **OPEN** | No device has ever run this |

### What is deliberately not built

- **Attended transfer.** Blind transfer works; attended needs a second call leg
  and was left out rather than shipped half-working.
- **More than one call at a time.** A second incoming call is refused with
  "busy here" so the caller hears something truthful.
- **Video.** The platform has it; the handset does not, in this version.
- **Assistant hand-over into Messages.** Designed for, not wired up. The
  Messages screen says so on screen rather than implying otherwise.
- **All administration.** By design, not omission.

---

## Getting it running

```bash
npm install
```

Then follow **`android/SETUP.md`** and **`ios/SETUP.md`**. Those are not
optional — without the native configuration the app builds and runs but cannot
ring when the phone is asleep, which is the whole point.

```bash
npm run android
npm run ios
```

Before either will ring a locked phone, **`backend-link/` must be applied and
switched on**. Read `backend-link/README.md` first; it explains why those files
are not already in the backend repositories.

---

## Order of work

1. **Apply `backend-link/` and prove one locked Android phone rings.** Nothing
   else matters until this works. Android only — iOS is blocked on Apple.
2. Buy the Apple Developer account, create the VoIP certificate, install it.
3. Test one real call end to end on each platform.
4. Test the six screens against real data.
5. Store submission.

---

## Layout

```
src/
  api/          client, auth, resources  — every path read from the web console
  telephony/    SipService, CallKeepService, PushService
  state/        AppState, useLiveTranscript
  screens/      the six tabs, plus Login, InCall, Conversation
  navigation/   tabs and stack
  ui/           theme and shared components
backend-link/   the missing inbound-call → push link (NOT applied)
android/ ios/   native setup, written down rather than assumed
```

The three files in `telephony/` are where the difficulty lives. Read the
comments there before changing anything: most of them record a specific failure
that produces no error message.
