# Definition-of-done sheet — the thirteen screens × the six gates

**21 September 2026.** Part 6.3 of `docs/BUILD-PLAN-COMPANY-PEOPLE-ACCOUNT-2026-09-21.md`:
one row per screen, six columns, **and every cell blank until somebody can name
what proved it and on which machine.**

**Almost every cell below is blank. That is the finding, not a gap in the
paperwork.** A blank means nobody has proved it yet. It does not mean the work
does not exist — twenty-eight branches say otherwise — it means nothing has been
carried through gate 4, and the thing this sheet is for is to stop a green test
suite being mistaken for a finished screen.

## The six gates (Part 0.1 of the build plan)

| # | Gate | Who may fill it | What counts |
|---|---|---|---|
| 1 | Built | Builder | On a named branch, pushed |
| 2 | Tested | Builder | `npm run test:core` green **and** `tsc -b --force` green |
| 3 | Reviewed | Reviewer | A second person read the diff, commit by commit |
| 4 | Confirmed | Auditor | Retested independently against the real system, **with a control** |
| 5 | Deployed | Release | Installed, running process proven newer than the file |
| 6 | Live verified | Auditor | Proven through the real website or a real phone call |

**A builder may never write in columns 3, 4 or 6.** I am the builder of the
guard-rail lane; everything I have written below is in columns 1 and 2 and is
marked with the branch and the host it was run on.

## One correction before the table

The build plan lists the thirteen screens by short URL — `/company`, `/people`,
`/account/greetings` and so on. **None of those addresses exists.** Every one of
them lives under `/admin-settings/`, read from `src/router/index.tsx` on
`build/ci-and-browser-tests-20260921` (line numbers below). Typing the short
form gets you the dashboard or the sign-in page. Both are given so that an
auditor typing an address gets to the screen.

---

## The sheet

Key: **blank** = not proved · `—` = not applicable · a filled cell names its
evidence and its host.

Every cell in columns 3–6 is blank. **215** is this build machine
(`/home/ucaas/mycountrymobile-web`). **181** is `ssh mcm-api-new`
(104.194.8.181), the live API, switch and databases — nothing in this lane
touched it.

### Company

| # | Screen | Real address (`src/router/index.tsx`) | 1 Built | 2 Tested | 3 Reviewed | 4 Confirmed | 5 Deployed | 6 Live verified |
|---|---|---|---|---|---|---|---|---|
| 1 | Company | `/admin-settings/company` (:654) | | | | | | |
| 2 | Phone rules | `/admin-settings/company/phone-rules` (:737) | | Browser journey 4 saves section `greetings` through this screen's form. Mocked API, `vite preview` on **215**. `npm run test:e2e` exit 0 | | | | |
| 3 | Voicemail PIN rollout | `/admin-settings/company/voicemail-pin-rollout` (:711) | | | | | | |

### People

| # | Screen | Real address | 1 Built | 2 Tested | 3 Reviewed | 4 Confirmed | 5 Deployed | 6 Live verified |
|---|---|---|---|---|---|---|---|---|
| 4 | People | `/admin-settings/people` (:1043) | | Browser journey 2: adds a person, `POST /api/user/add-member` carries the typed fields; and the server refusal is shown. Mocked, **215** | | | | |
| 5 | Roles | `/admin-settings/roles` (:1075) | | Browser journey 3: `POST /api/user/assign-role-bulk-users` carries the chosen role and person; a 403 from the server is shown and the dialog stays open. Mocked, **215** | | | | |
| 6 | Admin scope | `/admin-settings/admin-scope` (:1098) | | | | | | |
| 7 | Authentication | `/admin-settings/authentication` (:1110) | | | | | | |

### My Account

| # | Screen | Real address | 1 Built | 2 Tested | 3 Reviewed | 4 Confirmed | 5 Deployed | 6 Live verified |
|---|---|---|---|---|---|---|---|---|
| 8 | Profile | `/admin-settings/account/profile` (:844) | | | | | | |
| 9 | Preferences | `/admin-settings/account/preferences` (:845) | | | | | | |
| 10 | My phone | `/admin-settings/account/phone` (:846) | | | | | | |
| 11 | Notifications | `/admin-settings/account/notifications` (:847) | | | | | | |
| 12 | Greetings | `/admin-settings/account/greetings` (:869) | | Browser journey 5 saves `key: "greetings"` through `POST /api/update-user-setting`, and journey 4 proves a company lock disables the control and says why, **with a control run that proves it is editable when unlocked**. Mocked, **215** | | | | |
| 13 | Security & Privacy | `/admin-settings/account/security` (:917) | | | | | | |

### And the one journey that is not a screen

| Journey | 1 Built | 2 Tested | 3 Reviewed | 4 Confirmed | 5 Deployed | 6 Live verified |
|---|---|---|---|---|---|---|
| Sign in (password + login OTP) and sign out | | Browser journey 1 and 6: the OTP step appears, a right code creates a session, a wrong code does not, sign-out posts `/api/logout` and clears the token, and a signed-out browser cannot reach a screen by address. Mocked, **215** | | | | |

---

## Why column 2 is not a tick either

The cells above say what was proved and against what. **All of it is against a
mocked API on 215.** A mocked test proves the screen sends the right thing and
reacts to a refusal; it proves nothing about whether the server refuses, or
whether the switch reads the setting. That is gates 4 and 6, and they are the
auditor's.

The two guard-rail items in this lane carry their own evidence and are not
screens, so they have no row above:

| Item | Evidence | Host |
|---|---|---|
| S0-6 — every patch script dry-runs with no flag | `node tests/patch-script-defaults-test.cjs` exit 0 over all 62, with a known-bad control fixture that must be flagged; `node tests/patch-guard-test.cjs` exit 0, 11 assertions; `bash -n` clean on all 62 | 215 |
| S0-8 — deploy only through the lock | `node tests/deploy-guard-test.cjs` exit 0: four refusals with rsync stubbed and proven not to have run, `--allow-branch` as the control, the wrapper proven to export the marker, and a second simultaneous deploy refused with exit 9 | 215 |

Neither has been run against a live host, and no deploy was performed.

## What fills a cell

- **Column 3** — the reviewer names the commits they read. Four on this branch:
  `da36dcd6`, `5af80f91`, `fe68e956`, `60a7c777`, `7c9cb4b1`.
- **Column 4** — the auditor retests from the real files and the real system and
  names the control they used. A zero with no control does not fill this cell.
- **Column 5** — the deployer names the host, the commit, and shows the running
  process is newer than the file.
- **Column 6** — the auditor signs in on the real site, does the thing, and says
  what they saw. For these thirteen screens the single most valuable one is
  **making a refusal actually fire**: have somebody without the role try the
  change and be refused *by the server*, not merely shown fewer buttons. The
  build plan says no refusal has ever been exercised live on this platform.
  Journeys 2, 3 and 5 each have a refusal test that can be repeated by hand.
