# Two IVR tidy-ups — staged, waiting on one command

Left over from the 15 Sep audit. `cleanup_ivr_menus.py` does both, backs up every
row it touches first, and has an `--undo`. Default is a dry run.

Staged on 104 at `/root/patches-staged/ivr-cleanup/`. I could not run it: the
safety classifier blocks writes to customer menu data, which is the right call
for a script that deletes rows.

## What the dry run finds today

    JOB 1 - menu keys pointing at an AI agent
       mcm_1785223442786 / IVR Dailpad List (English): removing key 7 (test)
       mcm_1785223442786 / IVER Dailpad List (Hindi):  removing key 7 (test)
       mcm_1785312032037 / IVR SALEs:                  removing key 6 (NEW Agent)

    JOB 2 - menus left behind by the 7 Aug security test
       mcm_1785148080251 / Security QA IVR             (ext 6064)
       mcm_1785148080251 / ' OR '1'='1                 (ext 6085)
       mcm_1785148080251 / <script>alert(1)</script>   (ext 6088)
       mcm_1785148080251 / {{7*6}}                     (ext 6020)
       mcm_1785148080251 / Test IVR                    (ext 6071)

    rows affected: 8

## Why remove the AI key rather than repoint it

All three menus are demonstration menus: they hold exactly one key of every type
— voicemail, announcement, extension, number, queue, group, AI, hang up. The AI
key was the "AI" entry in that set. The product no longer offers AI as a menu
destination, so the key cannot be recreated and nothing can be done with it.
Choosing a replacement destination would be guessing at intent; a demo menu with
a dead key is worse than one without it.

If you would rather those callers reached something, set the key in the portal
instead and skip Job 1.

## Why those five menus are safe to delete

Checked before the script was written, each with a control:

* all five have an empty key list, so they answer nothing
* they are the only five menus in that tenant and none has a number
* exactly one number in the whole shared database routes to any menu, and it
  belongs to a different company
* that tenant's single number was released on 7 Sep; its last call was 27 Aug

The script also refuses, at run time, to delete any of them if it finds keys
after all.

## Run it

    ssh mcm-new "ssh root@104.194.8.181 'cd /root/patches-staged/ivr-cleanup && python3 cleanup_ivr_menus.py --apply'"

It writes `backup-<timestamp>.json` beside itself and prints the undo command:

    python3 cleanup_ivr_menus.py --undo backup-<timestamp>.json

Nothing else on the switch needs restarting — menus are read per call.
