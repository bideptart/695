# Mobile responsiveness work — 16 September 2026

## Authoritative project and release status

- Server: `134.119.214.215`.
- Canonical source: `/home/ucaas/mycountrymobile-web`.
- Public application: `https://unified.mycountrymobile.com`.
- Source updates applied and SHA-256 verified for the ten application files in `/tmp/unified-mobile.F89Kcb/manifest.json`.
- Existing uncommitted work was preserved. Originals of the touched files are backed up in `/tmp/unified-mobile.F89Kcb/original` on server 215 (temporary backup, not a durable release archive).
- **Live and verified.** Nginx serves compiled artifacts from `/home/mycountrymobile-web/dist`; all development/source changes remain in `/home/ucaas/mycountrymobile-web`.
- The user explicitly approved reusing the existing root SSH connection for this deployment. No SSH, sudo, ACL or account-permission changes were made.
- On obtaining access, a newer existing deployment already contained the original ten-file mobile update. Its main menu, header offset, forms and Settings selector were verified on the signed-in public application.
- An additional Phone panel-sizing fix was developed in `src/layout/mobile-layout.css` and published at **2026-09-16 13:18:42 UTC** as a narrowly scoped, content-addressed stylesheet. The current live JavaScript was retained.

## Implemented changes

- Dedicated mobile navigation drawer, separate from account options, covering Dashboard, Contacts, Interactions, Analytics and Settings.
- Real existing route/view definitions and permission filtering reused; route changes close the drawer, including query-only changes.
- Accessible dialog with focus management, Escape dismissal, backdrop and close control, 44–48px touch targets and an independently scrollable menu.
- Measured shared header height replaces the fixed 64px content offset, including account expansion.
- Mobile header search sizing, responsive page spacing/cards, viewport-limited dialogs and full-width form drawers.
- Desktop section rail remains available at the existing desktop breakpoint.
- Compact mobile Settings selector using the same existing allowed settings pages; desktop settings navigation preserved.
- Phone: stack independently sized call-list, dial-pad and Copilot panels below 1280px instead of compressing the first two panels into 47–48px rows. The whole page scrolls; the desktop three-column layout is retained.

## Verification

- Targeted ESLint on all nine changed TypeScript/TSX files: passed.
- `git diff --check` on touched tracked files: passed.
- Full `tsc -b --pretty false` check: passed after the changes. The subsequent targeted ESLint run also passed (combined command exit 0).
- Browser tests used the real navigation, route hooks, dialog and Settings sidebar components with explicit fixture account/feature data, not production API data. The isolated fixture was served only on loopback through SSH; nothing was published publicly.
- Tested 320×568, 390×844, 412×915, 768×1024 and the 1024px desktop breakpoint.
- Verified menu opening, menu scrolling, Tasks/Calendar query transitions, Agent Activity routing, menu closure after navigation, Escape and focus return, desktop auto-close, and permission-based hiding of Video/Monitoring/Queue.
- At 320px, drawer width was 304px and document width remained 320px. The long menu scrolled inside its 497px viewport.
- Verified the mobile Settings selector routes to Profile and back to All settings screens, reflects selection, and stays inside 320px and 412px viewports.
- Fixture console showed existing SVG attribute-name warnings from the shared icon library; no new runtime failure was observed in the tested navigation flow.
- Full production Vite build passed from the canonical directory with protected production configuration. Source fingerprint remained unchanged during that build. Existing CSS import-order and large-chunk warnings remain.
- A subsequent full-release publication was **safely aborted before live writes** because other tasks changed unrelated source files after the build. To avoid publishing unfinished unrelated work, only the Phone CSS block was compiled and added to the existing live index. All existing JavaScript and old assets were retained. The CSS source hash and live index hash were checked again immediately before the atomic index switch.
- Public HTML confirmed the added asset `/assets/mobile-phone-4c99563636432bc8.css`; the browser loaded it and displayed the corrected Phone layout.
- On the public site at 390px, the header measured 109px and the dashboard heading started at 125px. Expanding account options changed these to 241px and 257px: the heading stays below the header.
- Live navigation/page-opening checks covered Dashboard, Contacts, Phone, Chat, Agent Chat, Video, Inbox, Campaigns, Tasks, Calendar, Analytics/Queues and Settings. The Add Person drawer fit the full 390px viewport and was closed without submission.
- Representative live Settings checks covered Captain Assistants, Company & Locations, Profile, People, All numbers, Call Queues, AI Receptionists, CRM, Social Media Channels, outbound rates, Billing summary and 10DLC Brands. These were page-loading/layout checks, not verification of every action or data-bearing state.
- Corrected Phone layout verified at 320×568, 390×844, 412×915, 768×1024, 1024×768 and 1440×900. No document-width overflow was measured. At 390px the call list is 380px high, the dial-pad panel approximately 647px and Copilot 640px, all reachable by page scrolling. At 1440px the three panels remain side-by-side.
- Final live mobile menu at 320×568 measured 304×568, with all primary sections visible and reachable.
- No calls, messages, purchases or form submissions were made during testing. A console error came from an installed browser extension's MutationObserver, not from the application bundle.
- Physical Samsung devices and Safari/iOS have not been directly tested; responsive verification used Chrome viewport sizes.

## Release and rollback record

- Build/deployment records: `/home/ucaas/mycountrymobile-web/node_modules/.cache/mobile-release.Kft8qo/` (cache artifacts; preserve separately if a long-term release archive is required).
- `build.json` records the successful complete build; that full build was not published.
- `deployment.json` records the narrowly scoped CSS publication.
- `live-index-before-phone.html` is the rollback index for this CSS-only change. Before any rollback, verify that the live index has not been replaced by another release. Do not blindly overwrite a later deployment.
- Published index SHA-256: `5f2a0df9b4619131b294be3f8bd69c93d5630e2be13c12af197f16fe1002fb93`.
- **Subsequent regular release:** another task published at 13:21:08 UTC. That release includes the Phone fix directly in `auth-layout-b1GsG13V.css`, so the additional temporary stylesheet link is no longer needed. Public entry `/assets/index-Cz7J-6WU.js` and index SHA-256 `e067b29d55cb94c3fbd51ce2fa99e3d8b0029c05131ea2746aabc9e7d4182345` were observed. All 19 compared client configuration fields matched the preceding release. The new release was opened in the browser and the corrected 380px/647px/640px Phone panels and 390px document width were re-verified. Do not restore the earlier rollback index over this newer release.
- Source stylesheet SHA-256: `0e02a90b69fef68d98d1123ca1d9150d5c466b809367f8fc7e3fe631d1197a82`.
- Future regular builds automatically include the Phone correction because it is in the canonical source stylesheet; they do not need the temporary additional link in the deployed HTML.
- Remaining validation: physical-device checks and exhaustive business-operation testing of every subpage, permission combination and populated-data state.

## Local coordination artifacts

`server-source` is a snapshot, not an independent authoritative checkout. `mobile-layout.patch` and `manifest.json` record only this change set against the observed pre-existing server state. `verify-source.mjs` refuses unexpected drift. The fixture and build script are test-only artifacts, not application code to deploy.
