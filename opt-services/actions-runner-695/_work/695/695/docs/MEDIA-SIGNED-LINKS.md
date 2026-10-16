# Signed media links and the greeting/IVR/queue guards (MCM_MEDIA_SIGNED_LINKS_V1)

For the Unified and Acepeak review. 695 server: 45.58.113.194. Written 16 Oct 2026.

This is the round after `docs/MEDIA-PATH-FIX.md` (MCM_MEDIA_PATH_FIX_V1). That
kit closed the path traversal. This one closes the guessable-name exposure on
the public media route (Part 1), and greet-exposure findings D to G (Part 2).
H is only a design proposal here; nothing for it is built.

Kit: `server/services-104/apply-media-signed-links.sh` and
`server/services-104/media-signed-links/`. Nothing in this round is live.

**The default release (`--apply` with no flag):** the links are in grace
(`MEDIA_LINK_MODE=log`) and the new permission checks only report
(`GREET_PERMISSION_MODE=report`). Nothing a person does today is refused. The
only refusals are a present-but-invalid link signature, an over-quota base64
upload, and the internet-reachable `ai-bot-login`, which has no caller on 695.
Each enforcement is switched on later, on its own and explicitly:
`--enforce-links` and `--enforce-perms`.

---

## 1. Root cause

### 1.1 Part 1: public, guessable media links

`GET /api/media/direct/:uuid/:type/:file_name` answers without a session for
two types, `fax` and `video_recording`. It has to, because the people fetching
those files have no account here:

- the fax carrier (Telnyx), which fetches the PDF from the `media_url` we hand it;
- the meeting recording viewer.

The URL was the whole credential, and the names can be guessed:

| type | name | where the name comes from |
|---|---|---|
| fax, received | `inbound-<faxId>.pdf` | sms-api `FaxMediaStore.store`; faxId is the carrier's id |
| fax, sent | the name media-api gave the portal's upload | portal `send-fax-modal` |
| video_recording | `<room>_<timestamp>.webm` | the browser recorder |

The company uuid is not a secret either: it is in every portal URL and in
links people share. So anyone who has seen one company's uuid could try names.
After the path fix nobody can climb out of `<uuid>/<type>/`, but inside it the
only thing between a stranger and a fax was guessing a name.

### 1.2 Part 2, D and E: writes with no permission check

`PERMISSION_ENFORCE=enforce` is set, but the routes below had only
`AuthMiddleware`. Any signed-in member, an AGENT included, could:

- change a company's IVR prompts (`POST /api/tenant/ivr/upsert`, `routers/tenantRoute.js:54`);
- change queue greetings (`POST /api/call-queue/save`, `routers/callQueueRoute.js:27`,
  forwarded to campaign-api `queue/upsert`). The guarded version in the
  commented-out block at `:17` uses `phone_system_action.access.QUEUE.action.*`,
  a path that resolves in 0 of 24 live trees (`constants/c12Permissions.js`),
  so it would not have worked if it had been switched on;
- create, rename, run text-to-speech on and delete library greetings
  (`/api/tenant/greeting/*`, `tenantRoute.js:46-52`, gap G11).

### 1.3 Part 2, F: quota bypass and a false 200

- `POST /api/tenant/greeting/voice-upload-base64` (`TenantController.js:1032-1158`)
  asks media-api for an upload URL itself and PUTs the bytes. It never went
  through `MediaController.getUploadSignedUrl`, where the plan storage quota is
  enforced (`MediaController.js:86-118`). So it bypassed the quota.
- tenant-api `IvrFilesRepository.createGreeting` catches a failed insert and
  returns `null`. `IvrFilesController.createGreeting` then answered
  **200 "saved successfully"** anyway.

### 1.4 Part 2, G: a token from body-supplied ids

`POST /api/ai-bot-login` (`AuthController.js` `aiBotLogin`, about lines 897-924)
signs a JWT for whatever `sessionId` the body names. The validator asks for a
`token` field but nothing ever checks it. It is reachable from the internet
through nginx (`app.use("/api", authRoute)`), behind a rate limit of 10 per
minute per IP.

---

## 2. Who calls the public route (the callers found)

Searched: the dist of every service under `/var/www/prod`, `/opt/esl-manager`,
`/opt/fs-xml-api-1.2.5`, `/opt/recording-control`, `/root/livekit-service`,
`/opt/mcm-livekit`, the source in `/root/UCAAS/mcm-repos/{sms-api,video-api}`,
the repo copy `server/services-104/sms-api-fax/src`, and the portal at
`origin/staging` (`/home/695-web/src`).

