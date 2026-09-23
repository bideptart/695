# Re-cutting the md5 pins on the day of deploy

**Every pin in this repository is a photograph of a file that keeps moving.**
`/opt/fs-xml-api-1.2.5/dialplan_service.py` was written three times on
21 September 2026 alone, by a session that was not this one. A patcher that
refuses because its pin no longer matches **is working**. The answer is never
`--force` and never "edit the file by hand"; it is to re-read the live bytes,
re-derive the chain, and name the new hashes.

This is the procedure. It needs no approval to RUN — it reads 181 and writes
only into a scratch directory on 215. Installing anything on 181 is a separate,
owner-approved step.

---

## 1. Read the live bytes. Read-only, and name the host.

```
ssh mcm-api-new 'md5sum /opt/fs-xml-api-1.2.5/dialplan_service.py; \
                 stat -c "%y %s" /opt/fs-xml-api-1.2.5/dialplan_service.py'
ssh mcm-api-new 'cat /opt/fs-xml-api-1.2.5/dialplan_service.py' > $SCRATCH/live/dialplan_service.py
md5sum $SCRATCH/live/dialplan_service.py
```

The two md5s must agree, or the copy is not the file. Do the same for every
live file in the chain you are about to deploy; the full list is in
`docs/DEPLOY-CHAINS-RC2-2026-09-21.md`.

**Also record whether the change is running.** Compare the file mtime with the
service start time:

```
ssh mcm-api-new 'systemctl show fs-xml-api -p ActiveEnterTimestamp'
ssh mcm-api-new 'systemctl show esl-manager -p ActiveEnterTimestamp'
ssh mcm-api-new 'pm2 jlist' | python3 -c "import json,sys;[print(p['name'],p['pm2_env'].get('pm_uptime')) for p in json.load(sys.stdin)]"
```

A file **newer** than the process is a change that is on disk and **not
running**. On 21 Sep both `dialplan_service.py` (14:02:59 vs a 14:02:33 start)
and `/opt/esl-manager/lib/index.js` (14:03:32 vs a 14:03:31 start) were in that
state. Patching on top of bytes nobody is running is fine; *claiming* they are
running is not.

## 2. Replay the chain into a replica. Never against a host.

Copy the live bytes into a scratch tree and run the real patchers, in the order
`docs/DEPLOY-CHAINS-RC2-2026-09-21.md` gives, with `--apply` against the replica
only. Record the md5 the file has after each hop. `--accept-md5 <hex>` lets a
patcher read one hash its pin does not yet name, for one run. It **adds** to the
set; it never replaces it, and there is no blanket override anywhere.

Three CLI shapes are in use and they are not interchangeable:

| Package | How it takes the target |
|---|---|
| `switch/c4-office-hours-resolved`, `switch/c13-open-closed-routing` | the FILE as a **positional** argument, which must come **FIRST** — both strip every `--flag` before taking `argv[0]`, so `--accept-md5 <hex>` placed first is read as the target |
| `switch/c14-switch-policy-parity`, `c10-voicemail-levels/patchers/*` | `--root <directory>` |
| `fs-xml-api/c12-caller-id-name`, `fs-xml-api/c12-room-operators` | `--target <file>` |

## 3. Write the new hashes into the pins, as a SET.

Add the measured hash; **do not delete the one that was there.** A pin that
still names the historical byte-state is how an auditor tells a re-cut from a
rewrite.

| Package | Constant to edit |
|---|---|
| `switch/c4-office-hours-resolved/patch_office_hours_resolved.py` | `EXPECTED_MD5S` |
| `switch/c13-open-closed-routing/patch_routing_options.py` | `EXPECTED_MD5S` |
| `switch/c14-switch-policy-parity/patch_switch_policy_parity.py` | `KNOWN_MD5` / `KNOWN_GOOD_MD5S` |
| `c10-voicemail-levels/patchers/patch_fs_xml_api_group_mailbox.py` | `KNOWN_MD5S` |
| `c10-voicemail-access/patch_*_voicemail_access.py` | `ACCEPTED` (already a per-position map, with a sentence saying what each hash is) |
| `c2-recordings-scope/patch_*_recording_scope.py` | its own accepted map |

Leave every **anchor** alone. Anchors are content-based on purpose: a unique
substring that the patcher asserts occurs **exactly once**. If an anchor no
longer matches, the file has changed in a way a hash cannot describe and the
package needs its author, not a new pin.

## 4. Re-run the package's own tests, then the gate.

```
python3 backend-patches/c10-voicemail-levels/tests/patcher_contract_test.py
python3 backend-patches/switch/c14-switch-policy-parity/test_patcher_contract.py
npm run test:core
```

## 5. Prove the reverse.

Run every rollback in exact reverse order against the same replica and compare
the result to the live copy from step 1 with `cmp`. **Byte-for-byte, or the
chain is not proven.**

---

## The state on 21 September 2026 (measured, host 181)

Chain: `/opt/fs-xml-api-1.2.5/dialplan_service.py`

| Hop | Package | md5 after |
|---|---|---|
| 0 | live on 181 (mtime 14:02:59, 310,231 bytes) | `22be917025c0fb7b5d84f815a3f76630` |
| 1 | `switch/c4-office-hours-resolved` | `871cb8886a9532a92c5744eb71fe5804` |
| 2 | `switch/c13-open-closed-routing` | `4fee636692391c4be50af1f1d128ca4d` |
| 3 | `switch/c14-switch-policy-parity` | `688521d76066ec9f7236d191831627b5` |
| 4 | `fs-xml-api/c12-caller-id-name` | `45e2314611678c6d5611e4434a1ef1ac` |
| 5 | `fs-xml-api/c12-room-operators` | `d8f3d6b2aa0a4b32e286bbe80d65ddfe` |
| 6 | `c10-voicemail-levels` group mailbox | `9f878eb3db4a3fb8e69a4d376c184050` |

Hop 6 also installs `group_mailbox.py` beside the router, md5
`5ba26a208410abab84eed735f340877c`.

**These seven numbers will be wrong the next time anybody patches 181.** That is
the point of this document.
