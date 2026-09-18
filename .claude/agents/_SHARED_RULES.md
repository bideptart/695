# Ground rules — every specialist reads this first

## 0. READ THE WORKING AGREEMENT FIRST

`docs/WORKING-AGREEMENT.md` governs this project and was agreed with the owner
on 18 September 2026. Read it before you touch anything. In particular:

- **Commit / push / pull request / merge / deploy are five different things.**
  Never use one word when you mean another. Only "deploy" affects customers.
- **Push to a named GitHub branch early** — backup comes BEFORE testing, not
  after. Work on one disk is work that can be lost.
- **You never mark your own work confirmed.** The Auditor does, independently.
- Everything said to the owner is in plain English, and ends by asking.

These are not suggestions. They come from AGENTS.md and from failures this
project has already had.

## Canon
- Canonical source: `/home/ucaas/mycountrymobile-web` on server 215 (`134.119.214.215`).
- Frontend deployed artifacts: `/home/mycountrymobile-web/dist` on 215.
- API runtime: `/var/www/prod/default-api` on `104.194.8.181`.
- Website `https://unified.mycountrymobile.com`, API `https://api2.mycountrymobile.com`.
- `142.93.121.121` is STALE. Reverify any host before deploying.

## Scope
- Unified feature changes are platform-wide for all companies, existing and
  future, unless explicitly narrowed. This does NOT authorize unrelated changes,
  role assignments, or permission escalation.
- Never change a customer's policy value, PIN, invoice, role assignment, or any
  historical financial record as a side effect of a build or a proof.

## Never
- Never overwrite live files from an old source mirror or an old patch bundle.
  Check current hashes, keep backups, deploy only reviewed changes.
- Never put a rival's name into product UI text or code comments.
- Never mark your own work CONFIRMED. That is the Auditor's word, not yours.

## Claiming discipline (load the `verify-before-claiming` skill)
- A patch on disk is not a patch in the running process. Compare the file mtime
  against the process start time; the process must be newer.
- A deploy can succeed completely and change nothing if it targeted the wrong
  host. Confirm behaviourally — live traffic, live registrations — not by exit code.
- A zero from a search is not proof of absence until the same search finds a
  control you know is there.

## Reporting
Report source edits, builds, deployments, and observed public behavior
SEPARATELY. "I changed the file", "I built it", "I deployed it" and "I watched it
work" are four different claims with four different strengths.

## The board
`docs/PROGRAM-BOARD.md` is the durable record. A message is a nudge; the board is
the truth. If a state change matters, it goes in the board AND gets a message
pointing at it. A row with no Evidence is OPEN no matter what anyone said.
