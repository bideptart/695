# The missing link — inbound call wakes a sleeping handset

**Status: NOT APPLIED. NOT DEPLOYED. Source only.**

These two files close the one gap that stops a mobile app working. They are
written against the real code on server 215 and the real running services on
181, but they have **not** been dropped into the backend repositories, for a
stated reason.

## Why these are here and not in the backend repos

On 19 September 2026 both target repositories had other agents' uncommitted
work in flight:

| Repository | Branch | Uncommitted files |
|---|---|---|
| `esl-manager` | `feat/progressive-dialer` | 7 |
| `default-api` | `feat/campaign-calling-rules-passthrough` | **153** |

The working agreement says *"Preserve other developers' and agents' unfinished
work"* and *"One builder per feature. Never both editing the same files."*
Creating a branch in a repository with 153 uncommitted files risks exactly the
kind of loss this project has already suffered. So the code is complete and
ready, and the decision to apply it belongs to whoever owns those branches.

## What Stage 1 established on 181

Read-only checks on **104.194.8.181** (`reliablesite`), 19 September 2026:

| Check | Result |
|---|---|
| `notification-api` process | **online**, pm2 id 6, pid 410518, 18h uptime |
| Push route `POST /api/v1/notification/push` | **live** — answered a probe with `422 {"error":{"message":"Domain is required"}}`, which proves the route exists and validates |
| Firebase credentials | **present** — `public/ucaas-f36a6-firebase-adminsdk-fbsvc-0bfb2e2d4e.json` |
| FCM env | **set** — `FCM_PROJECT_ID`, `FCM_SERVICE_ACCOUNT_FILE_NAME` |
| Apple VoIP env | `VOIP_APNS_TOPIC`, `VOIP_URL`, `VOIP_PUSH_API_URL` set |
| Apple VoIP **certificate** | **ABSENT.** `VOIP_PEM_FILE_NAME` is not set, and no `.pem`, `.p8` or `.p12` exists anywhere in the service. Control: the same search for `.json` returned two files, so the search works and the zero is real |

### What that means in one line

**Android can be made to ring as soon as these two files are applied. iOS
cannot, until an Apple Developer account exists and a VoIP push certificate is
installed.** That is a purchasing and provisioning task, not a coding one.

## Applying it

### 1. `default-api`

Copy `default-api/CallPushController.ts` to
`src/controllers/Internal/CallPushController.ts` and register one route
alongside the other internal routes:

```ts
this.router.post(`/api/internal/call-push`, this.callPush.callPush);
```

Add to `.env` on 181:

```
INTERNAL_SERVICE_KEY=<a long random string, shared with esl-manager>
```

`NOTIFICATION_API_URL` is already set.

### 2. `esl-manager`

Copy `esl-manager/MobilePushController.ts` to
`src/controllers/MobilePushController.ts` and add **one line** to
`ESLController.handleEvent`, in the existing `CHANNEL_CREATE` case:

```ts
case "CHANNEL_CREATE":
  MobilePushController.onChannelCreate(event);   // <- added
  // ... existing dispatch unchanged
```

Add to `.env` on 181:

```
MOBILE_CALL_PUSH_ENABLED=false
INTERNAL_SERVICE_KEY=<the same string as default-api>
MAIN_API_URL=<already set>
```

### 3. Switching it on

Deploy with `MOBILE_CALL_PUSH_ENABLED=false`. Nothing changes: every function
returns immediately. Confirm both services are healthy, **then** set it to
`true` and restart only `esl-manager`.

This ordering means the deploy and the behaviour change are two separate events
that can be judged separately — and rolled back separately.

## Proving it works

The control discipline this project requires, applied to this feature:

1. **Positive** — sign in on an Android handset, lock it, call the extension
   from another phone. It must ring within about three seconds.
2. **Control** — sign out on the handset and repeat. It must **not** ring. A
   test that only ever shows a ring proves nothing about whether the push
   caused it.
3. **De-duplication** — one call must produce exactly one ring. Check
   `pm2 logs esl-manager` for a single `MobilePushController` entry per call.
4. **No regression** — with the flag on, the web console and desk phones must
   still ring exactly as before. This is the check that matters most, because
   this code sits in the live call path.

## Risk

| | |
|---|---|
| Blast radius | The call path on 181. This is the highest-consequence area of the platform. |
| Mitigation | Feature flag defaulting off; fire-and-forget with a 2-second timeout; every error caught and logged, never thrown. |
| Worst case if the resolver is down | Calls connect exactly as they do today; mobile handsets are simply not woken. |
| Rollback | Set `MOBILE_CALL_PUSH_ENABLED=false` and restart `esl-manager`. No code change, no redeploy. |
