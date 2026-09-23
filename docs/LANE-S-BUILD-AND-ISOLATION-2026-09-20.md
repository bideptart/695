# Lane S — a safe non-root frontend build, and section isolation on the account pages

**Status: TESTED.** Nothing here is deployed, nothing is merged, and nothing is
CONFIRMED. A second party marks CONFIRMED, from these files, these commits and
these tests.

| | |
|---|---|
| Repository | `bideptart/mycountrymobile-web` (`origin`) |
| Branch | `build/lane-s-build-and-isolation-20260920` |
| **Base commit** | `321318b` — the tip of `build/lane-n-auth-and-account-20260920` |
| **Feature commit 1** | `5ecb21d7` — the build guard |
| **Feature commit 2** | `28cef361` — section isolation |
| Docs commit | this file, separate |
| Pushed to | `origin`, all three |
| Evidence host (source, build) | **134.119.214.215** ("215"), as uid 1001 `ucaas` |
| Evidence host (data shapes) | **104.194.8.181** ("181"), schema `mycountrymobile_db`, read-only |

Lane N's files were **not** modified. `git diff 321318b -- src/pages/settings`
is empty.

---

## In plain words

Two separate problems, both about something failing without saying so.

**One.** When we build the website, it needs to be told the address of the
server it talks to. That address lives in a folder only the `root` user can
open. If anybody else builds the website, the build still works, still says
"done", and produces a website with no address in it. Every button on it then
fails. Nothing warns you. The fix is two parts: a small change so the address
can live somewhere an ordinary user can read, and — more importantly — the build
now **stops and shouts** if it ends up with no address. The second part matters
more, because it catches this happening again in a way nobody has thought of yet.

**Two.** A person's settings are all kept together in one box. When a screen
saves, it replaces the whole box. So a screen that only knows about two things
in that box throws the rest away — including somebody's voicemail PIN or their
holiday dates. We measured the box: it holds **fourteen** different things, not
six as we thought. There is now a checker that compares what was in the box with
what is about to be put back, and refuses the save if anything went missing.

---

# JOB 1 — the build

## 1.1 The defect, measured on 215

`vite.config.ts` loaded the app's settings from `/etc/mycountrymobile-web`,
which is `drwx------ root root`.

Measured on 215 as uid 1001 `ucaas`, 20 September 2026, calling **Vite 6.4.3's
own `loadEnv`** — not a grep of a bundle, but the exact function the build uses:

| | Directory | `VITE_` variables returned | Error raised |
|---|---|---|---|
| **SUBJECT** | `/etc/mycountrymobile-web` | **0** | **none** |
| **CONTROL** | a readable directory holding two `VITE_` variables | **2** | none |

The control is what makes the zero mean anything. The same call, same mode,
same prefix, against a directory of the same shape, returns two. So the zero is
the permission, not a wrong prefix, a wrong mode or a broken `loadEnv`.

**`loadEnv` swallows the `EACCES` and returns `{}`.** The build then succeeds,
`import.meta.env.VITE_API_BASE_URL` is the empty string, every request goes to a
relative path, and the portal answers 405 to all of them. A plausible-looking
bundle that is silently wrong.

Also confirmed on 215: `/home/mycountrymobile-web/dist` is not readable by
`ucaas` either, so nothing in this design writes there.

## 1.2 What the build actually needs — established without reading the file

The env directory was **not read and its contents are not printed anywhere in
this branch.** What the build needs was established from the code instead.

`grep -rhoE "(import\.meta\.env|getEnv\(\))\??\.\s*VITE_[A-Z0-9_]+" src/ vite.config.ts`
returns **19 distinct variables**:

