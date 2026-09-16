# IVR work, 15 Sep 2026 — what was changed and where it lives

Three faults found auditing Phone System > IVR Menus. All three are fixed and
live. These are the exact scripts that were run on production, kept here so the
next person can read them without logging into a server.

| Fix | Where the change lives | State |
|---|---|---|
| Key presses missing from call reports | `ivr-digits/patch_digits_dialed.py` + `backfill_digits_dialed.py` → `/opt/cdr-ingest.py` on 104 | live 15 Sep 15:58; 3,579 rows backfilled, coverage 0% → 98% |
| A menu key pointing at an AI agent dropped the caller | `ivr-menu-ai/patch_ai_menu_key.py` → `/opt/fs-xml-api-1.2.5/dialplan_service.py` on 104 | live 15 Sep 16:08 |
| An announcement key always ended the call | Go source `fs-configuration-api` commit `4acc58d` on 215; `ivr-announcement/install.sh` deploys the built binary | live 15 Sep 16:38 |

The screen half of the third one is in this repo: the per-key switch on an
announcement key, commit `2458ca6`.

`IVR-HANDOVER.md` beside this file is the full write-up, including the two items
that are NOT code and still need a decision:

* three saved menus still point a key at an AI agent — they now hear a clear
  message instead of dead air, but nobody has chosen a real destination for them;
* five penetration-test menus from 7 August sit in one company's menu list.

## Verifying any of this later

Do not trust file timestamps to tell you whether a restart took — on both patches
the process start time read one second *before* the file was written. Read the
running image instead:

    md5sum /proc/$(pgrep -f <service>)/exe

and compare it to the binary you installed.
