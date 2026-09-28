# Captain Channels in unified — what was done, and what is required to deploy

Branch `build/captain-channels-20260928`. **Not merged. Not deployed.**

## What this adds

The Channels section from `captain.mycountrymobile.com` — "All Inboxes" and the
"New Inbox" wizard for email, Facebook, Instagram, WhatsApp (Cloud / Infobip /
Twilio), Telegram, SMS, RCS and the website widget.

| Piece | Where |
|---|---|
| Wizard + list screens | `src/pages/channels/**` (26 files) |
| inbox-api client | `src/services/api/inbox-api.tsx`, `inbox-axios.tsx` |
| Channel type mapping, OAuth helpers | `src/lib/channels/**` |
| Admin Hub chrome | `src/pages/admin-settings/admin-hub-shell.tsx` |
| Routes | `src/router/index.tsx`, top-level `/channels` |
| Sidebar entry | `src/pages/admin-settings/sidebar/index.tsx` |
| `channelCreate` button style | `src/components/ui/button.tsx` |

`/channels` is deliberately **top-level**, not under `/admin-settings`:
Instagram's and the email providers' OAuth `redirect_uri` values are pinned to
`/channels/inboxes/new/...` in those external dashboards, so the URL cannot move
without updating them too.

## REQUIRED before this works — an env variable outside git

The screens talk to **inbox-api** (the Rails service), not to default-api.
They read `VITE_INBOX_API_BASE_URL`, which is a **build-time** variable. It is
baked into the bundle at build time, so setting it after a build does nothing.

Build env lives in `/etc/mycountrymobile-web/` (`vite.config.ts`'s `envDir`),
**not in this repo**. `vite build` with no `--mode` reads `.env.production`.

Added there on 28 Sep (backup `.env.production.bak-inbox-20260928`):

```
VITE_INBOX_API_BASE_URL=https://inbox-api.mycountrymobile.com
```

Same value Captain's own live build uses. Without it the Channels screens render
perfectly and call nothing.

**The other nine env files in that directory were left alone** — acepeak, 695,
ucaas.in, qa and the rest are separate deployments and may have their own
inbox-api or none. Set it per deployment, deliberately.

## What was checked, and how

- **Typecheck: 0 errors.** `tsc -p tsconfig.app.json`. Note `tsconfig.json`
  reports zero no matter what, so it proves nothing — a deliberate type error
  was planted first and confirmed caught before the result was trusted.
- **Production build succeeds**, 53.9s.
- **The URL is really in the bundle** — `inbox-api.mycountrymobile.com` appears
  in the built assets, and a nonsense control string returns 0, so the search
  discriminates.
- **inbox-api is real and reachable**: `/health` 200, and an unknown path
  returns a genuine 404 rather than 200, so it is not a catch-all.
- **CORS allows it**: preflight from `https://unified.mycountrymobile.com`
  returns `access-control-allow-origin: *` and permits the `authorization`
  header.

## What is NOT proven

**No inbox has been created through these screens.** A form that submits is not
a channel that works. Before this is called done, create one inbox of each type
and confirm the row appears in inbox-api — not just that the UI advances.

Auth is worth watching: inbox-api has no session of its own; it forwards the
same bearer token to default-api's `/v2/verify-token` and trusts the answer.

## One thing deliberately NOT copied

Captain's `getEnv()` begins `...import.meta.env`, which spreads **every** VITE_
variable into the public browser bundle. Unified removed that on 5 Sep because
it was leaking a WhatsApp token nothing used. Only the single new key was added
here. Do not reintroduce the spread when porting anything else from Captain.