```
VITE_API_BASE_URL (57 reads)   VITE_APP_SLUG (6)          VITE_AI_SOCKET_URL (3)
VITE_AGENTIC_API_URL (3)       VITE_GOOGLE_CLIENT_ID (3)  VITE_AI_URL (2)
VITE_APP_ENV (2)               VITE_COPILOT_BACKEND_ENABLED (2)
VITE_NOTIFICATION_SOCKET_URL (2)  VITE_WHITEBOARD_BASE_URL (2)
VITE_APP_DOMAIN (1)            VITE_HUBSPOT_CLIENT_ID (1) VITE_HUBSPOT_REDIRECT_URL (1)
VITE_HUBSPOT_SCOPE (1)         VITE_JITSI_DOMAIN (1)      VITE_PAYPAL_CLIENT_ID (1)
VITE_TEMPLATE_BASE_URL (1)     VITE_TEXT_TO_SPEECH_CHAR_LENGTH (1)
VITE_TURNSTILE_SITE_KEY (1)
```

Plus `VITE_CROSS_ORIGIN_ISOLATION`, read from `process.env` for the **dev server
only** — it is not needed by a production build.

**Control on that count.** The obvious grep, `VITE_[A-Z0-9_]+`, also returns
`VITE_RESEND`, `VITE_PENDING`, `VITE_ACCEPT`, `VITE_MEMBER`, `VITE_INSPECT`,
`VITE_TTL_HOURS` and `VITE_MIN_PASSWORD_LENGTH`. All seven are the tails of
`INVITE_*` constants — `grep -rhoE "[A-Z]VITE_[A-Z0-9_]+"` returns exactly those
seven and nothing else. Without that control this document would be asking an
administrator to copy seven variables that do not exist.

## 1.3 The design

**The load-bearing fact: anything this build can read is already public.**

Vite only exposes `VITE_`-prefixed variables to client code, and every one it
exposes is inlined into a JavaScript bundle served to every visitor of
`unified.mycountrymobile.com`. A `VITE_` variable is therefore *published*, by
definition. Nothing genuinely secret can be among the things the build needs,
and making those 19 names readable to a build user weakens nothing that is not
already on the public internet.

That is not theoretical here. `getEnv()` in `src/lib/utils.ts` carries the scar:
it used to spread the whole env object into the bundle, which put a WhatsApp
token nothing read in front of every visitor (found 5 Sep 2026). The fix was to
name the keys the app reads — the same list above.

So the design is a **split**, not a relaxation:

| | Holds | Permissions |
|---|---|---|
| `/etc/mycountrymobile-web` | everything else — the Stripe and PayPal secrets, the HubSpot secret, the WhatsApp token, anything not prefixed `VITE_` | **unchanged: `drwx------ root root`** |
| `/etc/mycountrymobile-web/public` | **only** the 19 `VITE_` variables listed above | `drwxr-xr-x root root`, files `0644 root root` |

The public half is writable only by root. A build user can read it and cannot
change it.

`vite.config.ts` now resolves `envDir` to the first candidate the build identity
can actually read:

1. `$MCM_ENV_DIR` — a developer or a pipeline saying where it is
2. `/etc/mycountrymobile-web/public` — the split above
3. `/etc/mycountrymobile-web` — today's directory, unchanged

**Until (2) exists this resolves to (3) and nothing about today's build
changes.** The code side is inert; the administrator's action turns it on.

A deliberate property: once (2) exists, **root and `ucaas` resolve the same
directory**, so the two identities produce the same bundle from the same commit.
Assertions 7.2–7.4 pin that. A design where root read one file and everybody
else read another would be a new way for a build to lie.

### Options rejected, and why

| Option | Rejected because |
|---|---|
| Keep building as root | Withdrawn by the handover register, and correctly. An environment fault is not a reason to escalate every build. It also leaves the silent-failure mode fully in place for the next person who forgets. |
| `setfacl -m u:ucaas:rx /etc/mycountrymobile-web` | Grants the build identity read access to the **real** secrets — Stripe, PayPal, HubSpot, the WhatsApp token — to solve a problem about 19 already-public values. It is the one thing the brief says not to do. |
| `sudo` for the build | Same escalation with more moving parts, and `ucaas` is not in sudoers on 215 anyway. |
| Commit the origins to the repo | Prohibited, and wrong: they differ per environment. |
| Build on a developer machine and copy `dist` up | Loses the link between a commit and what is serving. |

