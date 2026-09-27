# greeting_apply_lock: a locked-and-applied greeting now actually plays for everyone

**NOT DEPLOYED.** Built and tested 27 Sep 2026 against a live-pulled copy of
`dialplan_service.py`. Nothing on the server has been touched.

## The bug

`greeting_file_for` decides which recording plays for a slot (welcome,
voicemail, hold music, ringback). It reads only the company's `locked` flag
and, if true, forces the company's recording for everyone — `apply` is never
read.

The two flags' documented meaning (from `companyRuleFlags.js`, and already
correctly read this way for `display_number` by the `_rule_flags` helper a
few hundred lines above this function in the same file):

| apply | locked | means |
|---|---|---|
| true | true | the company's recording, for everyone |
| true | false | company's is a starting point; a person's own choice still wins |
| false | true | nothing is forced; a person's own is not overruled, only their own control is hidden |
| — | — | (neither set) person's own if they have one, else the company's |

So a company whose only stored flag is `locked: true` (legacy
`override: false`) has every person's own recording silently overridden —
the opposite of what that combination means.

## The fix

`patch_greeting_apply_lock.py` changes one function: it reads `apply` and
`locked` together, with the existing `_rule_flags` helper, and forces the
company's file only when both are true. Every other combination — including
every call that hits no rule at all — is unchanged. 8 lines changed, no new
function invented.

**Not fixed by this**, and not claimed: "Give this to everyone" still does
not copy the recording onto anybody's own Greetings tab. That is a separate,
bigger piece (materialising a company choice onto a person's stored
settings) — see `src/lib/company-apply-push.ts`'s own note on greetings in
the website repo. This patch fixes what a live call actually plays; the
website's copy on the Greetings screen should keep saying so honestly until
that separate piece is built.

## Proof it is real (run 27 Sep 2026)

- The unpatched file **fails** 2 of 15 new tests: `locked: true` with no
  `apply` (and the legacy `override: false` case, which maps to the same
  flags) both incorrectly forced the company's file over the person's own.
- The patched file **passes all 15**.
- `test_company_settings.py` (37 tests, already in production) passes
  unchanged before and after.
- `test_holidays.py`, `test_site_caller_id.py` and `test_vm_email.py` were
  also run as a control: they fail identically on the unpatched file (missing
  companion patches on this plain live-pulled copy, unrelated to this
  change), confirming this patch touches nothing they exercise.

## Files

```
patch_greeting_apply_lock.py    the patcher: anchors on the exact live text of
                                 greeting_file_for, refuses if it does not match
                                 exactly once, refuses if _rule_flags is not
                                 defined above it, backs up, writes, py_compiles
test_greeting_apply_lock.py     15 tests, run against a patched OR unpatched copy
```

## How to deploy (not done)

fs-xml-api builds the dialplan for every call and is restarted by this;
sub-second, and a call arriving mid-restart is retried by the switch's
xml_curl.

1. Fetch the running file and its siblings from the box (dialplan_service.py
   imports `channel_limit`, `queue_media`, `person_endpoints`, `toll_fraud`,
   `consent_notice`, `voicemail_inbox`, `call_waiting`, `mwi` at load time, so
   all eight must be present to import it standalone):

   ```
   ssh <host> cat /opt/fs-xml-api-1.2.5/dialplan_service.py > dialplan_service.py
   # ...and the same for each sibling above, into the same directory
   cp dialplan_service.py patched.py
   ```

2. Patch the copy, not the original:

   ```
   python3 patch_greeting_apply_lock.py patched.py
   python3 -m py_compile patched.py
   ```

3. **The control matters as much as the pass.** Run the test suite against
   the ORIGINAL unpatched file first — it must FAIL, or the patch is not
   doing what it claims:

   ```
   PYTHONPATH=. python3 test_greeting_apply_lock.py dialplan_service.py   # must FAIL
   PYTHONPATH=. python3 test_greeting_apply_lock.py patched.py            # must PASS
   PYTHONPATH=. python3 test_company_settings.py patched.py               # must PASS (no regression)
   ```

4. Copy `patched.py` to the box, backing up the live file first:

   ```
   ssh <host> cp -p /opt/fs-xml-api-1.2.5/dialplan_service.py \
        /opt/fs-xml-api-1.2.5/dialplan_service.py.bak-greeting-apply-lock-<stamp>
   scp patched.py <host>:/opt/fs-xml-api-1.2.5/dialplan_service.py
   ssh <host> systemctl restart fs-xml-api
   ```

5. Verify on the box, with a company that has a Greetings recording saved
   with only `locked: true` (no `apply`) — the case that was wrong:
   - a person with their own recording set, company slot with no flags at
     all: their own still plays (control, unchanged)
   - company slot `locked: true`, no `apply`: the person's own now plays (it
     did not before this patch)
   - company slot `apply: true` AND `locked: true`: the company's plays for
     that person, same as before this patch
   - `journalctl -u fs-xml-api | grep -i greeting` for a few minutes: no new
     error lines

## Rollback

`cp dialplan_service.py.bak-greeting-apply-lock-<stamp>` back over
`dialplan_service.py` and `systemctl restart fs-xml-api`. No database change,
no migration.