| who | what it builds | dist | source |
|---|---|---|---|
| sms-api, outbound fax | hands the portal-built document URL to the carrier as `media_url` | bundle module `./src/repositories/FaxRepository.ts`, `sendFax` → `this.carrier.send({ mediaUrl })` | `src/repositories/FaxRepository.ts:214-216` |
| sms-api, inbound fax | stores our own copy and records `storedMediaUrl = <public api>/api/media/direct/<company>/fax/inbound-<faxId>.pdf` | `./src/services/FaxMediaStore.ts` | `src/services/FaxMediaStore.ts:35` |
| sms-api, every fax answer | returns `mediaUrl` / `storedMediaUrl` to the portal (list, thread, webhook result) | `./src/controllers/FaxController.ts` `run` | `src/controllers/FaxController.ts:37` |
| sms-api, check | `checkMediaUrl` accepts only `/api/media/direct/<own company>/fax/<file>`. It reads the pathname only, so a query string is fine | `./src/helpers/fax.ts` | `src/helpers/fax.ts:290-320` |
| video-api, admin meeting list | `fileUrlRecording = MAIN_API_URL + /api/media/direct/<company>/video_recording/<name>`, then a HEAD for the size | `./src/repositories/MeetingRepository.ts` (`listingMeetingAdmin`) | `src/repositories/MeetingRepository.ts:1553` |
| video-api, meeting detail | `fileUrl = ...same...`, then a HEAD | same module (`getMeetingDetail`) | `:1694` |
| portal, send fax | builds the unsigned `.../direct/<company>/fax/<name>` after upload and sends it to sms-api | n/a | `src/pages/inbox/send-fax-modal/index.tsx:292` |
| portal, open a fax | `<a href={storedMediaUrl \|\| mediaUrl \|\| ...}>` (`fax-content.tsx:81,463`); resend reuses `storedMediaUrl` (`lib/fax-thread.ts:317`) | n/a | |
| portal, recordings | list playback uses the **authenticated** `/api/media/<company>/video_recording/<name>` (`recordings-view.tsx:170`, `recording-listing-table.tsx:164`); the detail page plays `fileUrl` from video-api (`recording-details.tsx:197`) | n/a | |

Not callers: the dialplan, esl-manager, recording-control, the livekit agents,
chat-agent, captain, notification-api, campaign-api and tenant-api. default-api
builds no direct link itself.

**Traffic, 02 to 16 Oct 2026 (nginx, all 15 log files), `/api/media/direct/` excluding upload.**
Counts only, no names:

