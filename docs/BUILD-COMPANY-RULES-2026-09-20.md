# Company Rules — fresh audit and build, 20 September 2026

**Builder:** UI/UX Engineer. **Status of everything below: CLAIMED / TESTED.**
Nothing here is CONFIRMED — that is the Auditor's word, not mine. Nothing was
deployed. No customer data was changed.

**Where each piece of evidence came from, named:**

| Evidence | Host / source |
|---|---|
| Every source claim | this repo on **215** (`/home/ucaas/mycountrymobile-web`), branch `build/company-rules-save-guard-20260920`, cut from `13041cb` |
| The switch's greeting resolution | **104.194.8.181** (`reliablesite`), `/opt/fs-xml-api-1.2.5/dialplan_service.py`, read-only over SSH |
| The API's propagation list | **104.194.8.181**, `/var/www/prod/default-api/dist/helpers/companyRuleFlags.js` and `dist/middlewares/CompanyPolicyLock.js`, read-only |

`142.93.121.121` was not touched. Nothing on 181 was written.

---

## 0. The four recollected findings

The four rows "CR-1, CR-2, CR-4, CR-5" do not exist. `grep -c "CR-" docs/PROGRAM-BOARD.md`
returns **0**; the control `grep -c "P1-3"` returns **1**, so the grep discriminates.
They were conversational labels, never written down. Each was re-derived from the
files, and two of them came out differently from the recollection.

| # | Recollected as | Verdict | What is actually true |
|---|---|---|---|
| 1 | A Save button stays live after the load failed | **CONFIRMED, and larger than one button** | **Eleven** screens, not one. Nine of them render a banner saying "reload before you save, or you may overwrite settings you cannot currently see" and leave Save enabled anyway; two have no load-failure state at all |
| 2 | Two screens write the whole settings blob | **CONFIRMED, exactly two** | `roles/default-permissions/index.tsx` and `billing/cost-centres/index.tsx` were the only two `saveCompanyDefaults` callers with no `only` list |
| 3 | Two legacy redirects point at routes that have moved | **REFUTED** | All 24 absolute redirects, all 6 relative ones and the one billing redirect resolve to a defined route. See §3 for the control |
| 4 | A "Greetings apply" control is inert | **CONFIRMED** | "Give this to everyone" is read by nothing. Traced to two dead ends on 181. See §4 |
| 5 | *(new)* Nine screens warn about the danger and then permit it | **NEW** | Folded into finding 1 — the warning text itself was the strongest evidence the bug was known and unfixed |
| 6 | *(new)* Saving one location's hours after a failed load erases every other location's | **NEW** | `location-management.tsx`. See §1 |

---

## 1. Finding 1 — CONFIRMED. Save stays live after the load failed

### Why it is the same bug as the whole-blob write

`saveCompanyDefaults` takes an `only` list naming the sections a screen edits,
and merges just those into a freshly read record. That protects **every other
screen's** section. It does nothing for the section being saved. So when the
read fails and the form falls back to its built-in defaults, a save writes those
defaults over the screen's own section — and `only` makes the damage *precise*
rather than preventing it.

This is the same shape as the bug that erased people's voicemail greetings, which
`src/lib/person-profile-fields.ts` exists to stop: a save carrying a key whose
value it does not actually know.

### The eleven screens, and what each one would have written

| Screen | Load-failure state before | What one click wrote |
|---|---|---|
| `company-policies.tsx` | banner, Save live | built-in policies over recording consent, retention, prompt language |
| `company-security.tsx` | banner, Save live | built-in security defaults over MFA, IP allowlist, session rules |
| `company-voicemail.tsx` | banner, Save live | built-in voicemail and notify defaults |
| `company-ring-time.tsx` | banner, Save live | the default ring time over the company's |
| `company-messaging.tsx` | banner, Save live | built-in messaging defaults |
| `company-calling-permissions.tsx` | banner, Save live | built-in permissions over which countries the team may phone |
| `company-profile-fields.tsx` | banner, Save live | an empty field list over every defined profile field |
| `company-desk-phones.tsx` | banner, Save live | a **blank handset admin password**, which returns every phone in the company to its factory admin password at its next check-in |
| `company-rules-form.tsx` (Phone rules **and** Greetings) | banner, Save live | `ADD_TEMPLATE_INITIAL` over opening hours, recording rule, display number, and the greetings blob |
| `company-holidays.tsx` | **none at all** | an empty list reads as "you have no holidays"; add one and Save appears, writing a calendar of one over the company's year |
| `location-management.tsx` (site hours) | **none at all** | every location's hours live in one section keyed by site; with the read failed that section is `{}`, so saving one location writes a section holding that location alone |

`company-rules-form.tsx` was the clearest case. Its banner read:

> Company preferences could not be loaded. Anything saved now would replace them,
> so saving is best left until the page loads cleanly.

