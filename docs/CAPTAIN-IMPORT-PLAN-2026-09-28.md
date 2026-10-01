# Bringing captain.mycountrymobile.com into unified

Measured 28 September 2026. Nothing here is built yet. No code has been merged.

## The single most important fact

**Captain is not a separate product.** `/home/captain/frontend` on the Captain
server `167.71.242.252` is a **fork of this same unified frontend** — same
`src/pages` shape, same `backend-patches`, `docs` and `ops` folders.

So this is a **merge of two long-diverged copies of one app**, not a migration
between two systems. That changes the method completely: there is no safe bulk
copy in either direction.

## How far apart they are

Every `.ts` / `.tsx` file, compared by checksum and then by diff size:

| | Count |
|---|---|
| Files in both | 955 |
| — identical | 231 |
| — differ by 1–10 lines | 167 |
| — differ by 11–100 lines | 358 |
| — differ by more than 100 lines | **199** |
| Files only Captain has | 169 |
| Files only **unified** has | **385** |

**That 385 is the danger.** Unified is ahead in places. Copying Captain's tree
over unified would silently revert work done here. Never bulk-copy.

## Already done: the backup

Four feature areas on the Captain server existed in **no commit, on no branch,
in any repository**. Proven against a control — `src/pages/admin-settings/
templates` is on 318 branches; these were on 0.

They are now on branch `snapshot/captain-frontend-167-20260928`
(commit `6dfdbd1c`). **Backup only — not merged, not deployed.** `.env`
excluded and confirmed absent; scanned for secrets with a planted control.

## The work, in dependency order

No dates. Order is what depends on what.

### P0 — Channels (26 files, plus 5 lib + 3 hooks + 3 mock)

Omni-channel inbox setup: email, Facebook, Instagram, RCS, SMS, WhatsApp,
Telegram, website widget.

**Depends on inbox-api**, the Rails stack — not on unified's own API. The
screens map UI names onto Rails STI types (`Channel::Whatsapp`,
`Channel::Email`) in `src/lib/channels/channel-type-mapping.ts`.

Dependency **checked and live**: `INBOX_API_URL=https://inbox-api.
mycountrymobile.com` is set in `/var/www/prod/default-api/.env` on the live
backend 96, `/health` returns 200, and a nonsense path returns a real 404 —
so it is a real Rails app, not a catch-all that answers 200 to everything.

**Unified has no inbox-api client at all.** `src/services/api/inbox-api.tsx`
and `inbox-axios.tsx` are Captain-only and must come first, or every screen is
inert.

**Retest:** create an inbox of each channel type and confirm a row appears in
inbox-api — not just that the form submits.

### P1 — Broadcast (16 files, `src/pages/admin-settings/broadcast`)

Self-contained. **Check first against `feat/broadcast-billing-20260924`**,
which already exists in this repo. Do not assume they are the same work; one
may supersede the other.

**Retest:** send a broadcast and confirm it is billed once, not twice.

### P1 — Teams and Survey (7 files)

Smallest slice. Good for proving the import route end to end before a bigger
piece.

### P2 — The 725 shared-file differences

The deep merge, and the risky one. Not a sweep — file group by file group,
each reviewed, because this is where unified work can be reverted.

Where the large (>100 line) differences concentrate:

| Area | Files with a large diff |
|---|---|
| `pages/admin-settings` | 71 |
| `pages/auto-dialer` | 13 |
| `components/dialpad` | 11 |
| `pages/phone` | 9 |
| `pages/settings` | 8 |

Biggest single divergences: `auto-dialer/campaign/campagin-summary/index.tsx`
(1,972 changed lines), `directory/people.tsx` (1,512),
`running-campaign-outer/my-campaigns-list-standalone.tsx` (1,210).

For each of these the question is **which side is ahead**, answered per file.
Assume neither by default.

## Ground rules for whoever builds this

1. **Never bulk-copy** in either direction. 385 files exist only in unified.
2. **One builder per feature.** The Captain tree was being actively edited
   while this was measured — 11 files in 24 hours, 3 in 2. Agree ownership
   before touching a file.
3. **Work from the snapshot branch, not from 167**, so the source cannot move
   underneath you mid-merge.
4. **A screen that lands without its backend is an inert control** and is not
   acceptable. Check the dependency before importing the UI, as was done for
   channels above.
5. The Captain **API** (`captain-api`) is a separate problem with its own fork
   and colliding alembic migration numbers. Do not mix it into this work.
