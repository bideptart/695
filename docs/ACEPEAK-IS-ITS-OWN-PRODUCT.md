# Acepeak is its own product line

**Decided by the owner, 29 September 2026.**

Acepeak is no longer treated as a copy of the unified platform that falls
behind and needs catching up. It is its own product, on its own machine, with
its own portal. Features come across **deliberately, one at a time**, when
somebody wants them — never by copying unified over the top.

---

## Why, in numbers

The portal was compared against three different unified versions on 29 September:

| Compared with | Shared files | Of those, differing |
|---|---|---|
| What unified runs today (`c3cc5477`) | 970 | **573** |
| Unified on 21 September (`12131280`) | 970 | **571** |
| Unified `main` | 927 | **559** |

**About 560 files differ whichever version you pick.** Something merely out of
date would match one of them closely. Matching none of them means it has
genuinely gone its own way.

That divergence is not accidental. It is **483 lines of real Acepeak work**:

- the Acepeak wordmark (`src/assets/images/LogoWordmark.png`)
- terms and privacy links to `www.acepeak.com`
- meeting links in the form `ucaas.acepeak.com/j/…`
- the red brand accent (`#dc2626`) replacing the platform's blue
- `acepeak-tooltip-content` styling, demo compliance data, social handles
- fallback domains in `src/lib/utils.ts` and `src/context/organization-context.tsx`

**Copying unified over this would destroy all of it.** That is the whole reason
for this decision.

---

## What the visible branding actually comes from

Not the code. One database row:

```
mycountrymobile_db.website_settings  →  domain, sub_domain, api_url, fav_title
```

Currently `acepeak.com` / `ucaas.acepeak.com` / `https://api2.acepeak.com` /
`Acepeak`. The portal asks the API for this at startup; if it cannot get it, it
shows the maintenance screen. Change branding **here**, not in the source.

---

## How to bring a feature over from unified

Deliberately, and one at a time.

1. **Name the feature**, not the files. "Agent break reasons", not "lib/".
2. **Find its files in unified** and check each against Acepeak:
   - Acepeak does not have it → safe to add.
   - Acepeak has an identical copy → safe to update.
   - **Acepeak has a different copy → read both.** This is where its own work
     lives, and where a copy destroys something.
3. **Bring the whole feature or none of it.** A new file whose importer was not
   brought across is dead code that looks installed.
4. **Rebuild, and check the portal still answers 200** before believing it.
5. **Keep the backup** the apply script makes, until it has been used in anger.

`scripts/acepeak/apply-frontend-additive.sh` does steps 3–5 and restores the
previous build by itself if the build fails.

---

## What is NOT diverged, and should stay that way

The **backend** is a faithful copy of the live platform and should be kept that
way — it was updated on 29 September and is 46 files closer to it.

Same discipline as the portal applies: check before copying, and rewrite the
hard-coded `.mycountrymobile.com` domain, which composes customers' SIP
addresses and would otherwise hand Acepeak's phones to the other provider.

**25 files in the running services still contain `mycountrymobile.com`.** Some
are harmless build comments; some are not. They need reading individually — at
least one is a deliberate comparison that must keep the literal text.

---

## What this decision does not change

- The backend still tracks the live platform.
- The two providers still share supplier accounts, which is a separate open
  question — carrier, mail, storage, captcha.
- Acepeak still holds the same 84 companies and the same phone numbers as the
  other platform. Pointing its switch at the same carrier account would have
  both platforms claiming the same numbers.

Full history: `docs/ACEPEAK-PROVIDER-SETUP-2026-09-26.md` in the
`mycountrymobile-web` repository, branch `build/acepeak-provider-setup-20260926`.
