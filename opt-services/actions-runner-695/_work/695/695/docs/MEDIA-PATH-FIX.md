# Media path traversal fix (MCM_MEDIA_PATH_FIX_V1)

For the Unified and Acepeak review. 695 server: 45.58.113.194. Written 16 Oct 2026.

This documents the fix shipped as `server/services-104/apply-media-path-fix.sh`
and `server/services-104/media-path-fix/`. The same classes of bug exist in any
app that copied 695's `default-api` media routes, so the root cause and the
design are given in full.

---

## 1. Root cause

`default-api` is the only internet-facing service; `media-api` (port 3005) only
answers loopback peers. For a media GET, `default-api` forwards the request to
`media-api` as an **HTTP URL path**:

```
services/MediaApiService.js: url = `http://localhost:${MEDIA_PORT}/api/v1/${endpoint}`
```

and `endpoint` was built by string interpolation from the Express route params:

```
getMediaFile:        callMediaApi(`${uuid}/${type}/${file_name}`, "GET")
getDirectMediaFile:  callMediaApi(`direct/${uuid}/${type}/${file_name}`, "GET")
getDefaultMediaFile: callMediaApi(`default/${type}/${file_name}`, "GET")
```

The three routes take `:uuid/:type/:file_name` path params. A client sends the
separators percent-encoded (`%2F`, `%2e`, `%5c`); **nginx passes `%2F`/`%2e`
through unchanged** (its `proxy_pass` has no URI part), and **Express decodes
them inside a `:param`**, so `file_name` becomes a value like
`../../<otherTenant>/recording/x.wav`. When that value is interpolated into the
URL path above, **axios / the WHATWG URL parser normalise the `../` segments
before the request leaves the process**, so the key `media-api` resolves to lands
in a different tenant's prefix. S3/Wasabi keys are flat, the bucket (`mcm-live`)
is shared and possibly shared with Unified, so the result is cross-tenant (and
possibly cross-app) object disclosure. There is no server-filesystem traversal —
every route ends at an S3 presigned URL.

Three reachability levels made it exploitable:

- **A, critical, no login.** `/api/media/direct/:uuid/:type/:file_name` is public
  for `type` in `{fax, video_recording}` (so a fax carrier / meeting viewer with
  no account can fetch those). The guard keyed only on the `type` segment, so
  `direct/<any>/fax/..%2F..%2F<tenant>%2Frecording%2Fx.wav` read any recording
  with no token at all.
- **B, critical.** `/api/media/default/:type/:file_name` had **no company check**
  and no type/name validation, and was reachable by weak `guest`/`aiBot` tokens
  (`AuthMiddleware` short-circuits the device/session check for those).
- **C, critical.** `/api/media/:uuid/:type/:file_name` checked
  `req.auth.company_uuid === :uuid` — the **segment only** — which traversal in
  `file_name` defeats, because the segment still reads as the caller's own
  company while the resolved key points elsewhere.

Upload and delete were **not** cross-tenant: there the name travels in a JSON body
and is concatenated into the opaque S3 Key (no HTTP-path normalisation), and
upload forces the company to the session's. They are hardened anyway, for depth.

---

## 2. Design

### 2.1 One validator — `helpers/mediaPathGuard.js`

`validateMedia({ kind, uuid, type, file_name, companyUuid })`, used by every
media read, the upload-url handler and the delete handler. `kind` is
`read | direct | default | upload | delete`.

- **type** must be on an explicit allow-list:
  - read/direct: the set `media-api` itself accepts (`profile`, `company_logo`,
    `logo`, `recording`, `greeting`, `voicemail`, `prompt`, `chat`, `contact`,
    `slider_image`, `video_recording`, `mms`, `ai`, `fax`, `resource`) — `logo`
    is the portal's read alias of `company_logo`;
  - upload/delete: that set plus the switch-only capture types
    (`sms_media`, `support`, `porting_doc`, `call_screenshot_log`);
  - **default: `recording` only** — the only `default/` prefix the product uses.
- **file_name**
  - read/direct/default (an existing, product-generated object name): strict
    `^[A-Za-z0-9][A-Za-z0-9._-]{0,200}$` — no `/`, `\`, `..`, `%`, control char,
    no leading dot.
  - upload/delete (a name a person may type, e.g. `My Greeting (final).mp3`, and
    which `media-api` usually replaces with a uuid): the looser rule — reject any
    path separator, `%2e`/`%2f`/`%5c`/`%25`, `..`, backslash or control char, but
    allow spaces and parentheses so a legitimate upload is never refused.
  - In every case the **raw** value is also checked for `%2e`/`%2f`/`%5c`/`%25`/`..`,
    in case a later layer decodes it.
- **uuid** must be a UUID; on the **read** route it must equal the session
  company (403 otherwise). `direct` is a public no-session link, so it is not
  company-checked here (the router already limits it to the two public types);
  upload/delete keep their own ownership checks against the session company.
- The forwarded `media-api` path is then rebuilt **segment by segment with
  `encodeURIComponent`**, so even a validated name can only ever be one path
  segment and `../` can never appear in the forwarded URL.
- Returns `400` for invalid input, `403` for cross-company, never `500`. A
  genuine not-found still comes back from `media-api` as `404`.

### 2.2 Route changes — `controllers/Media/MediaController.js`, `routers/mediaRoute.js`

- `getMediaFile` / `getDirectMediaFile` / `getDefaultMediaFile`: validate, then
  call `media-api` with the rebuilt `__mg.path` instead of the interpolated
  template.
- **Public `direct` route (A): decision — kept public, with validation.** Who
  actually calls it with no session: only the fax carrier (sms-api builds
  `/api/media/direct/<company>/fax/<file>` and hands it to the carrier) and the
  meeting recording viewer (video-api builds
  `/api/media/direct/<company>/video_recording/<file>`). The dialplan does **not**
  use it. Both are genuine no-account fetches, so the route stays public for
  `fax`/`video_recording` only; `directTypeGuard` now also rejects any
  non-plain `file_name` (400) before the controller, and the controller
  validates again. We did **not** switch to a signed token in this round because
  that needs a matching change in sms-api and video-api (the URL is minted
  there) and a live change window; it is the recommended next step — the names
  are currently guessable (`inbound-<faxId>.pdf`, `<room>_<timestamp>.webm`), so
  a signed, expiring token per object would remove the remaining
  guess-the-name exposure. Until then, validation + the two-type limit + the
  nginx rule close the traversal, which was the critical hole.
- **Default route (B):** now requires a **real user session** (rejects
  `guest`/`aiBot` and a missing `auth.uuid` with 401), allows **`recording` only**
  and a strict name. The stock set is seeded per tenant under `default/recording/`.
- **Upload-url and delete (D, depth):** validated as above.

### 2.3 Interim nginx rule (live-safe, shipped first)

`/etc/nginx/snippets/695-media-path-guard.conf`, included from the 695api server
block only:

```
if ($request_uri ~* "^/+api/+media/[^?]*(%2e|%2f|%5c|%25|\.\.|\\\\)") { return 400; }
```

`$request_uri` is the raw target, so nginx's own decoding/merge cannot hide the
marker; the match is on the path part only (`[^?]*` stops at `?`), case-insensitive,
and tolerant of slash runs. A real media path never carries an encoded char, a
dot-dot or a backslash (names are uuids, timestamps, slugs with an extension), so
no legitimate request is affected. This went in first because it is a one-line,
reversible edit that blocks all three findings at the edge without touching the
app.

---

## 3. Logic flow

```
request /api/media/...
   │
   ├─ nginx 695api block
   │     └─ if $request_uri path has %2e|%2f|%5c|%25|..|\  → 400   (interim guard)
   │
   ├─ default-api router
   │     ├─ /default/:type/:file    AuthMiddleware                → getDefaultMediaFile
   │     ├─ /:uuid/:type/:file      AuthMiddleware (+recording perm)→ getMediaFile
   │     ├─ /direct/:uuid/:type/:f  directTypeGuard                → getDirectMediaFile
   │     │     └─ public only for fax|video_recording, and only if file_name is plain
   │     ├─ /upload/url             AuthMiddleware                 → getUploadSignedUrl
   │     └─ DELETE /delete          AuthMiddleware                 → deleteFile
   │
   └─ controller → validateMedia({kind,...})
         ├─ type ∉ allow-list(kind)              → 400
         ├─ file_name fails pattern / has .. %  → 400
         ├─ uuid not a UUID                      → 400
         ├─ read & uuid ≠ session company        → 403
         ├─ default & guest/aiBot                → 401
         └─ ok → path = enc(uuid)/enc(type)/enc(name)  (no "/" can survive)
                 → media-api → presigned S3 URL (302) or bytes (direct)