…above a live Save button. The danger was known, written down for the customer,
and left entirely to the customer to avoid.

### The control for the absence claim

A grep for `isError` inside a `disabled=` expression finds **four** screens that
already do this correctly, which is why the absence in the other eleven is a real
finding and not a blind search:

- `office-policy.tsx:391` and `:605` — `disabled={saving || !isDirty || policiesError || companyError}`
- `billing/cost-centres/index.tsx` — replaces the whole body with an honest card on error
- `company-emergency-address.tsx:406` — same, the form is not rendered at all
- `people/authentication.tsx:134` — `if (isError) return <p>Could not load the company settings…`

`company-logo.tsx` was checked and is **not** a hazard: it has no form hydrated
from the record, so there is no stale value a failed load could save back.

### What was built

**`src/lib/company-settings-save.ts`** — pure, no React, no I/O, two functions:

- `companySaveGate({ loading, loadFailed, saving, dirty })` → `{ canSave, disabled, reason }`.
  A failed load is checked **first**, because it is the only one of the four that
  loses data. `dirty: undefined` means "this screen does not track that" and does
  not block, which is not the same as `dirty: false`.
- `buildCompanySectionSave({ loaded, loadFailed, only, values, greetings })` →
  `{ ok: true, payload }` or `{ ok: false, reason }`. It **refuses to build a
  payload at all** on a failed load, on an empty `only`, or on a value for a key
  the screen did not declare. There is no payload to send, because a payload that
  exists will eventually be sent by somebody.

**`tests/company-settings-save-test.cjs`** — 38 assertions, added to
`npm run test:core`. Five of them exist purely to prove a save does not delete
what it was not editing: security settings, opening hours and `closed_hour_action`,
the recording rule and its flags, greetings, and the company holiday calendar.

Every one of the eleven screens now refuses to save from a failed load, both at
the button (`disabled`, with the reason in the tooltip) and inside the handler,
so a keyboard submit or a stale closure cannot get past it. `company-holidays`
also has its imperative `save()` handle gated — the page's own save bar calls
that one, and gating only the button would have left the other door open.

The banner copy on all nine screens was corrected in the same change. It now says
saving is switched off and nothing was lost, because that is now true. A banner
that warns about a danger the product has since removed is its own kind of lie.

---

## 2. Finding 2 — CONFIRMED, exactly two

`roles/default-permissions/index.tsx` and `billing/cost-centres/index.tsx` were
the only two `saveCompanyDefaults` callers in `src/` with no `only` list. Both
carried a comment claiming everything else travelled through untouched. Spreading
the loaded settings back is only half of that: without `only`, `saveCompanyDefaults`
writes the **whole blob from the screen's own copy**, so an admin with Holidays
open in one tab and this screen in another had each save silently undo the other.

`default-permissions` was the worse of the two, because it had no error state
either. With the read failed, `stored` was `undefined`, the spread was empty, and
one click sent a company record consisting of a single key — which on the template
store replaces everything the company had saved, and with no `uuid` to save
against would create a **second** row under the reserved "Company Default" name.

Both now build their payload through `buildCompanySectionSave`, which cannot
produce one without an `only` list.

Re-checked after the fix, with a control:

```
whole-blob writers remaining: none
control — the same loop still sees files that DO pass only:
  company-voicemail.tsx, company-emergency-address.tsx, company-ring-time.tsx
```

---

## 3. Finding 3 — REFUTED

Every redirect in `src/router/index.tsx` resolves to a route that exists.

- **24 absolute** `Navigate to="/…"` targets, extracted and checked one by one.
  The two that the recollection most likely referred to — `company-info` and
  `company-info/rules`, at lines 804 and 808 — both land on
  `/admin-settings/company` and `/admin-settings/company/policies`, and `policies`
  is a defined child route.
- **6 relative** ones (`../notifications`, `../profile`, `../preferences`,
  `../greetings`, `../prompts`, `../voicemail`) all have the named sibling.
- **1 billing** redirect, `BILLING_REDIRECTS = [{ from: 'spending', to: 'usage' }]`
  in `billing-sections.ts`; `usage` is both a `BILLING_SECTIONS` path and a
  `BILLING_ELEMENTS` key.

One chain is two hops — `/settings/media/greetings` → `/admin-settings/account/media/greetings`
→ `/admin-settings/phone/media/greetings` — but it resolves, and it is deliberate:
the account-level media paths are themselves kept as redirects because they are in
bookmarks and support articles.

**Control for the absence claim:** `grep -c "path: 'rules'"` returns **0** while
`grep -c "path: 'policies'"` returns **1**. So the grep that found every target
would have found a missing one.

Nothing was changed for this finding.

---

## 4. Finding 4 — CONFIRMED. "Give this to everyone" is read by nothing