## 1.4 What a server administrator must change, and why

**I changed no permissions and no ownership. Nothing below has been run.** This
is for someone with root on 215.

Why they must do it: the build has to read the address of the API. Today only
root can. Building as root to work around that spreads root across a routine
operation, and hides a failure that is already silent.

```bash
# On 215, as root.

# 1. A directory the build can read, that root alone can write.
install -d -m 0755 -o root -g root /etc/mycountrymobile-web/public

# 2. Copy across ONLY the variables the app reads. Every one of these is
#    already published inside the JavaScript bundle, so this exposes nothing
#    that is not already on the public internet. Do not copy anything else.
grep -hE '^(VITE_API_BASE_URL|VITE_APP_SLUG|VITE_APP_ENV|VITE_APP_DOMAIN|VITE_AI_URL|VITE_AI_SOCKET_URL|VITE_AGENTIC_API_URL|VITE_NOTIFICATION_SOCKET_URL|VITE_TEMPLATE_BASE_URL|VITE_WHITEBOARD_BASE_URL|VITE_COPILOT_BACKEND_ENABLED|VITE_TEXT_TO_SPEECH_CHAR_LENGTH|VITE_JITSI_DOMAIN|VITE_GOOGLE_CLIENT_ID|VITE_PAYPAL_CLIENT_ID|VITE_TURNSTILE_SITE_KEY|VITE_HUBSPOT_CLIENT_ID|VITE_HUBSPOT_REDIRECT_URL|VITE_HUBSPOT_SCOPE)=' \
  /etc/mycountrymobile-web/.env > /etc/mycountrymobile-web/public/.env

chmod 0644 /etc/mycountrymobile-web/public/.env
chown root:root /etc/mycountrymobile-web/public/.env

# 3. Prove it, as the build user, WITHOUT printing any value:
sudo -u ucaas sh -c 'cut -d= -f1 /etc/mycountrymobile-web/public/.env'
#    Expect 19 names. If fewer, the source file uses different names and the
#    build guard will say which are missing — it prints names, never values.
```

**Do not** change the permissions on `/etc/mycountrymobile-web` itself. It stays
`drwx------ root root`.

**A second, separate thing to fix:** `/home/mycountrymobile-web/dist` is
root-owned and `EACCES`es for `ucaas`. Nothing in this lane needs it — builds go
to a writable output directory — but whoever owns deployment should decide
whether the deploy step, rather than the build step, is the one that needs root.
That is outside this lane and is not assumed here.

## 1.5 The guard, and its proof

`src/lib/build-env-contract.ts` — pure, no `process`, no filesystem; it is
handed an object and returns a verdict. `vite.config.ts` wraps it in a plugin
with `enforce: 'pre'`, which **throws** on `command === 'build'` and only warns
on `serve`.

It refuses on: a required variable missing, empty, whitespace-only, an
unreplaced placeholder (`undefined`, `null`, `TODO`, `changeme`, `tbd`, …
matched on the whole trimmed value, never as a substring), or a URL-named
variable that has no scheme or a non-web scheme. A host with no scheme is
singled out because in a browser it resolves against the portal's own origin and
produces exactly the 405.

It reports **zero variables resolved** separately from **one variable missing**,
because they need different instructions: the first is a missing *file*, not a
missing setting.

`VITE_API_BASE_URL` is fatal. The six other origins are announced and do not
stop a normal build — a server never given AI settings should still be able to
build its portal — and `MCM_BUILD_ENV_STRICT=1` promotes them to failures, which
is what a deployment pipeline should set.

