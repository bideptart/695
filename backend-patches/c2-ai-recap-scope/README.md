# N-4 — the AI recap of a call is the call

The re-audit (`docs/REAUDIT-SECURITY-2026-09-21.md` §7, N-4) said
`routers/aiRoute.js` is live on 181, serves transcripts/recaps/summaries, and
sits outside `backend-patches/c2-recordings-scope/`. It did not audit the
route's authorization and said so.

I audited it. **It is a live exposure, and it is the same shape as the
recording one.** Nothing here is deployed.

---

## 1 · The one sentence

`POST /api/ai/call/recap/get` takes a `call_uuid` from the request body,
is scoped by `company_uuid` off the session and by nothing else, so **any
signed-in person can read the summary, action items, purpose, outcome,
keywords, intent and sentiment of any colleague's call in their company** by
naming its uuid. Narrowing the audio and leaving the text is no narrowing.

---

## 2 · The census — every endpoint that could carry call content

Read on **104.194.8.181** (`ssh mcm-api-new`, `hostname` = `reliablesite`),
21 Sep 2026, read-only. Live `.js` files under `/var/www/prod/default-api/dist`
only; the 40-odd `.bak-*` copies beside them are not mounted and are excluded.

The search was `^[a-zA-Z]+Route\.(post|get|put|delete)\(.*(transcript|recap|
summar|sentiment|recording)` over `routers/*.js`, with
**a positive control** (`aiRoute.post("/call/recap"` → 1, a line known to be
there) and **a negative control** (`zzqqnothing` over the same 134 files → 0),
so neither a hit nor a zero is a bad grep.

| # | Endpoint | file:line | Guard on the live line | Exposes call content? | Verdict |
|---|---|---|---|---|---|
| 1 | `POST /api/ai/call/recap` | `routers/aiRoute.js:246` | `AuthMiddleware` only | **YES** — generates and stores a recap of any call uuid | **NARROWED HERE** |
| 2 | `POST /api/ai/call/recap/get` | `routers/aiRoute.js:269` | `AuthMiddleware` only | **YES** — returns the stored recap verbatim | **NARROWED HERE** |
| 3 | `POST /api/ai/call/recap/update` | `routers/aiRoute.js:289` | `AuthMiddleware` only | **YES** — reads then rewrites a colleague's recap | **NARROWED HERE** |
| 4 | `POST /api/ai/conversation/summarize` | `routers/aiRoute.js:159` | `AuthMiddleware` | No — the transcript comes **from the request body**; nothing is read from storage and nothing is stored | out of scope, by reading the handler |
| 5 | `POST /api/ai/conversation/ask` | `routers/aiRoute.js:176` | `AuthMiddleware` | No — same, body-supplied messages | out of scope |
| 6 | `POST /api/ai/conversation/suggest-replies` | `routers/aiRoute.js:203` | `AuthMiddleware` | No — same | out of scope |
| 7 | `POST /api/ai/message/rewrite` (+ `/feedback`) | `routers/aiRoute.js:113,142` | `AuthMiddleware` | No — text in, text out. The feedback route deliberately stores no message text | out of scope |
| 8 | `POST /api/ai/summarize/knowledge-base` | `routers/aiRoute.js:39` | `AuthMiddleware` | No — knowledge base, not calls | out of scope |
| 9 | `POST /api/ai/agent/session/list`, `/agent/session/get` | `routers/aiRoute.js:196,197` | `AuthMiddleware` | Chat-bot sessions, **not** call content | **NOT AUDITED** — adjacent, needs its own pass. Recorded, not fixed, not claimed safe |
| 10 | `GET /api/media/:uuid/:type/:file_name` | `routers/mediaRoute.js:27` | `RequirePermission` | YES | already `c2-recordings-scope` |
| 11 | `POST /api/tenant/run-call-history-sentiment-migration` | `routers/tenantRoute.js:31` | `RateLimit` + `PrivateCallAuth` | YES, but private-call auth, not a signed-in user | out of scope |
| 12 | `POST /api/internal/call-recording` | `routers/internalRoute.js:22` | `PrivateCallAuth` | write-side, private auth | out of scope |
| 13 | `POST /api/callqueue/agent-day/summary`, `/notes-disposition/summary` | `routers/callQueueRoute.js:44,60` | `AuthMiddleware` only | Disposition and notes aggregates, not transcript text | **NOT AUDITED** — recorded for the reporting lane |
| 14 | `POST /api/campaign/...summary` (7 routes) | `routers/campaignRoute.js:38,55,57,58,63,73,75` | `AuthMiddleware` + `RequirePermission("campaign.action.summary")` | aggregates | has a permission gate; out of scope |
| 15 | **`POST /api/contact/activity-call-transcription/save`** | `routers/contactRoute.js:75` | **NO auth middleware at all** | writes call transcription text into contact activity | **NEW FINDING, NOT FIXED HERE** — see §5 |
| 16 | **`POST /api/video/save-recording`** | `routers/videoRoute.js:19` | **NO auth middleware at all** | writes a meeting recording record | **NEW FINDING, NOT FIXED HERE** — see §5 |

