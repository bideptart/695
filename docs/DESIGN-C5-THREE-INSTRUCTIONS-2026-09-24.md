# DESIGN — C5: default, lock and required value as three separate instructions

> **The governing specification is item C5 of `docs/SECTION-06-DEVELOPER-SPEC-2026-09-21.md`, sections C5.0 – C5.4.
> If the copy you are reading has no C5.0, you are reading a superseded version — stop and ask.** As of 24 September
> those sections exist only in the working tree on 215 (85,049 bytes; the C5 item begins near line 797, the C5.0 heading is at line 915) and are **not on GitHub**: the
> same filename on `origin/main` and on this branch is a 68,754-byte, four-days-older copy with no C5.x sections, so a
> present file is not proof of the right one — the test is the content. The addendum (`C5-SPECIFICATION-ADDENDUM-2026-09-24.md`)
> was merged into that item on 24 Sep and is now a redirect stub; it stays on disk until the merge is pushed. This file
> is a *design against* the specification and subordinate to it; where the two disagree, §11 names it and it goes to the
> orchestrator; neither resolves it quietly. The C5 content is deliberately **not** copied here — that would recreate a
> rival document. Fallback, stated by the specification's own session: if it stays unreachable long enough that the build
> must move, build against this design and reconcile afterwards — what happens if reading it where it sits stops being
> possible, not licence to skip it.

**Status: DESIGN. No code. Build is gated on CA-B6b being DEPLOYED** (three steps, each its own owner
approval), because CA-B6b changes `settingsResolver.js` (`ae4ada5e → bfe9d9ac`) and
`CompanySettingsController.js` (`cfaa558e → af5655ab`), the two files this build touches. Step 1 of
the build is to re-read both as deployed. Not before.

Inputs, taken as given and not re-derived: `docs/DEVELOPER-HANDOVER-PACK-2026-09-21.md` §C5,
`docs/THE-10-SECTION-PLAN.md` C5 row, `docs/AUDIT-C5-2026-09-21.md` + `REAUDIT-C5` (CA-C5
CONFIRMED), the orchestrator's brief of 24 Sep. Evidence below is from **181** (`ssh mcm-api-new`,
read-only, 24 Sep) unless marked 215.

## 0 · Where the specification and the code disagree — reported, not resolved

The brief says *"the company has only ever had one instruction available — a default. It needs a
second: a lock."* The code says otherwise, and the difference changes the build:

| What exists today (181) | Where |
|---|---|
| Two flags per company node, `apply` and `locked`, read separately | server `dist/services/settingsResolver.js:ruleFlags` (`ae4ada5e`); browser `src/lib/settings-resolver.ts`; router `dialplan_service.py:_rule_flags` (411) |
| The legacy single flag `override` (true = apply, false = locked) — the one overloaded flag — already mapped, never read directly | same three readers |
| The cascade: default yields to a person who chose; a lock freezes; a lock with a value is required | `resolveSetting` (server 490), `resolve_policy_node` (router 2073), 1,741-check parity test between browser and server |
| The two switches on the screen, "Give this to everyone" and "Lock it", with a footer that names the pair | `company-rules-form.tsx:250-280`, `src/lib/policy-instruction.ts` |
| CA-C5 CONFIRMED 21 Sep (office tier assumed, 0 rows) | board row CA-C5 |

So **the lock exists, is live, and works**: of the 13 tenants whose company record says *record
all*, the two that carry `apply + locked` are the two that record (Sk3Group, 18.7 % missing, the
lowest with volume). The defect is not a missing instruction. It is that three different things
stop the existing instructions reaching anyone, measured on the same 13 tenants:

| Company recording node on 181 | Tenants | What happens | Why |
|---|---|---|---|
| `apply:true, locked:true` (required) | **2** | records | the only instruction that beats a stamped person node |
| `apply:true, locked:false` (default) | **2** | records nobody who is stamped | **CA-Q26** — 4,172 of 4,198 people carry the seeded node `{"automatic":{"label":"All","value":"all","enabled":false}}`, and every resolver counts a present node as "chose" |
| `apply:false, locked:true` (lock alone) | **1** | freezes everybody at the stamped *off* | the trap `policy-instruction.ts` already documents |
| `apply:false, locked:false` explicit | **1** | reaches nobody, as designed | admin never turned the first switch on |
| **no flag keys at all** | **7** | reaches nobody — `_rule_flags` reads apply=false | **new finding, §4:** a second writer of the same section posts without the flags and the repository REPLACES the JSON |