**The control.** Company › Greetings, one per recording slot (welcome message,
ringback tone, on-hold music, voicemail), in
`src/pages/admin-settings/templates/user-settings/add-edit-user-settings/greetings/index.tsx`.
It said:

> On, this welcome message recording is copied onto everyone. Off, people keep
> what they have.

It writes `greetings.<slot>.apply`, `.locked` and the legacy `.override`, and
those are saved. Nothing copies the recording onto anyone.

### Where it dies, layer by layer

**The switch — `fs-xml-api` on 181.** `greeting_file_for()` in
`/opt/fs-xml-api-1.2.5/dialplan_service.py` decides which recording plays:

```python
company_block = _first_greeting_block(company_greetings(db_name), slot) if db_name else {}
locked = company_block.get("locked") is True
if extension and not locked:
    ...person's own choice wins...
company_file = _greeting_block_file(company_block)
```

It reads `locked`. It never reads `apply`. The company's recording already plays
for anyone who has not chosen their own, and the person's own wins otherwise —
whatever the switch is set to.

*Control:* the same file **does** read `apply`, at lines 400 and 442, for
`display_number`. So it is not that the flag is unread everywhere in that file;
it is unread **here**.

**The API — `default-api` on 181.** `applyCompanyRules()` is the function that
copies a company value onto a person, and its list of what it will copy is
`APPLY_FIELDS` in `dist/helpers/companyRuleFlags.js`:

```
regional, display_number, business_hours, voicemail, recording,
transcription, ai_call_monitoring
```

Seven settings. No greeting slot. `POLICY_FIELDS` in the same file likewise has
no greeting. And `dist/middlewares/CompanyPolicyLock.js` says so in its own words:

> Only `settings` is checked. `greetings` carries its own `override` flags but the
> website does not lock greetings on the person's page, so neither does this.

*Control:* `recording`, `voicemail` and `display_number` **are** in that list, so
the read is not blind.

**The one reader in this repo.** `setGreetingsData` in
`src/pages/admin-settings/people/update-forwarding/index.tsx` does read
`greetings.<slot>.override`.apply — but from the **user-settings template an admin
picked** for one person on that person's edit form, never from the company record,
and only for the one person being edited. Even at its most generous that is one
person an admin chose, not everyone. There is no bulk propagation:
`company-bulk-settings.tsx` covers settings only, and says of itself that none of
them changes a live call yet.

### What was built

The row now carries `status="coming-soon"` and says what actually happens:

> Saved, but nothing copies it out yet: turning this on does not put the welcome
> message recording onto anybody's own Greetings tab, and it does not change what
> a caller hears. What the company chooses above already plays for anyone who has
> not set their own — that part works today and does not depend on this switch.

The card above it keeps `status="active"`: the four recording slots genuinely do
reach the call, and that half of the screen is honest. Only the row is marked.

The flag is still written. It is stored data another reader may take up later,
and silently dropping it would break a record shape the API also understands.
What changed is only what the screen promises.

**The label carries a note in the source saying it may not be removed until an
Auditor has confirmed a greeting `apply` flag reaches a person**, with the two
file paths on 181 that would have to change first.

### What I could not fix

The far end. Making "Give this to everyone" real means either adding the greeting
slots to `APPLY_FIELDS` in `default-api` — the switch would then still ignore it,
so it would have to mean a propagation write onto each person — or teaching
`greeting_file_for` to treat `apply` as "the company's wins unless the person has
deliberately set their own since". Those are two different products and the choice
is the owner's, not mine. Both are backend changes on 181 and outside this lane.

---

## 5. Also checked, and not a finding

- **`company-emergency-address.tsx`**, **`people/authentication.tsx`**,
  **`office-policy.tsx`**, **`billing/cost-centres/index.tsx`** — all four already
  refused to save from a failed load. They are the control for §1.
- **`company-logo.tsx`** — passes `only`, and has no hydrated form state a failed
  load could write back. Not a hazard.
- **`company-record.tsx`** — passes `only`, and the value saved comes wholly from
  the form rather than from the settings record. The only real exposure was a
  missing `uuid` creating a second "Company Default" row, which
  `saveViaTemplate` already recovers from by re-reading. Gated anyway, for two
  lines, because it is the same class of bug.

---

## 6. State

| Thing | State |
|---|---|
| The audit in §1–§4 | **CLAIMED** — evidence only, no auditor has retested it |
| `src/lib/company-settings-save.ts` and its 38 tests | **TESTED** |
| The sixteen screen changes | **TESTED** (they compile and build; no screen was opened in a browser) |
| Merge | not requested |
| Deploy | **not done, and not to be done without the owner's explicit approval** |

### The three exit codes

Measured against the **committed tree** (`34209c6`), extracted clean into a
scratch directory with its own writable output directory — not against the
shared working tree, for the reason in §7.