**It never prints a value.** Six assertions (9.11–9.16) push a sentinel through
the report, the problem list, the whole serialised report and the warning form,
with a counter-control proving the sentinel really was in the input, and a
further control proving names *do* still appear so the report is not simply
blank.

### Proof, end to end, on 215 as `ucaas`

**The failure fires.** A real `vite build`, no `MCM_ENV_DIR`, so `envDir`
resolves to the root-only directory:

```
error during build:
Error:

BUILD STOPPED: the build environment is completely empty.

Not one VITE_ variable resolved from /etc/mycountrymobile-web.
That is not a missing setting, it is a missing FILE — the env directory was
not readable by the user running this build, or is not where the config says.

Vite does not raise an error for this. It returns nothing and carries on, so
the build would have succeeded and produced a bundle with no API origin in
it. Every API call from that bundle answers 405. That build must not ship.
...
EXIT=1
```

It fails during config resolution, before any module is transformed.

**The control: the same build, as the same non-root user, with a readable env
directory, succeeds and the origin lands in the bundle.**

```
MCM_ENV_DIR=<scratch dir> vite build --outDir <scratch>/buildB --emptyOutDir
mcm-build-env-guard: 2 VITE_ variable(s) resolved from <scratch dir>; required origins present.
✓ built in 52.44s      EXIT=0
```

| Search over the resulting bundle | Files |
|---|---|
| **SUBJECT** the API origin that was in the env file | **1** |
| **CONTROL** `Recording` — a string known to be in the app | **46** |
| **NEGATIVE CONTROL** an invented marker | **0** |

The live bundle carries the real origin in **1** file, and the register's
control found `Recording` in 45. Same shape, same counts.

**This is the finding that matters: a non-root build is not the problem. A
non-root build with no readable environment was. Root was never required.**

### Tests

`tests/build-env-contract-test.cjs` — **93 assertions**, nine categories:
happy path · missing and empty · malformed and placeholder · shape and type
surprises · boundary · idempotency · **stale and concurrent** · **failure and
recovery** · **controls**.

The stale/concurrent group is about the directory choice, which is made once at
config time while two builds may be running as different identities: root and
`ucaas` must pick the same directory (7.2–7.4), an explicit override must beat
both (7.5), an unreadable directory must give the same answer twice (7.6–7.7),
and a half-migrated public directory must fail rather than ship (7.8–7.9).

---

# JOB 2 — section isolation

## 2.1 The blast radius, re-measured on 181

The brief said the `settings` blob holds six keys. Read from 181,
`mycountrymobile_db`, 4,185 user rows, 20 September 2026, it holds **fourteen**:

| Key | Rows | Key | Rows |
|---|---|---|---|
| `role` | 4,165 | `ai_call_monitoring` | 50 |
| `group` | 4,165 | `transcription` | 45 |
| `recording` | 4,165 | `international_calling` | **11** |
| `voicemail_pin` | 4,165 | `away` | 1 |
| `display_number` | 4,165 | `ringtone` | 1 |
| `operational_hours` | 4,165 | `vm_setting` | 1 |
| | | `profile_fields` | 1 |
| | | `scim_external_id` | 1 |

**The eight rare ones are the finding.** They are invisible to anyone writing a
screen from the six they can see, and they include `international_calling` —
the only per-person key the switch itself reads — and `scim_external_id`, how a
provisioned person is matched to their directory entry.

So **nothing in this lane is allowlisted.** The rule is: whatever was on the
record and is not this screen's business must come back unchanged, whatever it
is called. A key invented next month is protected the day it is invented.

Also measured, same host and date:

- `users` has **42 columns**. Of the six that carry erasable data: `site_uuid`
  set on 4,182 rows, `greetings` 4,185, `call_forwarding` 4,167, `settings`
  4,166, `caller_id` **39**, `profile` **5**. The last two are on the list
  *because* they are rare — a bug that clears 39 people's caller ID is invisible
  in aggregate and total for those 39.