Commands: `SELECT JSON_KEYS(settings) … FROM <db>.company_settings WHERE section='recording'` on each
of the 13; `SELECT version, JSON_KEYS(settings), changed_by_name, changed_at FROM
<db>.company_settings_history`; users: `SELECT JSON_EXTRACT(settings,'$.recording.automatic.enabled'),
COUNT(*) FROM mycountrymobile_db.users GROUP BY 1` → `false` 4,172 · `true` 3 · absent 23.

**Consequence for the brief:** this design does not add a lock. It (1) names the three instructions
explicitly where the pair is derived today, (2) teaches all three resolvers to tell *chose* from *was
stamped*, (3) stops a flag-blind writer from erasing the instruction, and (4) stops the stamp
regenerating the problem. The precedence rule is untouched.

## 1 · The three instructions, named and distinguished

No new storage. The instruction is **derived** from the two flags that exist, in one function with
the same name in all three implementations, and returned by the resolver so screens and the
apply-scope endpoint stop re-deriving it:

| `instruction` | stored as | the level below **chose** a value | the level below chose **nothing** | editable below |
|---|---|---|---|---|
| `none` | `apply:false, locked:false` (or no flags) | their value | platform/registry default (CA-B6b's table) | yes |
| `default` | `apply:true, locked:false` | their value stands | **this value** | yes |
| `lock` | `apply:false, locked:true` | their value, frozen | registry default, frozen (no value is asserted — §3.2, the audit's D-3 fix) | no |
| `required` | `apply:true, locked:true` | **this value** | this value | no |

`none` is a real state today (8 of 13 record-all tenants are in it) and the screen must name it —
*"saved here, given to nobody"* — rather than leaving it as the absence of the other three.

Why not a stored `mode` field: it would be a fourth spelling beside `override`/`apply`/`locked`,
it would need a data migration of every company and office row in every tenant, and the router's
copy of the cascade lives in another lane's file. A derived name is parity-testable and reversible.

## 2 · "Chose" versus "was stamped" — the migration question

Today `personHasValue = node !== undefined && node !== null` (server 505; router `user_node is not
None`). For 4,172 people that is true of a node nobody chose. Three ways out, argued:

**(1) Leave the rows; reach people with the lock.** Makes `default` a dead instruction — every
company must use `required` to reach anyone, which also takes away the person's own choice, the
thing P1-9 was built to protect. Workaround. **Rejected.**

**(2) Clear the stamped rows.** Absent already means "unchosen" in all three resolvers, so no rule
changes. But the stamped node carries more than the preference — the on-demand prompt ids
(`recording_on`/`recording_Off` `.mp3` uuids) other code reads; screens render it; the bulk-settings
module notes that each person save regenerates routing (4,172 regenerations); and it cannot be undone
per person. Workaround with side effects. **Fallback only**, if (3) is refused.

**(3) Mark them as unchosen — recommended.** The precedence rule keeps its word "chose"; we make the
word true. Two shapes:

* **(3a) by content, now.** `isStampedDefault(node, template)`: a person node is *unchosen* when,
  with rule-flag keys and prompt-id keys ignored, it is canonical-equal to what the stamp writes —
  `generateDefaultGeneralSetting` (`CommonHelper.js:1314`, called from `UserController.js` and
  `DidController.js`) **and** the tenant's `user_template` "Company Default" row (the documentation
  session found four versions of the stamp, 4,172 byte-identical, so both sources are compared).
  Then `personChose = personHasValue && !isStampedDefault(node)`. No data write. Works for existing
  rows the moment it deploys. Reversible by code. **Cost, stated:** a person who deliberately
  picks exactly the factory value is treated as "use the company setting" — Zoom's semantics, and
  the outcome is identical unless the company later changes its default, in which case they follow
  it. Say so on the person's screen: *"Same as your company's setting"* vs *"Set by you"*.
* **(3b) by provenance, durable.** The stamp writes `_provenance:"template"` into the node; every
  person-level writer (the c6b governed writers) sets `chosen_at` on save; the resolvers read the
  marker. Needs a one-time content-gated backfill (only rows byte-identical to the template get the
  marker — idempotent, reversible, one transaction per tenant) and every writer touched. Honest and
  permanent; larger blast radius. **Recommended as the follow-up once (3a) is live and proven**, so
  the platform is not depending on a comparison forever.

Either way: **`international_calling` is `NOT_LOCKABLE` and has no `settings` home; untouched.**

## 3 · The signup default

Under (3a) nothing changes at signup — the stamp stays (it carries the prompt ids) and is simply
recognised. Under (3b) the stamp writes the provenance marker. What must stop either way is
**silent divergence**: the stamp is a literal inside a helper, declared nowhere (CA-Q24's shape).
Move it to the same registry CA-B6b seeds, so `isStampedDefault` and the stamp read one constant
and a parity test proves the helper still writes it.

## 4 · The flag-blind writer — new, and load-bearing

`CompanySettingsRepository.save` (tenant-api, 181, `4db42cde`) does `UPDATE … SET settings =
:settings` — **replace**, versioned, history kept. The history proves a second writer:
`mcm_1787400463485` v2 `[apply, locked, override, automatic, on_demand]` by sushil yadav 09-09 18:25
→ v3 `[automatic, on_demand]` by the same admin 18:34. Seven tenants have never had flags at all,
some saved as late as 22 Sep. The phone-rules card writes flags (`writeRuleFlags`,
`company-settings-card.tsx`); `company-policies.tsx` only mirrors recording (its own comment, line
60); the flagless writer is to be **identified from the history payloads in build step 2**, not
guessed here.

Fix shape, both halves: (i) **server** — when an incoming section carries none of the rule-flag
keys at all, preserve the stored flags and log it; explicit `false` is still honoured (absent ≠
false: the same distinction as §2, applied at the company level); this lands in the controller
CA-B6b patches, hence the ordering; (ii) **client** — one writer for a governed section, carrying
flags, so the second path cannot exist.

**The 7 tenants are not backfilled.** Their admins never gave an instruction; the screen tells them
(*"saved here, given to nobody"*) and they choose. Guessing `default` for them would record people
on the strength of our inference.

## 5 · What this must NOT change — the stop conditions

| Must stay | How this design keeps it |
|---|---|
| The precedence rule: *apply without lock reaches only people who never chose* | unchanged; only what "chose" means for a stamped node changes |
| The three tests protecting it (`parity.test.cjs`, `lock-refusal.test.cjs`, `apply-scope.test.cjs`) | run **unchanged**; if any fixture turns out to be stamped-shaped and its expectation flips, **stop and report** — that is a finding, not an edit |
| `international_calling` | `NOT_LOCKABLE`, no `settings` home; not touched |
| UI structure | no new screen; the phone-rules card gains the instruction name and a reach preview (the existing apply-scope dry-run gives the count for free); person screens keep the lock wording |
| Office tier | still assumed (0 rows); no office change |
| CA-B6b's defaults registry | reused as the platform level, not duplicated |

If the build needs any row above to change, it stops and the disagreement goes to the orchestrator.

## 6 · Cross-lane: the router copy

The router's `resolve_policy_node` and the `MCM_POLICY_PERSON_FALLBACK` branch
(`effective_recording_policy`, 3739–3775) are P1-9's lane's file. `personChose` must hold there
too or the parity claim is false and recording stays off on the switch. This design specifies the
rule; the switch patch is **a separate package for that lane** (the c14 parity package
`MCM_C14_SWITCH_POLICY_PARITY` is the precedent), with the three-way parity test extended to the
Python copy. Not built by this lane without the orchestrator assigning it.

## 7 · Build order (after CA-B6b is DEPLOYED) — by dependency, no times

1. Re-read `settingsResolver.js` (`bfe9d9ac`) and `CompanySettingsController.js` (`af5655ab`) as deployed.
2. Identify the flag-blind writer from history payloads; fix write path (§4 i + ii).
3. `instruction` derivation + `describeInstruction` in browser and server; parity.
4. `isStampedDefault` + `personChose` (3a) in browser and server; the stamp constant into the registry (§3); parity.
5. Router rule handed to P1-9's lane as a package spec (§6).
6. Screens: instruction wording, `none` named, reach preview; person tag *"Same as your company's setting"*.
7. Tests, new beside the untouched three: stamped person under `default` → company value · chosen person under `default` → own value · explicit `false` is a choice · stamped person under `lock` → frozen at registry default, source `default` · flagless save preserves flags, explicit false does not · three-way parity.
8. Proof, real calls: from an `apply`-only record-all tenant (`mcm_1789463620315` / `mcm_1789455782231`) → a recording row; control from a tenant whose company says off → none. **Recording people who did not expect it is the worse failure; this does not ship on a unit test.**

## 8 · Decisions for the owner

1. (3a) now with (3b) to follow — or (3b) directly.
2. Is "chose exactly the factory value counts as following the company" acceptable (Zoom semantics)?
3. Server preserves flags when a payload carries none (§4 i)?
4. The 7 flagless tenants: told and asked, not backfilled (recommended).

## 9 · Addendum (24 Sep, after the orchestrator's steer) — the build is smaller, and one new disagreement

**The reference exists.** `CompanyPolicyService.seedNewUserSettings` (181 dist) stamps
`generateDefaultGeneralSetting()` on every new person and then writes company `apply` rules and
explicit values over it; `transcription` is not in the stamp — it is seeded only by
`seedTranscriptionDefault` when a company rule applies or the caller chose, which is why 52 people
carry it and 4,176 carry `recording`. **Make `recording` behave the same way: drop it from the stamp,
seed it only from a company rule or an explicit choice.** One generator, one call site
(`UserController` → `seedNewUserSettings`). This replaces §3.

**Clearing the stamped rows is safe, checked:** no service reads the stamped prompt ids from the
person's node — the router reads on-demand from the *company* section only
(`company_on_demand_enabled`, 3910), default-api only *writes* the literal (`CommonHelper`,
`DidController`), esl-manager and socket-api never mention the keys; person-side screens read
`settings?.recording || {}` (`common-settings/automatic-call-recording`, `settings/general`) and
tolerate absence. So §2's option (2) is no longer a workaround with side effects: a one-time,
content-gated `JSON_REMOVE` of the recording node on rows byte-identical to the stamp (the
fingerprint — 4,169 rows; the 3 genuine choices diverge and are untouched), one transaction, the
removed nodes saved to a backup table first, reversible by re-stamping. **Then "absent = unchosen"
holds in all three resolvers with no resolver change and no router change** — §2's `isStampedDefault`
and the cross-lane router patch (§6) become unnecessary. The build is: §1 naming · §4 flag-blind
writer · the seed change · the clear · tests · the real-call proof. Still gated on CA-B6b.

**The new disagreement, reported not resolved.** With the person node absent, the router takes its
pre-P1-9 shortcut: `if user_node is None and site_policy_section(...) is None: return
company_recording_policy(db_name)` (3763). `company_recording_policy` (3690) **reads only
`automatic.enabled/value` and never the rule flags.** So after the clear the switch records at all 13
"record-all" tenants — including the 7 flagless and the 1 lock-only — while the server's cascade says
`instruction = none` for those 8 and the screen would say "given to nobody". That is a fourth copy of
the rule that disagrees with the other three; it is also exactly the pre-20-Sep behaviour (11.1 %
missing that day). Which is right is the owner's: honour the admin's evident intent (they turned
"record all" on) or honour the flags (they never pressed "Give this to everyone"). The design does not
choose; it removes the shortcut only if the owner says the flags win, and in that case the fix is in
P1-9's lane's file (§6) — otherwise nothing on the switch changes.

**The migration and the decision are the same event (orchestrator, 24 Sep evening).** Today the stamped
node masks the shortcut: with a node present the cascade runs and resolves `off`. The clear is what
activates the shortcut for the 8 flagless / lock-only / off-off tenants — so **do not clear until the
owner has answered intent-vs-flags**; if intent wins, eight companies begin recording calls that are
not recorded today and the screen must stop promising "given to nobody"; if flags win, the shortcut
goes first (Section 8's file) and the pair ships together. The live file argues both sides in its own
words: the comment above the shortcut says it exists so a company "that has recording switched on"
is not turned off by a flagless node (intent, deliberate), while `company_recording_policy`'s own
docstring twenty lines earlier says "uncertainty means do not" record (flags). The function that
implements "when in doubt, do not record" is the one the shortcut calls in order to record when in
doubt. Put to the owner in those terms.

**Clear conditions, final:** content-gated on the exact fingerprint (the 3 genuine choices diverge and
are untouched); one transaction; removed nodes copied to a backup table first; reversible by
re-stamping; **and the affected-row count is taken inside the transaction and the whole thing aborts
if it is not exactly the number measured at approval time (4,169 today)** — a moved number means
something wrote in between, which is a finding, not a rounding error. On the clear over the mark: the
orchestrator now agrees — for this key, absence already carries the provenance in all three resolvers,
and a migration needing no code change beats one needing three.

**Numbers corrected per the orchestrator:** the stamp census is 4,169 / 3 / 3 / 3 by the two enabled
flags (not a flat 4,172); the settings blob has nine top-level keys. The embedded mp3 ids appear as a
literal in four places (`CommonHelper`, `didHelper:461`, `DidController:539, :1016`) — carried, not
fixed here, not propagated.

## 10 · Addendum — the orchestrator's rulings, and the three callers measured

**Rulings taken (24 Sep, evening):** this adds no lock; the four states are named as a derived
instruction; the 7 flagless tenants are told and asked, never backfilled ("nobody infers consent on
this platform"); the destructive `CompanySettingsRepository.save` replace is boarded **separately and
above C5** as a class defect — not folded in, and the writer is named from history payloads before it
is fixed; the router half is Section 8's build, sequenced as a pair with the server half; migration
3a now, 3b as the durable follow-up, with the Zoom cost said on the screen; the stamp's literal moves
into the CA-B6b registry. §9's "clear instead of mark" remains an option for the owner alongside 3a;
both need the re-stamp below fixed or they decay.

**The three callers of `generateDefaultGeneralSetting`, read in the live replica (181, 22 Sep bytes):**

| caller | what it does with the result | re-stamps a person? |
|---|---|---|
| `UserController` (~1327) | seeds a NEW person, then `seedNewUserSettings` applies company rules over it | creation only |
| `DidController:68` `getCountryRegionalSettings` | takes only `operational_hours.regional` for a number's regional defaults; writes no user column | **no** |
| `DidController:1790` → write at `:1921`, `buyVirtualDid` | builds a fresh `settings` and `call_forwarding` and does `User.update({caller_id, settings, call_forwarding})` **on the existing row, without `seedNewUserSettings`** — company rules are not applied; route `POST /api/did/buy-virtual-did` behind a signup token, no AuthMiddleware, no CompanyPolicyLock (the c6b register already lists it as `did-buy-virtual`, verdict **unaudited / OPEN**) | **yes** — and it also discards a genuine choice, today |

So the orchestrator's warning holds and is worse than "the migration decays": the signup purchase
path overwrites whatever a person had. **Fix in the function** (recording leaves the stamp; both
callers inherit it) **and** route `buyVirtualDid`'s write through `seedNewUserSettings` like
creation does — that second part is c6b's open item, not C5's, and is reported to its owner rather
than fixed here. Test, as ruled: assign a number to somebody who genuinely chose → their choice
survives; control: a person carrying only a stamp is still reachable by a company default afterwards.

## 11 · Where this design and the specification disagree — escalated, not resolved

Read against `C5-SPECIFICATION-ADDENDUM-2026-09-24.md` as it sits on 215 (24 Sep 12:48:59).

| # | Addendum says | This design says | Who decides |
|---|---|---|---|
| 1 | **C5.1:** four instructions — Default, Lock-only, Value+lock, **Required value = value + lock + "no exception list may be created"** — and "build them as two fields"; test 5 in C5.4: a required value refuses the creation of an exception, a plain lock permits one | §1: four *states* derived from the two flags that exist (`apply`, `locked`), no new storage; "required" = `apply+locked`. There is no exception-list concept in the resolvers, the router or the screens today, so the addendum's fourth instruction is a **new stored field and a new behaviour**, not a naming | orchestrator → owner: is "required" a new field (data migration on every company/office row, router copy in Section 8's file) or the existing `apply+locked` pair named? |
| 2 | **C5.2:** clear the rows — **No** ("irreversible, destroys the 3 people who chose unless excluded by hand; afterwards nobody can tell chose from stamped"); mark with provenance — Yes, it fixes the class | §9: for *this key* the clear is fingerprint-gated (the 3 diverge automatically), reversible by re-stamping, needs no resolver or router change because absence already carries the provenance in all three resolvers; nothing reads the stamped prompt ids; the orchestrator moved to "clear over mark" on that evidence. The design keeps **both** options open (3a/3b/clear), ordered seed-fix-first | owner, with the addendum's class argument (provenance for every governed key) and this design's single-key evidence both in front of them |
| 3 | **C5.2 counts:** record-all tenants `true/true` 3, `true/false` 2, `false/false` 2 …, "7 of **15**" | §0: **13** tenants (`automatic.enabled=true, value="all"`): `true/true` 2, `true/false` 2, lock-only 1, `false/false` 1, no flags 7 | orchestrator: the two queries differ in the tenant condition (15 vs 13) — reconcile against one stated definition before either number reaches the owner |
| 4 | **C5.4 build:** "wire `settings/phone` and `settings/greetings` to `useCompanyPolicy` the way `settings/general` already does" | the c5-settings-resolver package (CA-C5 CONFIRMED) closed that leak **server-side** (D-1/D-2: the middleware now judges every governed column); the browser hook wiring is a UI-consistency item, not the control | orchestrator: confirm whether the UI wiring is still wanted as part of C5 or is closed by the server fix |
| 5 | **C5.3 stamp callers:** "NOT one call site" — verified from source on 215 | §10 agrees and adds what each does: `DidController:68` writes no user column; `buyVirtualDid` `:1921` overwrites an existing person's `settings` without company rules, behind a signup token — c6b's `did-buy-virtual`, reported to that owner, not fixed in C5 | no disagreement; recorded so both documents carry the same fact |

**Ordering now fixed regardless of which migration the owner picks (orchestrator ruling):** the stamp
must stop being rewritten **before** any migration — seed fix first, migration second — and no clear
before the owner answers the router question (§9).

### §11 rulings (orchestrator, 24 Sep, late) — what the build does with each

| # | Ruling |
|---|---|
| 1 | **Derive the four states from the existing pair; no stored field.** Three stored flags already exist for one idea with different readers and nothing enforcing agreement (`apply`/`locked` read by the resolvers, `override` read by the website — 12 agreeing, 0 disagreeing, 19 absent); a fourth stored field before those agree doubles that trap, with a migration on every company and office row and router work in Section 8's lane. The exception-list behaviour ("required value refuses an exception") is a real gap with no concept anywhere on the platform today — **its own item, after the three flags agree**; whether it must exist before launch is a scope question with the owner; addendum test 5 travels with it, not into C5. |
| 2 | **Clear vs mark: both arguments reach the owner; neither document resolves it.** For the record, not as a decision: for *this key* clear is better on the evidence (no reader of the node, fingerprint-gated, reversible, no resolver/router change); the addendum's class argument (a settings system that cannot tell *set by a person* from *stamped by a template* regenerates the fault for every governed key) answers a different question. Clear solves recording; provenance solves the class and is **boarded separately, above C5, beside the replace-not-merge save** — the same family: writers that do not record what they did. Seed-fix-first stands either way. |
| 3 | **Counts reconciled — no conflict ever existed.** One query, both populations, always named together: |

| company recording node | `enabled=true` (**15**) | `enabled=true AND value=all` (**13**) |
|---|---|---|
| apply + locked | 3 | 2 |
| apply only | 2 | 2 |
| lock only | 1 | 1 |
| neither (explicit) | 2 | 1 |
| no flag keys | 7 | 7 |

The addendum measured the 15 in four categories (its "3 / 2 / 2 + 7 of 15" folds lock-only into another line); this design measured the 13 in five. **The working set for C5 is the 13** (their instruction is "all"); the two direction-only tenants belong in the same fix, not the headline. *Never a bare count* — now a rule on `main` (`edd769b6`).

| # | Ruling (cont.) |
|---|---|
| 4 | **C5.4 hook wiring stays in, relabelled:** wiring `settings/phone` and `settings/greetings` to `useCompanyPolicy` is **interface consistency, not a control** — the control is already closed server-side by the confirmed settings-resolver package (the middleware judges every governed column). Left unlabelled, a future reader would read "open" as "ungoverned". Low priority within C5; gates nothing. |
| 5 | Agreed on both sides; recorded so the same fact is not rediscovered. |

Ordering unchanged: the stamp stops being rewritten before any migration; no clear before the owner answers intent-vs-flags. The shared checkout's ownership was repaired by the owner (0 foreign-owned objects, was 1,729); this design was never blocked by it and its pointer line stays as published at `b45ee548`.

### §10 correction (24 Sep, late) — `buyVirtualDid` is a correctness defect in C5's scope, not a security gap

Re-read on 181 by both the orchestrator and this lane (live `DidController.js` md5 `0e895ba5`,
`middlewares/SignupTokenAuth.js`): the route is `RateLimit → signupPurchaseAuth → buyVirtualDid`.
`signupPurchaseAuth` accepts only a **verified** two-hour token with `purpose: "signup"` (any other
token is sent through the ordinary `AuthMiddleware`, which needs a live device session), and then
**refuses with 403 unless the body's `uuid` and `company_uuid` equal the token's own claims**
("This number purchase belongs to a different account"). Its header records that the hole one would
expect — the controller taking `company_uuid`/`uuid` from the body and never reading the token — was
closed on 11–12 Sep. So a caller can only write their own row in their own company.

The register phrase this design quoted, *"no AuthMiddleware and no CompanyPolicyLock"*, is literally
true and materially misleading: a purpose-built guard does the authentication job. What remains is
exactly the settings half: `seedNewUserSettings` / `lockedViolations` / `applyCompanyRules` appear
**0** times in the live file (control 0), and line 2028 writes a fresh `settings` blob over the
caller's **existing** row without the company's rules. Blast radius: the two hours between creating
an account and buying its first number. **It moves from c6b-security into C5's scope** — the reason
for the split (an authentication question) has gone — and is fixed where ruled: in
`generateDefaultGeneralSetting`, which this caller inherits; test as in §10. The c6b register entry
`did-buy-virtual` (verdict "unaudited / OPEN", that phrasing) is that lane's file to correct; this
note is so the same hole is not hunted twice.

## 12 · 26 Sep — the host changed; what that does to this design

Production now runs on **104.131.68.96** (`Unified-Backend`, boot 25 Sep 07:45:32); 181 is unreachable
/ re-keyed. Every md5 pin in this design and in CA-B6b was measured on 181 and is **void**.

**CA-C5 on the new host is PARTIAL — not "closed server-side" (§11 ruling 4, which is withdrawn as a
claim) and not "absent" (this lane's first reading, also withdrawn).** Files, measured with a control:
`middlewares/CompanyPolicyLock.js` PRESENT (`a9a8e1d5`, 5,486 B, referenced by 8 files);
`services/settingsResolver.js` ABSENT; `services/policyRegistry.js` ABSENT; control
`services/AuditLogService.js` present. Whether the middleware still judges every governed column with
its resolver absent is a **behavioural question nobody has tested** — completeness is **unproven**.
Neither claim goes into this design until it is tested on the host.

**The router ladder is absent in full** (c4, c13, c14, c10, c12×2, CA-B2); only P1-9's
`MCM_POLICY_PERSON_FALLBACK` survived (1; `CALLER_ID_POLICY_ENFORCE` 0; control 2). The patchers refuse
in a chain (rung 8 → rung 7 absent → rung 6 absent); **that chain is the control that stops a half-ladder
switch, and "never apply rung 8 alone" is a standing rule.** So the recording arming gap (CA-Q26) is live
on this host without the policy work that shipped beside it.

**CA-B6b re-derived.** Step 1 has no file to patch until CA-C5's resolver is restored. Step 3 waits on
the ladder. **Step 2 is a re-pin only**, proven on a scratch copy of the new host's file, nothing applied
anywhere: `CompanySettingsController.js` `cfaa558e` → `1b993259` is 69 changed lines, all the
desk-phone `admin_password` redaction (`redactSettings`/`redactRow`/`redactFolded`, list/get/history/
policy) and a `require` path — **none inside `save()`**; the single anchor
`const { section, settings, version } = request.body || {};` occurs once. With `EXPECTED_PRE` swapped to
`1b993259940009c4baad87c1cce9bbfa`: dry-run WOULD EDIT + WOULD INSTALL; apply → **`5dcfd456`**, helper
`c9d58047`, `node --check` passes; re-apply idempotent (same md5); rollback byte-exact to `1b993259`,
helper removed. The pin is sent to the orchestrator; it is applied by nobody until the host is declared
the target and the restoration order (Step B → CA-B3 → CA-C5 → ladder → CA-B1) has reached it.

**C5 build gate, restated:** CA-C5 restored on 104.131 → CA-B6b re-cut and deployed there → C5. Design
continues. Git: `origin/main` is `7769d7c9` after a rewind; 50 commits exist only on
`rescue/main-rewound-20260926` and 2 only on `main` (the c12-transplant work), so trunk recovery is a
**merge, not a reset** — the owner's. Never push to `main`; `ls-remote` after every push.
