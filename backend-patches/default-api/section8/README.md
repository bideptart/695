# default-api — the one report route the gateway lacks

`patch_notes_disposition_summary.py` adds `POST /notes-disposition/summary` to
the **deployed** default-api (plain tsc output: `dist/routers/campaignRoute.js`
and `dist/controllers/Campaign/campaignController.js`), with the same guard and
error shape as its live siblings. Proven on copies of the two deployed files on
181: anchors once, second run a no-op, both files `node --check` clean, live
files untouched.

Measured through the public API on 21 Sep (401 = route exists, 404 = missing):
`call-script/answers-report` 401 · `disposition/general-summary` 401 ·
`disposition/general-single-summary` 401 · **`notes-disposition/summary` 404** ·
control `call-script/unicorn` 404.

## What NOT to use

A source branch `feat/section8-report-gateway` (`f462031`) existed for a few
hours and has been deleted. The independent audit showed two things wrong with
it: its router is **33 routes behind production**, so a build from it would have
removed lead upload, the group routes, `/summary`, `/running` and more; and the
commit swept in another agent's uncommitted edits to the same two files, so its
message ("four routes") was false - it added eight. It still exists inside
`../rescue-20260921/default-api-20260921.bundle` as history. **Never build from it.**