- `call_forwarding` holds 6 keys: `forward_calls` / `incoming_calls` /
  `outgoing_calls` 4,167, `dnd` 4,152, `busy_action` 38, **`status` 32**.
- `greetings` holds 6: `ring_tone` / `voicemail` 4,185, `hold` / `welcome`
  4,162, `on_hold_music` / `welcome_greeting` **23** — confirming Lane N's
  finding independently.
- `notification_settings` is still **nested on 4,175 rows** and flat on **10**.

## 2.2 The per-page table

`owns` is the list of top-level keys the page is entitled to change, taken from
each page's own form, not decided here. "Provably cannot erase" means: the
page's **real** payload builder was run against a fixture carrying every key
measured above, and `checkSectionIsolation` reported an empty `erased` list —
with a control that removes one key from that same builder's output and confirms
the check fires.

| # | URL | Writes | Owns | Provably cannot erase | Tests |
|---|---|---|---|---|---|
| 1 | `/account/profile` | the **whole row**, `POST /api/user/update` | `profile`, plus the three name fields the form always carries | `site_uuid`, `caller_id`, `settings` (all 14 keys, PIN included), `greetings`, `call_forwarding` | P1.1–P1.15 |
| 2 | `/account/preferences` | column `settings` | `ai_call_monitoring`, `display_number`, `group`, `operational_hours`, `recording`, `role`, `transcription`, `voicemail_pin` | `international_calling`, `away`, `ringtone`, `vm_setting`, `profile_fields`, `scim_external_id` | P2.1–P2.14 |
| 2b | `/account/preferences` → Set PIN | column `settings` | `voicemail_pin` only | the other **13** keys | P2.8–P2.10 |
| 3 | `/account/phone` | column `call_forwarding` | `forward_calls`, `incoming_calls`, `outgoing_calls`, `busy_action`, `dnd` | **`status`** — the person's presence | P3.1–P3.6 |
| 4 | `/account/notifications` | column `notification_settings` | `voicemail`, `missed`, `sms`, `forgot_password` | any key stored beside them | P4.1–P4.11 |
| 5 | `/account/greetings` | column `greetings` | all six slots | any seventh slot added later | P5.1–P5.7 |
| 6 | `/account/security` | **nothing on the person's record** | — | everything: it cannot erase anything | P6.1–P6.4 |
| 7 | `/admin-settings/authentication` | the **company template**, `only: ['company_security']` | `company_security` | `company_holidays`, `company_policy`, `company_profile_fields`, `cost_centres` | P7.1–P7.5 |

Notes on three rows:

- **Row 3, `dnd`.** It *is* owned: the screen carries the Do Not Disturb switch
  and writes `dnd: callRules?.doNotDisturb === true`. `status` is the key it must
  not touch, and posting it was a real bug — it moved the person's queue rows to
  On Break whenever the stored status was not `online`, so saving a ring time
  could log an agent out of their queues.
- **Row 6.** `/account/security`'s two actions are signing other sessions out and
  revoking a trusted device, each its own endpoint on its own table. Verified by
  absence, with a control of the same shape: six of the seven pages do declare a
  write (P6.4), so "writes nothing" is a fact about this page, not an empty
  contract.
- **Row 7.** Not the person's record at all. `saveCompanyDefaults` with `only`
  re-reads the record and replaces just the named key — which is the stale-save
  protection a person's record has nowhere to do. See 2.4.

## 2.3 What was found unsafe, and what was done

**`/account/notifications` was the one page that built its request body from
form state alone** —

```js
value: { ...formattedData, forgot_password: {…} }
```

Every other screen lays its edits over the record it loaded. Whether anything
else in that column survived depended on react-hook-form handing back keys
nobody registered: true today, undocumented, and not something a person's alert
settings should rest on.

