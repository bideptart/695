# Mobile responsiveness work — 16 September 2026

## Authoritative project and release status

- Server: `134.119.214.215`.
- Canonical source: `/home/ucaas/mycountrymobile-web`.
- Public application: `https://unified.mycountrymobile.com`.
- Source updates applied and SHA-256 verified for the ten application files in `/tmp/unified-mobile.F89Kcb/manifest.json`.
- Existing uncommitted work was preserved. Originals of the touched files are backed up in `/tmp/unified-mobile.F89Kcb/original` on server 215 (temporary backup, not a durable release archive).
- **Not deployed.** The inspected Nginx configuration serves `/home/mycountrymobile-web/dist`, not the canonical source directory's `dist`.
- The authenticated `ucaas` account cannot access that protected live directory or the production build configuration under `/etc/mycountrymobile-web`. A privileged authenticated deployment connection is still required. Do not change ACLs or build without the production configuration to work around this.

## Implemented changes

- Dedicated mobile navigation drawer, separate from account options, covering Dashboard, Contacts, Interactions, Analytics and Settings.
- Real existing route/view definitions and permission filtering reused; route changes close the drawer, including query-only changes.
- Accessible dialog with focus management, Escape dismissal, backdrop and close control, 44–48px touch targets and an independently scrollable menu.
- Measured shared header height replaces the fixed 64px content offset, including account expansion.
- Mobile header search sizing, responsive page spacing/cards, viewport-limited dialogs and full-width form drawers.
- Desktop section rail remains available at the existing desktop breakpoint.
- Compact mobile Settings selector using the same existing allowed settings pages; desktop settings navigation preserved.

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
- Website sign-in confirmed. Updated full application pages, production build, deployed assets, Safari/iOS and physical Samsung devices have **not** yet been verified.

## Remaining release work

1. Establish privileged server access and re-check canonical source hashes and concurrent work before building.
2. Build from `/home/ucaas/mycountrymobile-web` with the protected production settings; re-run checks if source changes. Do not move development to the Nginx serving directory.
3. Inspect the established release/deployment mechanism and preserve a rollback copy of the live release. Publish only after a successful build; keep existing assets needed by open sessions.
4. Verify the deployed build identifier and mobile behavior on the signed-in real application: header/account expansion, main menu, route-specific content, Settings selector, tables, forms and drawers across the available sections.
5. Check desktop regressions and Safari/Samsung behavior where accessible. Report untested areas explicitly.

## Local coordination artifacts

`server-source` is a snapshot, not an independent authoritative checkout. `mobile-layout.patch` and `manifest.json` record only this change set against the observed pre-existing server state. `verify-source.mjs` refuses unexpected drift. The fixture and build script are test-only artifacts, not application code to deploy.