| Command | Exit | Note |
|---|---|---|
| `npm run test:core` | **0** | 38 new assertions plus the existing gate — with the caveat below |
| `npx tsc -b` | **0** | |
| `npx vite build` | **0** | 5796 modules, 49s |

**The caveat on `test:core`, reported rather than smoothed over.** Run against
`34209c6` exactly as committed, `test:core` exits **1**:

```
x [ERROR] No matching export in "src/lib/billing-money.ts" for import "CURRENCY_SYMBOL"
x [ERROR] No matching export in "src/lib/billing-money.ts" for import "MONEY_LOCALE"
    src/lib/pricing-cards.ts:1
```

That failure is not this change and not these files. **Control:** the same
command, run the same way against the base commit `13041cb` with none of this
work present, fails with the **identical two errors**. The gate is green in the
shared tree only because another agent holds an uncommitted edit to
`src/lib/billing-money.ts` there. Overlaying that one file onto the committed
tree gives **0**, and that is the run in the table.

The honest reading: *this change does not break the gate, and the gate is
already broken in the committed line of descent by something else.* Somebody
should commit `billing-money.ts`.

Verified separately, so the claim about these tests leans on none of the above:
`src/lib/company-settings-save.ts` compiled on its own, with
`tests/company-settings-save-test.cjs` run against it, gives **38 passed, 0
failed**, exit **0**.

**A fourth exit code, and why it is not in the table.** `npx vite build` in the
shared working tree exits **1**:

```
EACCES: permission denied, rmdir '/home/ucaas/mycountrymobile-web/dist/assets'
```

It transforms all 5796 modules and fails only when emptying its output
directory. `dist/` is owned by root from a build on 19 September, before this
session — the same class of problem as the root-owned `.git/objects` that makes
`scripts/git-commit-nonroot.sh` necessary. Pre-existing, and nothing to do with
this change.

### What has NOT been proven

- **No screen was opened in a browser.** Every claim above is from source, from
  the two files on 181, and from the type checker and bundler. Whether the gated
  buttons look right, and whether the tooltip is readable, is unproven.
- **No load failure was simulated against a live server.** The gate is proven by
  unit test on the decision, not by watching a 500 arrive.
- **The greeting `apply` finding is proven by reading the running code**, not by
  placing a call. A call would be the stronger proof and belongs to the Auditor.

### For the Auditor — the retest

1. With the network throttled or `/api/company-settings` blocked, open each of
   the eleven screens in §1. Save must be disabled, the banner must say so, and
   the tooltip must give the reason. **Control:** with the network restored, the
   same button must save normally.
2. Open two tabs on different company sections, save one, then save the other.
   Neither must undo the other. **Control:** confirm both values afterwards.
3. Turn "Give this to everyone" on for a greeting slot, save, and then check a
   person's own Greetings tab. It must be unchanged — and the row must say so
   before the test is run.
4. Confirm §4 independently on 181: `APPLY_FIELDS` in
   `dist/helpers/companyRuleFlags.js` and `greeting_file_for()` in
   `dialplan_service.py`. **Control:** the same read must find `recording` in
   `APPLY_FIELDS` and `apply` being read for `display_number`.

---

## 7. A hazard worth recording: the working tree is shared

Partway through this session another agent ran `git checkout` in
`/home/ucaas/mycountrymobile-web`, moving it to `fix/role-alias-tier-reversal`.
**Every uncommitted edit in this build would have been lost** had it not already
been committed and pushed.

Two things followed, and both deserve attention:

1. **The push saved the work.** `34209c6` was committed and pushed to
   `origin/build/company-rules-save-guard-20260920` before the checkout. The
   working agreement's "push early, backup comes BEFORE testing" is not a
   formality; it was the difference here.

2. **It very nearly produced a false pass.** Immediately after the checkout,
   `npm run test:core` and `npx tsc -b` in the shared tree both returned **0** —
   against a tree that no longer held a single line of this change. Two green
   exit codes proving nothing whatever. Everything in §6 was then re-measured
   against an extraction of the real commit, which is also what surfaced the
   `billing-money.ts` problem.

**Recommendation:** agents working this repo in parallel should use
`git worktree` rather than sharing one checkout, or at minimum should not
`git checkout` a tree they did not dirty. Nothing about the repo's setup was
changed here — that is a decision for the owner and the lead, not for me.

## 8. One lane note

`src/pages/admin-settings/roles/default-permissions/index.tsx` is edited here.
It is not `src/lib/role-*.ts` or `tests/*role*`, which were explicitly another
agent's, and it was changed only where it writes to the **company settings
record** — the save call, the query's error flag, and the two Save buttons. None
of its role logic was touched. It is flagged because the file sits next to
another builder's lane and a rebase may be wanted.
