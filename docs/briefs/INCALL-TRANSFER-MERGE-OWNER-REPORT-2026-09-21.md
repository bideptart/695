# In-call: transfer and merge — owner report, 21 Sep 2026

**For:** the Section 7 builder (session "Dialpad removal and merge flow", branches
`build/section-07-*` and `fix/incall-add-merge-one-step-20260921`).
**From:** the owner, via the reviewing session. The owner chose: Section 7 builds
the fix; the reviewing session retests and is the only one that may mark it CONFIRMED.
**Live at the time of writing:** `506b1d3a` (`index-Dmi1i4RP.js`, deployed 11:12 UTC),
which contains `a1c42fa4` (your 10:27 deploy).

Reference behaviour the owner asked for: Dialpad and Genesys Cloud. Your handover
pack (`docs/SECTION-07-HANDOVER-PACK-2026-09-21.md`, sections 5 and 6) already
describes the target; these are the three places the live site still misses it.

---

## 1. A merged call is wrong in the call list (left column)

**Owner saw** (screenshot `img/incall-2026-09-21-call-list.png`, Phone → Calls → All):

| Row | Shown | Should show |
|---|---|---|
| 1 | `9d50c574-d00a-447f-ad92-e…`, "Not in contacts", 03:40 | the merged call as one entry naming its parties, e.g. "Conference · Shazil, Neel Sahani +1" |
| 4 | `*998706`, "Not in contacts" | not a person — an internal code, should not read as a caller |
| 5 | `87`, "Not in contacts", Not connected | same |

**Where to look (unverified):** `src/pages/phone/console/call-list-column.tsx`
`toCallRow` → `pickCounterpartNumber` (`src/lib/call-number.ts`). For a merged call the
row's `destination_number` appears to be the conference's own id, which the list then
prints as the number. `*99…` looks like a feature-code leg.

**Reference:** Dialpad logs a merged call as one conference entry with its
participants; Genesys shows the conversation with each participant segment.

**Retest:** merge two calls; after hangup the list shows one entry naming the parties,
no uuid, and no `*99…` / 2-digit rows for that call.

## 2. The person who merged cannot see who is on the call

**Owner saw:** after merging, the host has no view of how many people are on the call
or who they are.

**Expected (your pack §6, point 2):** a participant list — every party by name/number,
the count, and per-person mute/remove. Commit `4e9ffa6e` "Conference roster" is
supposed to provide this; on live it is not visible to the host. Please establish
whether it is not deployed, not reached from the merge path, or waiting on the
esl-manager conference patch (`50ed1861`, not yet on 181).

**Retest:** A calls B, adds C, merges. A sees "3 on this call" with B and C listed;
removing C leaves A and B connected.

## 3. "Transfer Now" to an agent lands in that agent's voicemail

**Owner saw:** Transfer → pick an agent → **Transfer Now** → the caller goes to the
agent's voicemail instead of the agent ringing.

**Unverified leads, for you to prove or rule out:**
- the target agent is registered only on the browser phone (`<ext>_web`) and the
  transfer dials the bare extension, which finds no registration and falls to the
  no-answer action;
- since `a668b1b` a new person's no-answer action is seeded as **voicemail**, so any
  unanswered or unregistered ring ends there immediately;
- duty state: an off-duty agent may be skipped straight to voicemail.

**Expected:** the target agent's phone rings; if unanswered, the transferring agent
gets the call back or the configured no-answer action — never an immediate voicemail
when the agent is online.

**Retest:** agent B online in the browser; A transfers a live call to B with Transfer
Now; B's phone rings within the ring timeout and can answer. Name the host each piece
of evidence came from (switch is on 181).

---

## Ground rules (from `docs/WORKING-AGREEMENT.md`)
- Build on the latest `result=ok` commit in `/var/log/mcm-web-deploys.log`, never on a
  copy of a working folder. Use `scripts/deploy-frontend.sh`; no hand deploys.
- Push to a named branch before testing. Deploy only with the owner's approval.
- Mark items CLAIMED when done; the reviewing session retests and marks CONFIRMED.