`src/lib/notification-settings-payload.ts` fixes it by construction — stored
column first, form laid over it, forced entries last, written flat (which is the
nested→flat migration Lane N intends, and which is safe: on all 4,175 nested
rows the wrapper is the only top-level key, so nothing rides alongside it).
Assertion **P4.9** is the counter-proof: run the old form-only body against the
same fixture and the neighbouring key *is* erased.

**This module is NOT wired to the screen.** Lane N's files are frozen for
independent review, and editing them would invalidate that review. Screen edits
I had begun were reverted before any commit; `git diff 321318b -- src/pages/settings`
is empty. It is covered by `test:core`, which compiles it directly from source —
but, exactly as with Lane B, **a green `vite build` proves nothing about it**,
because nothing imports it and Vite tree-shakes it out.

### Integration instructions, for whoever unfreezes Lane N

Five edits. Each is additive; none changes an existing builder.

**`src/pages/settings/notification/index.tsx`** — replace the inline `value:`
object in `onSubmit` with:

```ts
const value = buildNotificationSettingsPayload({
  storedColumn: userInfoData?.notification_settings,
  form: formattedData,
});
const built = buildAccountColumnSave({ loaded: userInfoData, loadFailed, column: 'notification_settings', value });
if (!built.ok) { handleAlert({ text: built.reason, type: 'error' }); return; }
const isolation = checkSectionIsolation({
  stored: readNotificationSettings(userInfoData?.notification_settings),
  next: value,
  owns: ACCOUNT_PAGES.notifications.owns,
});
if (!isolation.ok) { handleAlert({ text: isolation.reason as string, type: 'error' }); return; }
mutate(built.payload);
```

**The other four** each hoist the value they already build into a `const` and
add the same three-line check after `buildAccountColumnSave`, before the mutate:

| File | `stored` | `next` | `owns` |
|---|---|---|---|
| `settings/general/index.tsx` (`onSubmit`) | `parseSettings(userInfoData?.settings)` | the `buildPreferencesPayload` result | `ACCOUNT_PAGES.preferences.owns` |
| `settings/general/index.tsx` (`saveVoicemailPin`) | same | the value it builds | `['voicemail_pin']` |
| `settings/phone/index.tsx` | `userDetails?.call_forwarding` | the `mergeCallForwarding` result | `ACCOUNT_PAGES.phone.owns` |
| `settings/greetings/index.tsx` | `userInfoData?.greetings` | `greetingsRequest` | `ACCOUNT_PAGES.greetings.owns` |

**`settings/basic-info/index.tsx`** uses `checkRecordIsolation` instead, with
`{ loaded: userInfoData, payload: legacyPayload, owns: ACCOUNT_PAGES.profile.owns }`,
placed after `buildProfileUpdatePayload` and before the mutations.

These are safe today — every page's builder already passes the check, which is
what the 161 assertions say. The value of wiring them is the day one stops.

## 2.4 The stale save — the part nothing else catches

A person opens Preferences. While the page sits there, they set a voicemail PIN
on their handset, or an admin switches on their international calling, or a
second tab saves. Every payload builder on these screens starts from
`{ ...storedSettings }` — **the record as it was minutes ago** — so pressing Save
writes the stale copy of every key back over the new one.

Nothing is deleted, so no erasure check fires, and the person's change has
silently gone.

The company record already solves this: `saveCompanyDefaults` takes an `only`
list, re-reads the record and replaces just those keys
(`saveViaTemplate`, `src/lib/company-defaults.ts`). A person's record has
nowhere to do it, because `POST /api/update-user-setting` takes a whole column
and nothing else — so the re-read has to happen on this side.

`rebaseOwnedKeys(fresh, proposed, owns)` is that: everything from the freshly
re-read record, except the keys this screen owns, which come from what the
person just edited.

- **7.5** without it, the admin's change is rolled back — shown with the real
  `buildPreferencesPayload`.
- **7.6–7.8** with it, the admin's change survives, the person's own edit still
  lands, and nothing is erased.