```

---

## 4. Tests (all on copies — see `media-path-fix/test/`)

- `replay_nginx_logs.py` — replays every `/api/media` request in 14 days of nginx
  logs against a Python port of the rule; asserts **0 legitimate (served, <400)
  requests would be blocked**.
- `nginx-copy-t.sh` — `nginx -t` on a full copy of `/etc/nginx` with the include
  added (or validates the live config as-is once it is installed).
- `nginx-container-test.sh` — throwaway `nginx:1.24.0`, copy config, stub
  upstreams, `--network none`: 18 traversal forms → 400, 12 legitimate shapes
  reach the upstream unchanged, other locations/server blocks untouched, plus a
  replay of all logged requests through real nginx (agrees with the Python port),
  and a negative control on the unpatched config.
- `guard-unit.cjs` — the validator across traversal names, the type allow-list,
  company scoping, and the looser upload/delete name rule.
- `app-stub-test.cjs` — mounts the **real patched** router + controller on a spare
  127.0.0.1 port with a **stub media-api that records the path it receives** and
  stubbed auth/permission/audit middleware (no DB/NATS/keys). Proves every
  traversal form on A/B/C is refused and never reaches the stub; legitimate
  requests reach the stub with a strict `<uuid>/<type>/<name>` path; guest/aiBot
  are refused on `default`. A **negative control** runs the same assertions
  against the unpatched copy and shows the traversal paths reaching the stub.

---

## 5. Apply / rollback

- Interim edge rule: `--apply --mode nginx-interim` (backup, include, `nginx -t`,
  reload, self-probe with made-up names, auto-restore on failure).
- App fix: `--apply --mode app` (backup, patch dist, `node --check`,
  `pm2 restart default-api`, self-probe, auto-restore on failure).
- `--restore <STAMP>` reverses whichever part that stamp installed.

Backups: `*.bak-mediafix-<STAMP>`. Sessions live in the DB, so the default-api
restart signs nobody out.

---

## 6. For Unified / Acepeak

- Check the three forwarding sites in your `default-api` (`getMediaFile`,
  `getDirectMediaFile`, `getDefaultMediaFile`) and whether your `media-api` is
  reached by an HTTP path. If so, you have findings A–C.
- Confirm whether your bucket is shared; if it is `mcm-live`, 695's A–C read your
  objects too until all apps are patched.
- The nginx rule is portable as-is (change the server-block host). The validator
  is a drop-in CommonJS module with no dependencies.
- Still open after this round (recommended next): a signed, short-lived,
  per-object token for the public `direct` fax/video links (needs sms-api and
  video-api to mint it); and the other greet-exposure findings D–H (missing
  permission checks on IVR/queue/greeting edits, the `voice-upload-base64` quota
  bypass, aiBot token minting, and upload content/size inspection), which are not
  part of this media-path kit.
