# IVR fixes, 15 Sep 2026 — staged on 104 in /root/patches-staged/ivr-digits

Found during the Phone System audit. Nothing has been applied. Each command below
is one line, safe to re-run, and keeps a dated backup.

---

## 1. Menu key presses are missing from every call report (staged, ready)

**What is wrong.** The switch records which key a caller pressed on every call.
The call-log loader never copies that field across, so the column has been empty
since 9 September. Before that, 7,080 of 8,545 calls carried it.

**Proven, not assumed:**

| Check | Result |
|---|---|
| The field is in the raw call record | yes — one archived record holds `<digits_dialed>4</digits_dialed>` |
| The loader reads it | no — 0 mentions, against 23 for `hangup_cause` as a control |
| Live loader on that record | field absent |
| Patched loader on the same record | returns `4` |
| Patched loader, nothing pressed | returns `none`, matching the 8,545 older rows |
| Merge invariant (the KeyError trap) | 60 real leg-pairs merged, 0 errors, no missing key |
| Merge keeps a real press over "none" | `('4','none') -> '4'`, `('none','*2*3') -> '*2*3'` |
| Applied twice to a copy | second run is a no-op |

**Run it.** No restart: the timer starts a fresh process every 10 seconds.

    cd /root/patches-staged/ivr-digits && python3 patch_digits_dialed.py && sleep 25 && journalctl -u cdr-ingest.service --since "1 min ago" --no-pager | grep -iE "traceback|error" | tail -5; echo "--- expect no errors above"

**Then recover the history.** The raw records go back to 29 August, so the blind
period can be filled in. It writes only where the column is empty and touches no
other column. Dry run first:

    cd /root/patches-staged/ivr-digits && python3 backfill_digits_dialed.py | tail -6

Dry run today says: 5,342 records read, **4,834 rows would be filled**, 0 already
had a value. Of those, about 54 are real key presses (`3`, `6`, `*2`, `1`, `4`,
`9999`, …) and the rest correctly record that nothing was pressed. To write:

    cd /root/patches-staged/ivr-digits && python3 backfill_digits_dialed.py --apply | tail -6

---

## 2. Three menus have a key that DROPS the caller (needs your decision)

**What is wrong.** A menu key pointing at an AI agent is refused by the router,
which returns "not found" and the call fails. The menu screen no longer offers
this option, so it cannot be re-created, but three saved menus still carry one.

| Company database | Menu | Extension |
|---|---|---|
| mcm_1785223442786 | IVR Dailpad List (English) | 8021 |
| mcm_1785223442786 | IVER Dailpad List (Hindi) | 7795 |
| mcm_1785312032037 | IVR SALEs | 5489 — key 6, labelled "NEW Agent" |

**Why I have not fixed it.** Re-pointing the key means choosing where those
callers should go instead — a queue, a person, voicemail. That is your call, not
mine. Open each menu in the portal and change that one key.

To see them first:

    mysql -N -e "select name, extension, ivr_option from ivrs where ivr_option like '%callback%'" mcm_1785223442786

---

## 3. "Play an Announcement" ends the call (router change, not staged)

A key set to play a recording plays it and then hangs up. It does not return the
caller to the menu, which is what established systems do. This is the most-used
key action on the platform, with 9 keys across the estate.

Worth deciding whether you want the caller returned to the menu. If yes, it is a
small router change and I will build it.

---

## 4. Five junk menus in one company's list (cosmetic)

`mcm_1785148080251` carries five penetration-test leftovers from 7 August, named
`' OR '1'='1`, `<script>alert(1)</script>`, `{{7*6}}`, `Security QA IVR` and
`Test IVR`. They have no keys and no number, so they route nothing, but they sit
in that customer's menu list. Delete them when convenient.

---

## Rollback

The patch writes `/opt/cdr-ingest.py.bak-digits-<timestamp>` beside the file.
To undo: copy that backup back over `/opt/cdr-ingest.py`. No restart needed.

The backfill only ever fills an empty column, so it has nothing to undo; re-running
it is harmless.

## Note for whoever patches the router next

The dial-by-name patch staged in `/root/patches-staged/phone/dial-by-name/` also
edits `build_transfer_dialplan`, in the directory branch before the PHONE refusal.
It is not applied yet (marker count 0 in the live file). Nothing here touches that
function, so order does not matter today.

---

## 5. Announcement key can return the caller to the menu — BUILT, one command to install

**What it does.** An announcement key has always ended the call, because it
renders as a transfer and a transfer leaves the menu behind. Both endings are
legitimate: a closing message should end the call, an opening-hours message
should let the caller choose again. So it is now a per-key switch on the menu
screen, reading "Then end the call" or "Then back to the menu".

**Default is unchanged.** The flag is absent on every key saved until now, so no
existing menu behaves differently.

**Proven before staging:**

| Check | Result |
|---|---|
| Source reproduces the running binary | yes — all 9 key templates identical between my build of the untouched source and the live binary |
| Difference between my before and after builds | only 3 additions: the new action, the flag name, one warning message |
| All 9 existing key templates after the change | present and unchanged |
| calltype.go, where all other key behaviour lives | untouched |
| Website type-check | clean |

**Install it.** The script takes its own before/after snapshot of a real menu and
**rolls itself back automatically** if the rendered menu changes when it should
not. It restarts `fs-configuration-manager`, which serves menu lookups only —
not the call router.

ssh mcm-new "ssh root@104.194.8.181 '/root/patches-staged/ivr-announcement/install.sh'"

Expect: `PASS: the rendered menu is byte-identical. No existing menu changed.`

**Rollback** if ever needed: the script leaves
`/opt/fs-configuration-manager/fs-configuration-manager.bak-announcement-<stamp>`.
Copy it back and restart the service.

**The screen half is written but not deployed.** The toggle appears on an
announcement key and is in the working tree, waiting for the next site build.
Deploying it before the renderer would be dishonest — the switch would save a
setting nothing acts on — so install the renderer first.

Source commit: `fs-configuration-api` 4acc58d on 215.