Rows 15 and 16 are real: `grep -n "\.use(" routers/contactRoute.js
routers/videoRoute.js` returns **nothing** (so there is no router-level
`auth`), while the positive control `grep -c AuthMiddleware_1.default
routers/contactRoute.js` returns **28** — twenty-eight sibling lines on the
same router do carry it and these two do not.

**`captain-api` is a different programme and was not touched.** Evidence that
it is a separate service, not part of this one:
`grep -rl "monitor-call\|recording-row" /var/www/prod` names only
`socket-api`'s own bundle; the captain console's API lives in `captain-api`'s
`admin.py` on a different host per `MEMORY.md`. Out of scope, recorded.

---

## 3 · What this package installs

| File | | |
|---|---|---|
| `middlewares/AiRecapScopeGuard.js` | NEW | the express guard, report mode by default |
| `routers/aiRoute.js` | EDIT | the guard onto rows 1, 2 and 3, **before** the handler |

**It ships no decision and no lookup of its own.** It calls
`helpers/recordingScope.decideRecordingAccess`, resolves reach with
`services/RecordingScopeService`, and reads `RECORDING_SCOPE_ENFORCE` — all
three installed by `c2-recordings-scope`. A second copy of a rule is a second
thing to get wrong, and the whole point of N-4 is that the audio and the text
must answer the same question.

Two files in `c2-recordings-scope`'s install payload were extended so the same
lookup can be asked by call uuid as well as by file name:
`tenantRecordingScope.recordingRowForCall`, and `recordingRowHandler` accepting
`call_uuid`. One handler, one row, so the media guard and the recap guard
cannot decide on rows fetched two different ways.

**List filters in the query; single-item reads re-check the row.** All three
recap endpoints are single-item, and each re-checks. There is no recap LIST
endpoint — `grep 'aiRoute.post("/call/recap/list"'` → 0, and recaps reach a
list only through tenant-api's call history, which `c2-recordings-scope`
already narrows inside the `where`.

**The switch.** `RECORDING_SCOPE_ENFORCE`. Default **report**: anything that is
not exactly the word `enforce` logs one `would-refuse` line and lets the
request through. On 181 today it is unset, so **deploying this changes no
answer** — it starts measuring. `ADMIN_SCOPE_ENFORCE=report` and
`PERMISSION_ENFORCE=enforce` were read on the same host for contrast.

---

## 4 · Position in the patch chain

`routers/aiRoute.js` is patched by **no other package in this repository**
(`grep -rl "routers/aiRoute" backend-patches/` → this package only; positive
control `grep -rl "routers/mediaRoute"` → `c2-recordings-scope`, a file that
another package really does name). So this patcher pins **the original live
md5, `2b4e83785191f67eaf06fa801e739f50`, and nothing else**, and refuses if a
future package gets there first rather than writing over it.

Deploy order, enforced by the patcher itself (it refuses and names the missing
package):

1. `c2-recordings-scope/patch_default_api_recording_scope.py --apply`
2. `c2-recordings-scope/patch_tenant_api_recording_scope.py --apply`
3. `c2-ai-recap-scope/patch_default_api_ai_recap_scope.py --apply`

Roll back in the reverse order: this guard requires that decision module, so
removing the decision first would leave a guard that throws at module load.

---

## 5 · What is NOT fixed here, said out loud

* **Rows 15 and 16 — two unauthenticated POST routes.** They are **writes**,
  not reads, so they are a different defect from the one this package closes,
  and putting a reach guard on them would be the wrong fix. They are recorded
  for the board with the evidence above. **Not fixed. Not safe. OPEN.**
* **Row 9** — AI chat-bot sessions. Adjacent, unexamined, recorded.
* **Row 13** — queue day and notes-disposition summaries. Unexamined.
* **Nothing is deployed.** No live request pair was run, because no deploy and
  no disposable company were approved. Every claim here is static, live-byte
  and harness evidence.

## 6 · The proof

```
node tests/ai-recap-scope-test.cjs                  -> exit 0   41 checks, 0 failed
MCM_N4_MUTANT=1 node tests/ai-recap-scope-test.cjs  -> exit 1   42 checks, 13 failed
```

The harness applies the real patcher to a copy of the real live bytes, lifts
the three handlers out of the patched result and drives each behind the real
guard. Every attack is paired with the control that proves the 403 is a refusal
and not a broken route. The mutant takes the guard out of the chain — which is
the shape the platform is in today — and the attack rows fail, including
`2.2 and no call content came back with the refusal`.

## 7 · The live test an auditor should run after deploy

With `RECORDING_SCOPE_ENFORCE=enforce`, two disposable accounts in one
disposable company, agent A (extension 2001) and agent B (2002), and one call
that belongs to B:

* **Attack** — as A: `POST /api/ai/call/recap/get {"call_uuid": "<B's call>"}`
  → expect **403** and no `result.recap`.
* **Control** — as B, the identical request → expect **200** with the recap.

Without the control a 403 only proves the endpoint is broken. Delete both
accounts afterwards. Never use a real customer's credentials for this.