- **7.9–7.10** two tabs on the same column, neither undoing the other.
- **7.11–7.12** a key the screen owns but did not send is kept from the fresh
  record, never deleted. "I own this and said nothing about it" is not "delete
  it", and that distinction is the whole bug.
- **7.16–7.18** the same on `call_forwarding` (presence) and `greetings`.
- **7.19** rebasing twice equals rebasing once, so a retry cannot compound.
- **7.20** pins `rebaseOwnedKeys` as equivalent to `saveCompanyDefaults`'s
  `only`, so the two halves of the platform cannot drift.

**`rebaseOwnedKeys` needs a re-read to rebase onto, and no account screen does
one today.** The module is ready and tested; making the screens re-read before
sending is a Lane N change and is listed above as work not done. Until then the
stale-save fault is **OPEN**, described and measured but not closed.

## 2.5 One honest finding, pinned rather than hidden

`removeOverride`, inside `buildPreferencesPayload`, strips `override`, `apply`
and `locked` recursively from **every** key it passes — including keys
Preferences does not own.

Measured on 181: **0** of 4,165 records carry `recording.locked`,
`recording.apply` or `recording.override`. Controls of the same shape, same
query: `recording.automatic` on **4,164** and `voicemail_pin.value` on **4,165**,
so the query does find keys that are there.

So the behaviour is real and currently touches nothing. Assertions **P2.11–P2.14**
pin it: reported as `altered`, explicitly **not** treated as a failure, with the
key's own contents asserted to survive. The day a company rule starts writing one
of those flags onto a person, that test says so instead of the edit happening
quietly. I did not change `removeOverride` — it is Lane N/A's file and the change
is not obviously correct.

## 2.6 Tests

`tests/account-section-isolation-test.cjs` — **161 assertions**. Same nine
categories, plus one labelled section per URL.

They run the pages' **real** builders, imported and executed:
`buildPreferencesPayload`, `buildPersonalGreetingsPayload`, `mergeCallForwarding`,
`buildProfileUpdatePayload`. A test against a re-implementation would prove only
that the re-implementation is safe. Three of those live beside their screen
rather than in `src/lib`, so `scripts/test-core-regressions.mjs` gained a second
compile loop that takes an explicit entry path plus two flags —
`tests/browser-globals-stub.js` (the `Audio` and `window` that `@/lib/utils`
touches at import time) and an empty `import.meta.env` (undefined in a CommonJS
bundle, and read by `getEnv()` the moment `utils` loads). **Neither flag is
applied to the existing list**, so nothing already passing changes shape.

### Mutation test — proving the tests can go red

A gate that cannot fail proves nothing, so it was made to fail. Disabling the
erasure branch in `checkSectionIsolation`
(`if (had && !has)` → `if (false && had && !has)`) and re-running `test:core`:

```
FAIL P4.9 CONTROL the form-only body this replaced DOES erase it
FAIL 2.1 an omitted unowned key is erasure
FAIL 2.2 null is erasure
FAIL 2.3 an empty string is erasure
FAIL 2.4 an empty object is erasure
FAIL 2.5 an empty array is erasure
GATE_EXIT=1
```

Six red, then the file threw at 2.6 — which asserts on `report.reason`, and
`reason` was `null` because nothing was erased. The gate exited **1**. The
module was restored from a backup taken in the same operation and the gate
returned to 161/0.

---

## Gates — run each alone, no pipe, to a writable log

| Gate | Command | Exit | Log |
|---|---|---|---|
| `test:core` | `node scripts/test-core-regressions.mjs` | **0** | `gate-testcore.log` |
| TypeScript | `node_modules/.bin/tsc -b` | **0** | `gate-tsc.log` |
| Vite build | `vite build --outDir <scratch>/buildC --emptyOutDir`, as `ucaas`, `MCM_ENV_DIR` set | **0** | `gate-vite.log` |
| ESLint (targeted) | the four source files touched | **0** | `gate-eslint.log` |

