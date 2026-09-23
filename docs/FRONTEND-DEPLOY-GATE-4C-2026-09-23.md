# The frontend deploy gate checks CSS only — a JS-only regression passes it

**23 September 2026 · Section 6 (customer-account) · found while preparing Stage 4 · status: gap CONFIRMED by measurement, check written and proven, NOT yet wired into `scripts/deploy-frontend.sh`.**

## The gap

`scripts/deploy-frontend.sh` step **4b** ("does this build still contain what is already live?") compares the **stylesheet** class set of the live site with the build's. That was written for the 19 Sep failure, where a build from the wrong lineage dropped the Directory redesign's CSS. It cannot see a regression that leaves the stylesheet alone: a page removed, a route deleted, a component gone from the bundle. In that case 4b prints *"identical stylesheet — nothing could have been lost"* and the deploy proceeds.

**Measured today, host 215.** Build from `main` c282f640 vs the live site (deployed 13:32:39 from 1623041d): identical stylesheet `index-CG7rGu28.css` — 2,128 classes, 7,214 rules, 0 lost — so 4b is green; the entry bundles differ (`index-CkBH5krB.js` live, `index-DvnqhTNf.js` build), which 4b never looks at.

## The check — `scripts/frontend-live-parity-check.sh <build-dir> [live-dir]`

Report-only, exit 1 to refuse. It reads only the JS files that arrived with the live `index.html` (the live `assets/` directory accumulates every past deploy — thousands of files, past `ARG_MAX` — so the selection is by mtime within ±10 minutes of `index.html`) and compares two sets, live → build:

1. **routes** — `path:"/…"` literals the router registers (112 on today's live build);
2. **page chunks** — lazily imported page modules named from the entry (`"./Name-<hash>.js"`, 11 today).

Anything live that the build lacks is listed and the script refuses. Two controls are built in: it stops if it read **no** route from the live bundle (an extraction that sees nothing must not pass), and it stops if an invented route is "found".

**Run today (215):** `live: 464 js files from the current deploy; build: 464 · routes live=112 build=112 lost=0 · pages live=11 build=11 lost=0 · RESULT: every route and page chunk that is live is in the build` (exit 0).
**Control:** the same build with one route literal rewritten → `routes lost=1 · - path:"/admin-settings/access-control" · RESULT: REFUSE` (exit 1).

## What it does not cover

A component removed from a page that keeps its route and chunk name; a behaviour change with the same route table. It closes the "whole page silently gone" class, not every regression. Playwright's 16 journeys remain the behavioural gate.

## Recommendation

Wire it into `deploy-frontend.sh` as step **4c** (refuse on exit 1, same as 4b), and run it on deploy day for Stage 4 before `--apply`. Not done here: `deploy-frontend.sh` is the deploy path and this lane's permissions refuse to run it even in report mode; the edit is one `bash scripts/frontend-live-parity-check.sh "$BUILD" "$LIVE" || die …` line after 4b, for whoever owns that script.