| type | client | count |
|---|---|---|
| fax | Mozilla (portal "open PDF") | 3×200 |
| fax | hackney (Telnyx's HTTP client: the carrier fetch) | 1×200 |
| fax | curl (security probes) | 6×404, 4×400 |
| video_recording | Mozilla | 1×200 |
| video_recording | curl | 1×200, 2×404 |

video-api's HEAD size probes go straight to `127.0.0.1:3000` and never pass
through nginx.

**A bug found on the way (not fixed here: portal, frontend).** video-api's
`MAIN_API_URL` is `http://127.0.0.1:3000`. So the `fileUrl` it returns to the
browser points at the viewer's own machine, and the recording-details player
(`recording-details.tsx:197`) cannot load it. The list page avoids this by
building its own authenticated URL. Signing does not change this. The fix is
either a public base URL for the links video-api hands out, or the detail page
using the authenticated route like the list does.

---

## 3. Design, Part 1

### 3.1 The token

```
exp = unix seconds when the link stops working
sig = hex( HMAC-SHA256( MEDIA_LINK_SECRET,
          "mcm-media-link/v1\n" + lower(uuid) + "\n" + type + "\n" + file_name + "\n" + exp ) )

GET /api/media/direct/<uuid>/<type>/<file_name>?exp=<exp>&sig=<sig>
```

- **Per object.** The signature binds the company, the type and the exact file
  name. A link cannot be turned to another company, another type or another file.
- **Short-lived.** The verifier refuses an `exp` in the past. It also refuses an
  `exp` further ahead than the type allows plus 5 minutes of clock skew, so
  nobody can mint a long-lived link even with the right format. The limits are
  **fax 24 h** and **video_recording 2 h**.
  - Fax: Telnyx fetches `media_url` while it processes the send. Its docs say
    it does not retry an errored outbound fax by itself, and the one Telnyx
    fetch in the logs came straight after the send. In practice the fetch takes
    minutes. Telnyx publishes no fetch window, so 24 h is the ceiling. That also
    covers a person who keeps the inbox open all day: list answers are re-signed
    every time they are read.
  - Video: the viewer streams the file at once.
- **The decoded segments are signed**, which is what Express hands the route.
  The signer and the verifier agree however the URL is percent-encoded.
- **Constant-time compare.** `crypto.timingSafeEqual` on the 32-byte digests.
  The format is checked first: 64 lowercase hex characters, and an `exp` of
  9 to 12 digits. A repeated parameter (`exp=..&exp=..`) is refused.
- **Rotation.** `MEDIA_LINK_SECRET_PREVIOUS` is also accepted by the verifier.
  To rotate: move the current secret to `_PREVIOUS`, set a new one, restart,
  and drop `_PREVIOUS` after 24 h.
- **The secret.** `MEDIA_LINK_SECRET` is a new name, 64 hex characters, generated
  by `--apply` and written to the `.env` of the three services that need it
  (default-api, sms-api, video-api). It is never printed. If the name already
  exists, the value is reused, but only if all three files agree. If they
  differ, apply refuses.
- **Environment names (names only; values are never printed or committed):**

  | name | where | value | set by |
  |---|---|---|---|
  | `MEDIA_LINK_SECRET` | default-api, sms-api, video-api `.env` | 64 hex, the same in all three | `--apply` (generated, or reused if all three already agree) |
  | `MEDIA_LINK_SECRET_PREVIOUS` | the same three, optional | the old secret during a rotation | by hand, for 24 h at most |
  | `MEDIA_LINK_MODE` | default-api `.env` | `log` (grace) or `enforce` | `--apply` writes `log`; `--enforce-links` / `--grace-links` switch it |
  | `GREET_PERMISSION_MODE` | default-api `.env` | `report`, or `enforce` (follow `PERMISSION_ENFORCE`) | `--apply` writes `report`; `--enforce-perms` / `--report-perms` switch it; `--apply --perm-enforce` leaves it unset |
  | `PRIVATE_CALL_SECRET` | existing, unchanged | | used by the ai-bot-login gate |

  After `--apply`, the three files holding `MEDIA_LINK_SECRET` are **root:root 0600**.
  Today they are uid 1001, group ghrunner, mode 0600. The services run as root
  under root's pm2, so they still read them. `--restore` puts the original owner
  and mode back (tested in the sandbox). tenant-api's `.env` is not touched.
- **One helper, copied.** `media-signed-links/lib/mediaLinkToken.js` is installed
  byte-identical as default-api `dist/helpers/mediaLinkToken.js`, sms-api
  `dist/src/mediaLinkToken.js` and video-api `dist/src/mediaLinkToken.js`. The
  check proves the three copies match. There is no new runtime link between
  services: they share a secret, not a call.

### 3.2 Where links are signed

- **sms-api, carrier hand-off.** `sendFax` passes the document URL through
  `signDirectUrl(url, { ttlSeconds: 86400 })`. An old `exp`/`sig` on a resent
  link is replaced by a fresh pair.
- **sms-api, every answer.** `FaxController.run` passes each result through
  `signFaxLinksDeep`. That re-signs our own `/api/media/direct/<company>/fax/...`
  links in `mediaUrl`, `storedMediaUrl`, `originalMediaUrl` and `previewUrl`,
  wherever they sit (rows, one row, a webhook result). It leaves the carrier's
  links (another host) alone and returns a copy. The **database keeps the
  unsigned canonical URL**. Nothing is migrated, and a stored link can never
  outlive a day.
- **video-api.** Both builders wrap the template in
  `signDirectUrl(..., { ttlSeconds: 7200 })`. The HEAD size probe uses the
  signed link.
- **With no secret configured** the signer returns the link unchanged and logs
  one warning. That keeps a send from breaking during the grace release. The
  enforce gate (below) checks for this first.

### 3.3 Where links are verified: default-api `directTypeGuard`

This runs before the existing public-type branch, only for `fax` and
`video_recording`:

```
internal bearer = PRIVATE_CALL_SECRET?      -> through (unchanged internal use)
exp or sig present?
    valid                                   -> through
    malformed / expired / too long / wrong  -> 403  (every mode; logged [MEDIA_LINK_REFUSED] type, reason)
    no secret on this server                -> 503
neither present (unsigned)
    MEDIA_LINK_MODE=enforce                 -> 401 "This link needs a signature"
    MEDIA_LINK_MODE=log (grace, default)    -> through + one line [MEDIA_LINK_UNSIGNED] type, client family, nginx|direct
```

The log lines carry no object name, company or IP. Other types on this route
are unchanged: they still need the internal secret. HEAD is covered, because
Express's GET route answers HEAD. nginx's interim guard matches only the path
part (`[^?]*`), so the query string passes through it.

### 3.4 Logs: a signature is never written down

Every place that can write one of these links was checked. A link's `sig` is
masked in each of them. `exp` is left readable on purpose: it is not a secret,
and it is what tells someone reading the log why a link was refused.

| log | before this kit | change |
|---|---|---|
| nginx `/var/log/nginx/access.log` (the 695api block uses nginx's `combined` format) | the whole request line, query string included, so the carrier's and the browser's `?exp=&sig=` | `/etc/nginx/conf.d/695-media-link-log.conf` defines `log_format mcm_masked`. It is `combined` exactly, with `sig=<64 hex>` masked in the request line and the referer (plain and `%3F`/`%26sig%3D`). One `access_log /var/log/nginx/access.log mcm_masked;` line goes in the 695api block, so it is the same file with the same layout; the log replay scripts still parse it. The other server blocks are unchanged. |
| default-api `logs/requests-<date>.log` (`middlewares/Logger.js` → `helpers/requestLogRedaction.redactLogText`) | the existing `MCM_LOG_REDACTION_V1` rules already masked `?sig=`/`&sig=` and the direct-link file name. Gaps: the HTML-escaped `&amp;sig=` and the JSON-escaped `\u0026sig=` forms | one more RULES entry, anchored on the existing "a signed address" rule: `sig` in its escaped and encoded forms |
| sms-api `logs/requests-<date>.log` (its own bundled `requestLogRedaction`, `MCM_FAX_LOG_V1`) | the same rules and the same gaps. Its answers carry the re-signed fax links | the same extra rule, in the bundle module |
| video-api `logs/requests-<date>.log` (`middleware/Logger.ts`) | **no redaction at all**: it wrote request and answer bodies raw, including the recording links, and the files are mode 0644 | every line goes through `mediaLinkToken.redactLinks` before it is appended |
| pm2 logs | this kit's own lines (`[MEDIA_LINK_UNSIGNED]`, `[MEDIA_LINK_REFUSED]`) carry no URL. No other code logs these URLs | none needed |

The regex is one file, `lib/sig_rule_regex.txt`. The check proves the helper
and both `requestLogRedaction` rules carry exactly that pattern. The tests use
each service's **real** logger and read the written file back
(`test/log-redaction-test.cjs`, `test/nginx-log-test.sh`); see §7.

### 3.5 Migration: the grace choice

Two options were asked for:

1. **Accept unsigned fax only for objects created before the cut-over.**
2. **Log-only mode for one release.** Unsigned links are served and each use is
   recorded. Then switch to enforce.

**Recommended and built: option 2.** Option 1 needs an object's creation time.
The names carry none (`inbound-<faxId>.pdf` and the uploader's uuid name), so
every unsigned request would cost a storage metadata lookup or a database query
on a public, unauthenticated route. That is load and a new oracle ("does this
name exist, and how old is it?") on exactly the route we are closing. It would
also not cover video. Option 2 costs nothing per request and is honest about
what it is. It also measures the real unsigned traffic before anything is
refused. The links that need grace are few and short-lived anyway:

- a fax already handed to Telnyx before the cut-over, which is fetched within minutes;
- a portal tab opened before sms-api was restarted, which is fixed by a reload.

Stored links never need grace, because they are re-signed on every read.

A **present but invalid** signature is refused in every mode. Grace covers only
a link that carries no signature at all.

`--enforce-links` prints the `[MEDIA_LINK_UNSIGNED]` counts by type and client first,
then flips `MEDIA_LINK_MODE=enforce`, restarts default-api and probes. If the
probe fails, it puts the mode back. `--grace-links` goes back to log mode.

---

## 4. Design, Part 2

### 4.1 D and E: permission keys

The keys are the ones the live trees and the portal already use:

| route | key | why this key |
|---|---|---|
| `POST /api/tenant/ivr/upsert` | `phone_system_action.action.edit` with `body.uuid`, else `.add` | the shape every live tree carries (24/24, `c12Permissions.js`), the one the enforced company-settings, site-policy, template and audit routes use, and the one the portal's roles screens call "Change menus, queues and groups" |
| `POST /api/call-queue/save` | the same, chosen by `body.uuid` | `access.QUEUE.action.*` (the commented-out block) resolves in 0/24 trees |
| `POST /api/tenant/greeting/create` | `settings.action.greeting.add` | the Media Files screen already shows Add / Edit / Delete by exactly these keys (`greetings-content/index.tsx:66,317,327,419`), and the 181 build carried them in report mode (`server-enforcement-truth.ts`) |
| `POST /api/tenant/greeting/upload-v2` (TTS) | `settings.action.greeting.add` | it creates audio |
| `POST /api/tenant/greeting/voice-upload-base64` | `settings.action.greeting.add` | |
| `POST /api/tenant/greeting/update` | `settings.action.greeting.edit` | |
| `DELETE /api/tenant/greeting/delete` | `settings.action.greeting.delete` | the uploader/admin rule still applies after it |
| `greeting/list`, `greeting/voice-list` | unchanged | every greeting picker reads the library, so a read guard would empty pickers |

These go through the existing `RequirePermission`. ADMIN passes everything, a
guest or aiBot token is refused 401 (no company), and the mode follows
`PERMISSION_ENFORCE=enforce` **only once switched on**: `--apply` writes
`GREET_PERMISSION_MODE=report`, which runs these new guards in report mode
("would have refused" logged, request let through). Every other guard is
unaffected.

campaign-api `queue/upsert` is not patched. campaign-api (port 3008) is behind
ufw's default DROP and has no nginx route, so its only caller is default-api,
which now guards it.

**The default release runs these guards report-only.** Nothing is refused. Each
would-be refusal writes `permissionGuard: report mode, would have refused`
with the role and the key. `--enforce-perms` prints those counts (role and key
only) before switching on. `--apply --perm-enforce` enforces at once, but it is
an explicit flag and not the default.

**Who loses access (once enforced).** Any non-ADMIN role whose tree has the key
false or missing. The live role trees could not be read in this round: a
read-only query was refused by this session's guard on production reads. So the
kit ships `--roles`, a read-only report the owner can run. It prints, per
system role (and per "custom on <role>"), how many trees hold each new key as
true, false or missing. It prints no company, person or custom role name. It
was tested against a scratch MySQL. What changes on screen:

- **IVR menus** (`/admin-settings/phone/ivr`) and **call queues**
  (`/admin-settings/phone-systems/call-queue`): the screens are still shown,
  because they are gated on `phone_system_action.action.view`. **Save is
  refused** for a role without `phone_system_action.action.add/.edit`. Expected
  to lose it, per the portal's own role defaults (`lib/role-permission-defaults.ts`,
  "phone_config" for configurers only): Supervisor, Agent, User. Admins and
  department or location admins whose trees carry the key keep it.
- **Media Files** (`/admin-settings/phone/media`): already hides Add / Edit /
  Delete by the same keys, so nothing changes on screen.
- **Greeting pickers that offer "add a new one" without checking the key**
  (`components/custom/greeting-select.tsx`). This one matters: they are used in
  **My Account › Greetings (personal voicemail greeting,
  `pages/settings/greetings/personal-greetings.tsx`)**, the IVR, queue and
  department editors, number forwarding and campaign greetings. A role without
  `settings.action.greeting.add` can still open the add drawer, but its save is
  now refused 403. If the seeded AGENT/USER trees lack the key, people lose the
  ability to record their own voicemail greeting. Run `--roles` first. If AGENT
  or USER show `greet.add` false or missing, stay report-only (the
  default) or tick the key on those roles before `--enforce-perms`. The portal's picker
  should also hide "add" by the same key (a frontend change, not in this kit).
- **The `--roles` check, for the owner.** The paste-ready text is
  `server/services-104/media-signed-links/ROLES-CHECK.txt`. In short:
  - Run as root on the 695 server: `bash server/services-104/apply-media-signed-links.sh --roles`
    (from a worktree of this branch). It is read-only: three SELECTs at nice 19,
    no restart, no names.
  - One line per role and tree source (`role_features` per plan, `roles` for
    the built-in role, `custom_roles` as "custom on <role>"). One `tN/fN/mN`
    entry per key: rows with the tick on, off, or missing. Missing counts as off.
  - **How to decide:**
    - f or m on `greet.add` (`settings.action.greeting.add`): people in that
      role will get an error saving a greeting once enforced, their **own
      voicemail greeting** included. Example: Agent showing false means agents
      cannot save a personal voicemail greeting. Tick "Add greetings" for the
      role, or stay report-only.
    - f or m on `phone.add` / `phone.edit`: Save on IVR menus and call queues
      is refused. That is intended for Supervisor and Agent. Tick the key first
      for any role that should keep it.
  - **Expected from the portal's role defaults:** the greeting keys are on for
    every role ("recording a greeting is part of the job"). The phone-system
    write keys are on for ADMIN, MANAGER and SUB-ADMIN, and off for SUPERVISOR
    and AGENT. The real rows can differ, which is why the check exists.
- The portal reads the role tree in the order custom role, then
  `role_data.permission`, then `user.permission`. The server's order is custom
  role, then `role_features` for the company's plan, then `roles.permission`,
  then `user.permission`, then the default plan. If a company's
  `role_features` row differs from the predefined `roles` row, the button and
  the server can disagree. `--roles` shows both sources.

### 4.2 F: quota and the false 200

- `voice-upload-base64` now calls `mcmSecurityRound.storageGate` after media-api
  returns the upload URL and **before** the PUT. It is the same rule as
  `MediaController`: `plans.free_storage + companies.extra_storage_space`
  against `get_bucket_size.total_size_gb`, with `profile` exempt and a missing
  figure counted as 0. Over the quota it answers 422 "Storage limit exceeded"
  (the same message and details shape), nothing is uploaded and nothing is
  recorded.
- tenant-api `IvrFilesController.createGreeting`: a `null` result answers
  **422** "The greeting could not be saved. Nothing was added; please try
  again." It is a 4xx on purpose, so default-api's tenant circuit breaker does
  not count it as an outage. default-api passes the status on (`TenantApiError.statusCode`).

### 4.3 G: ai-bot-login

**Callers.** The only code anywhere on this host that calls `ai-bot-login` is
chat-agent (`/opt/mcm-livekit/services/chat-agent/server.mjs:353,1709-1722`).
It sends `{ company_uuid, token: <PRIVATE_CALL_SECRET>, sessionId }`, but its
`MCM_API_BASE_URL` is `https://api2.mycountrymobile.com`, **Unified's API, not
695's**. livekit-agent-695 and captain-api-695 have no reference to it. Calls
to 695's own route: **0** in 14 days of nginx logs (02 to 16 Oct) and **0** in
default-api's request logs.

**Fix.** `mcmSecurityRound.aiBotGate`: the body `token` (what chat-agent
already sends) or an `Authorization: Bearer` must equal `PRIVATE_CALL_SECRET`.
The compare is constant time, over sha256 of both values, so the length is not
leaked. The TCP peer must be loopback (`127.0.0.1`, `::1` or
`::ffff:127.0.0.1`), and the request must carry no `X-Forwarded-For` or
`X-Real-IP`. nginx always adds those on 695api, and its own peer is loopback,
so this is what tells a local call from an internet call. Otherwise the answer
is 403 "Not allowed." Nothing calls the route today, so this breaks nothing. If
chat-agent is ever pointed at 695, it must use `http://127.0.0.1:3000`, not the
public host.

Not disabled outright: it keeps the one sound design (an internal service
minting a socket token) without a code change on the caller.

**Two related findings (reported, not changed).**

1. 695's chat-agent calling Unified's API breaks the app-separation rule
   (`docs/SHARED-CONFIG-REGISTER.md`).
2. `/opt/mcm-livekit/services/chat-agent/run.sh` holds a `PRIVATE_CALL_SECRET`
   inline, and the file is world-readable (0755). It is not 695's
   default-api value, which was compared by equality only and never printed.
   The secret should move to the 0600 secrets file and the file mode should be
   tightened.

---

## 5. Logic flow

```
carrier / browser / video-api HEAD
  GET /api/media/direct/<uuid>/<type>/<file>?exp=&sig=
   │
   ├─ nginx 695api: path guard (MCM_MEDIA_PATH_FIX_V1, path part only) ─ 400 on traversal
   │
   └─ default-api mediaRoute directTypeGuard
        ├─ type ∉ {fax, video_recording} → internal bearer or 401        (unchanged)
        ├─ MCM_MEDIA_SIGNED_LINKS_V1 directGate
        │     ├─ bearer = PRIVATE_CALL_SECRET → pass
        │     ├─ exp/sig present → verify (format, expiry, max life, HMAC, constant time)
        │     │        ok → pass ; bad → 403 ; no secret → 503
        │     └─ absent → enforce: 401 │ log: pass + [MEDIA_LINK_UNSIGNED]
        ├─ path-fix name check (MCM_MEDIA_PATH_FIX_V1) → 400 if not a plain name
        └─ getDirectMediaFile → media-api → bytes

sms-api
  sendFax:   portal URL → signDirectUrl(24 h) → Telnyx media_url
  run():     every fax answer → signFaxLinksDeep (our links, fresh 24 h; carrier links untouched)
  DB:        unsigned canonical URL (unchanged)
video-api
  list/detail: MAIN_API_URL/.../video_recording/<name> → signDirectUrl(2 h) → HEAD + answer

Part 2 (default-api)
  ivr/upsert, call-queue/save      Auth → RequirePermission(phone_system_action.action.add|edit)
  greeting create/upload-v2/base64 Auth → RequirePermission(settings.action.greeting.add)
  greeting update / delete         Auth → RequirePermission(settings.action.greeting.edit / .delete)
  voice-upload-base64              … upload URL → storageGate (quota) → PUT → tenant-api create
  tenant-api createGreeting        insert null → 422 (no false 200)
  ai-bot-login                     RateLimit → validator → aiBotGate (secret, loopback, no XFF) → mint
```

---

## 6. The kit

```
server/services-104/apply-media-signed-links.sh
server/services-104/media-signed-links/
  lib/mediaLinkToken.js            signer/verifier, the one file copied into 3 services
  lib/sig_rule_regex.txt           the one log-masking pattern (helper + both requestLogRedaction rules)
  lib/wpmod.py                     edit one module of a webpack eval bundle, byte-exact re-encode
  default-api/mcmSecurityRound.js  directGate, greetPermOpts, phoneSystemKey, storageGate, aiBotGate
  default-api/patch_default_api.py mediaRoute, tenantRoute, callQueueRoute, TenantController, AuthController,
                                   requestLogRedaction
  tenant-api/patch_tenant_api.py   IvrFilesController
  sms-api/patch_sms_api.py         bundle: FaxRepository, FaxController, requestLogRedaction
  video-api/patch_video_api.py     bundle: MeetingRepository (2 links), Logger
  nginx/695-media-link-log.conf    conf.d: log_format mcm_masked + the two masking maps
  nginx/patch_nginx_log.py         one access_log line in the 695api block
  tools/role_impact.py             --roles, read-only
  ROLES-CHECK.txt                  the --roles guide for the owner, paste-ready
  test/                            token-unit, security-unit, default-api-test, tenant-api-test,
                                   sms-api-test, video-api-test, log-redaction-test, nginx-log-test,
                                   wp-harness, restore-sim (files + health gate)
```

- **Anchors** are exact strings from the live dist of 16 Oct 2026. Each must
  occur exactly once, or nothing is written. Each patcher refuses a second run.
  The default-api anchors do not overlap MCM_MEDIA_PATH_FIX_V1's, so the two
  kits apply in either order and give a **byte-identical** dist either way
  (tested). The bundles are edited one module at a time: the module's JSON
  string is decoded, patched and re-encoded, and the re-encode is checked to be
  byte-exact before anything is touched.
- **Marker** `MCM_MEDIA_SIGNED_LINKS_V1`. **Backups** `*.bak-medialinks-<STAMP>`.
  New files get an `*.added-medialinks-<STAMP>` sentinel so a restore removes them.
- **Modes**
  - `--check` (default): copies only. It patches copies of the four live dists,
    runs `node --check`, the patcher second-run refusal, the identical-helper
    check, the other kits' markers check, and the unit tests. The route tests
    run in a throwaway container (`--network none`, read-only mounts). Then the
    negative controls, both orders with the path fix, the backup/restore
    simulation, and the env plan (names only).
  - `--apply` (the default release; `--perm-enforce` is the only other choice):
    1. Refuses unless all four services are steadily online, live `nginx -t`
       passes, and the check passes.
    2. Records the before-probes, one per service.
    3. Step 0: nginx. Adds the log-format snippet and the one `access_log`
       line, runs `nginx -t`, reloads, then sends a probe with a random
       (not real) `sig` and checks its access-log line shows `sig=*****` and
       not the value.
    4. Step 1: the secret into the three `.env` files, plus
       `MEDIA_LINK_MODE=log` and `GREET_PERMISSION_MODE=report`. The three
       files are left root:root 0600.
    5. Steps 2 to 5 restart **tenant-api, then default-api, then sms-api, then
       video-api**, one at a time, in one window. Before each restart, 30 s of
       that service's pm2 error log are taken as a baseline. After it, the
       **health gate** must pass before the next service is touched:
       - pm2 shows it online (within 40 s);
       - its own probe answers exactly as before (within 40 s): default-api
         `POST /api/user/list` gives 401, and the others a made-up path on
         their port;
       - for `STABLE_WAIT=30` s it stays online with no pm2 restart (checked
         every 5 s);
       - its error log since the restart has no line naming this kit's files
         and no more crash-type lines (`TypeError`, `ReferenceError`,
         `Cannot find module`, `is not a function`, unhandled rejections)
         than the baseline.
       The gate logic is tested with stand-ins in `restore-sim.sh`. The whole
       window is about 5 minutes.
    6. After default-api's gate, the self-probes run, with made-up names:
       - an unsigned fax link gives the same status as before;
       - a link signed with the installed helper and the env secret gives the
         same status as before (directly and through nginx);
       - a tampered signature gives 403, and so does an expired one;
       - ai-bot-login with a wrong token gives 403;
       - ivr/upsert without a session gives 401.
       - the probe's own signature is in neither default-api's request log nor
         nginx's access log.
    7. After the sms-api and video-api gates: a link signed with each
       service's installed helper and that service's env secret is accepted by
       default-api.
    7. Any failure restores every file and env from the stamp and restarts what
       was restarted.
  - `--enforce-links` / `--grace-links` (`--enforce` / `--grace` still work):
    flip `MEDIA_LINK_MODE`. Before enforcing, they print the unsigned-use
    counts. Then the default-api health gate runs, then probes, with
    auto-revert.
  - `--enforce-perms` / `--report-perms`: flip `GREET_PERMISSION_MODE`. Before
    enforcing, they print the would-have-refused counts by role and key. Then
    the same gate, with auto-revert.
  - `--roles`: the read-only role report (§4.1).
  - `--restore <STAMP>`: puts back every file, `.env` (with its owner and
    mode) and the nginx config, removes the added helpers and snippet, runs
    `nginx -t` and reloads, then restarts the touched services in the apply
    order and checks health.
- **Restarts.** `pm2 restart` of tenant-api, default-api, sms-api and video-api
  only, each once and gated as above, plus one `systemctl reload nginx`, which
  is graceful. Sessions live in the database, so nobody is signed out.

## 7. Tests (all on copies)

| test | what it proves | result |
|---|---|---|
| token-unit | sign/verify; expired, tampered sig, tampered exp, wrong company/type/file, other secret refused; rotation; malformed, repeated or uppercase forms refused; max life per type; signer caps; foreign links untouched; deep re-sign keeps Dates and does not mutate | 35/35 |
| security-unit | ai-bot gate (loopback v4/v6, public peer, X-Real-IP, wrong or prefix token, no secret); key choice; report opts; quota at, over and under, profile exempt, missing company/plan | 20/20 |
| default-api-test, log / enforce / perm-report | the REAL routers, controllers and PermissionGuard, in a container with no network. Valid fax and video served (GET and HEAD). Unsigned: served and logged (log) or 401 (enforce). Expired, tampered, wrong-company, wrong-type, wrong-file, sig-only, repeated, stretched: 403 and media-api never reached. Bearer still works; recording type still needs the secret. D/E: AGENT refused, MANAGER through, list still open, guest 401. F: over quota gives 422 with no PUT and no record; under quota gives 200. G: wrong token 403, forwarded 403, loopback with secret 200 | 41/41 in each mode |
| negative control, unpatched default-api | the same assertions fail on today's dist | 24 security assertions fail, as expected |
| tenant-api-test | a null insert gives 422 (unpatched: 200) | 3/3; negative control fails 1 |
| sms-api-test | the REAL bundle modules. The carrier URL is signed, verifies, lives 24 h and refuses tampering; a resend is re-signed; list and webhook answers are signed, carrier links untouched, the stored row unchanged | 9/9; negative control fails 7 |
| video-api-test | the REAL bundle module. Detail and admin-list links are signed, video type, 2 h; the HEAD uses the signed link | 6/6; negative control fails 3 |
| with MCM_MEDIA_PATH_FIX_V1 | both orders byte-identical; this kit 41/41, path-fix route test 16/16 and guard unit 58/58 on the combined dist | ok |
| restore-sim, files | the script's own nginx, env, backup, patch and restore functions on a sandbox (env files start as 1001:1001 0640). After apply: the secret is identical in 3 files, each root:root 0600, tenant-api untouched, `MEDIA_LINK_MODE=log` and `GREET_PERMISSION_MODE=report` set; a second run reuses the secret. After restoring two stamps: dists, env and nginx byte-identical to pristine, and the original owner and mode are back | ok |
| role_impact | against a scratch MySQL 8.0 with fake rows (removed after) | ok, prints no custom names |
| log-redaction-test (default-api, sms-api, video-api) | the service's REAL request logger (from the dist copy) in a container with a tmpfs log dir. A signed link goes in the query string, and five forms of it (plain, `&amp;`, `\u0026`, `%26`/`%3F`, sig-first) go in the answer. The written file is read back: 0 signatures, `sig=*****` present, `exp` readable | 4/4 each; negative controls: unpatched default-api and sms-api show 3 signatures (the escaped forms), video-api 8 (all) |
| nginx-log-test | `nginx -t` on a full copy of `/etc/nginx` with the change; second run refused. Then nginx:1.24.0 (the live version) with no network, serving the patched copy of 695-api.conf: 4 requests (signed query, sig-first, encoded, plain) with a signed Referer. 0 signatures logged, `exp` kept, layout still `combined` | ok; negative control: unpatched, 4 of 4 lines carry the signature |
| restore-sim, health gate | with stand-ins for pm2 and the probe: a steady service passes; one that restarts mid-watch, goes down, gains a TypeError, or logs a line naming this kit's files fails; noise equal to the baseline passes | 7/7 |

## 8. H: upload content, size and duration (proposal only, not built)

Today the browser PUTs the audio straight to Wasabi with a presigned URL, so
neither Express nor nginx sees the bytes. media-api picks the MIME type from
the file extension, and the size and duration are numbers the client sends
(gap G6).

Proposal:

1. **Upload then confirm.** Keep the presigned PUT, but make it a
   **presigned POST policy** with `content-length-range` (for example 1 KB to
   10 MB for greetings and prompts, 25 MB for fax) and a fixed `Content-Type`.
   S3/Wasabi itself refuses an oversize body. Write to a `pending/<company>/<uuid>`
   key.
2. `POST /api/tenant/greeting/create` becomes **confirm**. media-api fetches the
   pending object (a range of at most 10 MB) and:
   - sniffs the magic bytes (ID3 or `FFFB` for mp3, `RIFF....WAVE`, `OggS`,
     `ftyp` for m4a), and refuses anything else;
   - measures the duration server-side (`ffprobe` from the static-ffmpeg build
     already on the host as a Docker image, or a pure-JS parser for mp3 and
     wav), and caps it at 10 min for a greeting or prompt;
   - optionally converts to the 8 kHz mono WAV/mp3 FreeSWITCH plays (this fixes
     the "ogg/m4a accepted but silent" half of G6);
   - copies the object to `<company>/greeting/<uuid>.<ext>` and deletes the
     pending one, then records the **measured** size and duration.
   A pending object older than 1 h is deleted by a lifecycle rule.
3. **Virus scan.** Low value for audio that is only ever played by FreeSWITCH.
   If wanted, clamd on the confirm step for PDFs (fax), which the carrier and
   people open.
4. `voice-upload-base64` and `upload-v2` (TTS) already hold the bytes in
   default-api, so the same sniff and measure run there before the PUT. The 5 MB
   JSON body cap stays.
5. Portal: show the server's measured duration and size, and the 10 MB / 10 min
   limit before upload.

Cost: one media-api endpoint, a bucket lifecycle rule and a confirm step in
three portal flows. It is a behaviour change (the confirm step), so it needs
the owner's yes.

## 9. Risks

- **Logs written before this kit** keep whatever they hold. The links in them
  today are unsigned (only the guessable name), and default-api's and sms-api's
  logs already mask the name. video-api's old request logs (0644) hold raw
  recording links; `install-log-rotation.sh --scrub-old` handles
  default-api-style logs, and video-api's are not covered by it.
- **Ownership of the three `.env` files changes** from 1001:ghrunner to
  root:root (both 0600). If a future backend deploy rewrites those files as uid
  1001 rather than as root, it will be refused. No such deploy writes them
  today (`scripts/deploy-release.sh` reads only the portal's `.env`).
- **A dist rebuild drops the patch.** `install-sms-api-fax.sh` rebuilds sms-api
  from `server/services-104/sms-api-fax/src`. The source needs the same three
  changes (`FaxRepository.ts:216`, `FaxController.ts:37`, the extra rule in
  `helpers/requestLogRedaction.ts`) plus the helper. video-api also needs its
  `middleware/Logger.ts` change.
  video-api source: `MeetingRepository.ts:1553,1694`. The kit's `--check`
  refuses if an anchor moved, so a rebuild cannot be patched blindly.
- **The D/E guards can refuse people who save today.** See §4.1, and run
  `--roles` first. The greeting picker in My Account is the sharp edge.
- **Grace leaves unsigned links working for one release.** That is the point of
  it. Run `--enforce-links` after the unsigned counts settle (expected: only portal
  tabs from before the restart, then zero).
- **A Telnyx fetch later than 24 h** would fail. None was seen. The carrier fetches
  at send time.
- **Partly installed if a step fails after a restart.** Auto-restore puts back
  every file and env and restarts what was restarted. It was tested in the sandbox,
  not live.
- **The secret is shared by three services.** If it leaks, any fax or recording
  link can be forged until rotation (§3.1). It lives only in the three 0600
  `.env` files.

## 10. For Unified / Acepeak

- If your default-api has the same public `direct` route, you have the same
  guessable-name exposure. The helper is a drop-in CommonJS file with no
  dependencies. The verifier is one call in `directTypeGuard`.
- Use **your own** `MEDIA_LINK_SECRET`. Never share 695's (app-separation rule).
- Your `ai-bot-login` is the one 695's chat-agent calls today
  (`api2.mycountrymobile.com`). Check that yours checks the `token` field. On
  695's build nothing checked it.
- If you use `access.QUEUE.action.*` keys, check that they resolve in your trees.
  On 695 they resolve nowhere.