`test:core` totals: `person-profile-fields` 32 · `company-settings-save` 38 ·
`account-record-save` 66 · `personal-greetings-payload` 40 ·
**`build-env-contract` 93** · **`account-section-isolation` 161** — 0 failed.

`tsc -b` failed once, on my own code: `config.envDir` is `string | false` in
Vite 6 (`false` disables env loading). Fixed by coercing to `undefined`, which
is also correct behaviour — env loading switched off is still an empty
environment and still must not be deployed.

`vite build` was run **as `ucaas` into a writable output directory**. Nothing
was written to `/home/mycountrymobile-web/dist`.

---

## Files changed

**`5ecb21d7` — the build guard**

- `vite.config.ts` — candidate-list `envDir`, and the guard plugin
- `src/lib/build-env-contract.ts` — new, pure
- `tests/build-env-contract-test.cjs` — new, 93 assertions
- `scripts/test-core-regressions.mjs` — wired in

**`28cef361` — section isolation**

- `src/lib/account-section-isolation.ts` — new, pure
- `src/lib/notification-settings-payload.ts` — new, pure, **not wired**
- `tests/account-section-isolation-test.cjs` — new, 161 assertions
- `scripts/test-core-regressions.mjs` — second compile loop, and wired in
- `vite.config.ts` — the `envDir: false` fix

No file under `src/pages/` was changed. No backend file was changed.

---

## Hard limits — what was and was not done

| Limit | Held |
|---|---|
| No deployment, restart, migration, destructive test, real call, billable action | Held. Nothing was deployed or restarted. |
| No permission or ownership change on any server | **Held.** No `chmod`, `chown`, `setfacl` or `install` was run anywhere. Section 1.4 is written for an administrator. |
| Do not read or print the contents of any env file | **Held.** `/etc/mycountrymobile-web` was never read. Its contents are not in this branch. What the build needs was derived from the code. |
| 181 and 215 read-only | Held. 181 was `SELECT` and `information_schema` only; no value from any user row is reproduced here, only key names and counts. |
| No secrets committed | Held. Every fixture origin is `*.example.invalid`. |
| Own branch, pushed early, never force-pushed | Held. Branch pushed empty before any work; three pushes, all fast-forward. |
| `scripts/git-commit-nonroot.sh` | Used for both feature commits and this one. |
| Lane N's files untouched | Held, after a correction — see below. |

**A correction I made mid-lane, recorded because hiding it would be the wrong
kind of tidy.** Before the ownership message arrived I had begun wiring the
isolation check into all five account screens. Those edits were reverted before
any commit was made; `git diff 321318b -- src/pages/settings` returns nothing
and neither feature commit touches `src/pages/`. Lane N's branch is unaffected.

---

## What is still OPEN

1. **The permission split has not been applied.** Until an administrator creates
   `/etc/mycountrymobile-web/public`, a non-root build still resolves nothing —
   but it now **stops** instead of shipping. That is the whole change in
   behaviour today, and it is the more valuable half.
2. **`notification-settings-payload.ts` is not wired to its screen**, so a green
   build says nothing about it. Instructions in 2.3.
3. **The isolation checks are not wired to the five screens.** They are proved
   against those screens' real builders, which is a strong statement about today;
   it is not a runtime guarantee about tomorrow.
4. **The stale-save fault is not closed.** `rebaseOwnedKeys` is built and tested;
   no screen re-reads before sending, so nothing uses it yet.
5. **`removeOverride` still strips rule flags from unowned keys.** Measured
   harmless today (0 of 4,165), pinned by a test, not changed.
6. **`/home/mycountrymobile-web/dist` is still root-owned.** Out of this lane's
   scope; named so it is not forgotten.

**Status: TESTED.** Not CONFIRMED, not MERGED, not DEPLOYED.
