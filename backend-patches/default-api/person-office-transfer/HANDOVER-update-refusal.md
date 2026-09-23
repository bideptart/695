# Handover to Lane Q — stop `/api/user/update` saying it moved somebody

**This is written, not applied.** `dist/controllers/UserController.js` belongs to
Lane Q this cycle, and one lane owns one file: two dist patches against the same
file create an order dependency, because the second one's expected hash changes
once the first applies. So Lane P built the transfer as its own endpoint and
hands this part over rather than writing it.

## The defect

`UserController.update` destructures ten keys from the body:

```js
let { first_name, last_name, profile, job_title, settings, greetings, caller_id,
      role_uuid = null, custom_role_uuid = null, call_forwarding, } = req.body;
```

`site_uuid` is not among them. The edit drawer's Location dropdown **does** put
`site_uuid` in the body it posts here
(`src/pages/admin-settings/people/update-forwarding/index.tsx`). The server reads
it, discards it, and answers:

> User details updated successfully.

An admin moves somebody between offices, is told it worked, and nothing moved.

**Shape-matched control that the finding is real, not a misreading:** `site_uuid`
**is** accepted on the create path in the same file, and appears as a SELECT
attribute four times in it. The name is known to the file; it is absent from
exactly one place.

## What to change, and what NOT to change

**Do not add `site_uuid` to the destructure.** Making it save there produces a
transfer with:

- no authorization of the **destination** office (`helpers/adminScope.js` at
  `level: 'location'` checks only the office the target is **at**, so a London
  admin would be able to push a person into an office they do not administer);
- no audit entry;
- no transaction across the three rows an office actually lives in
  (`users`, `did_numbers`, `sip_devices`), so a failure part-way leaves a person
  in Leeds whose number and desk phone are still in London.

The transfer endpoint that does all three is
`POST /api/user/office-transfer/:uuid`, installed by
`backend-patches/default-api/person-office-transfer/patch_person_office_transfer.py`.

**What `update` should do is refuse**, so the screen stops lying in the meantime.

## The exact change

**Anchor** — the destructure line, which occurs exactly once in the live file
(`b346ec0601c72e79bf94fdd17a98aa4d`, 3,162 lines, read from
`/var/www/prod/default-api/dist/controllers/UserController.js` on
104.194.8.181, 20 September 2026):

```js
            let { first_name, last_name, profile, job_title, settings, greetings, caller_id, role_uuid = null, custom_role_uuid = null, call_forwarding, } = req.body;
```

**Insert immediately after it:**

```js
            /* MCM_UPDATE_REFUSES_OFFICE_CHANGE_V1
               `site_uuid` is deliberately NOT destructured above. Moving somebody
               between offices needs the destination authorized, three rows written
               in one transaction and an audit entry, none of which this handler
               has - so rather than silently discarding the field and answering
               "User details updated successfully", it says so. */
            if (req.body && req.body.site_uuid !== undefined && req.body.site_uuid !== null && String(req.body.site_uuid).trim() !== "") {
                const currentSite = String((getUser_site_uuid_placeholder) || "").trim();
                if (String(req.body.site_uuid).trim() !== currentSite) {
                    return _super.sendError.call(this, res, "Changing somebody's office is a move, not an edit, so it was not saved here. Use Move to another office.", null, 422);
                }
            }
```

**One thing to resolve when you write it.** The check needs the person's CURRENT
office to tell "the screen echoed back the office they are already in" (harmless,
must not refuse) from "the admin picked a different office" (must refuse). In the
live handler the row is loaded further down, as `getUser`, *after* the
destructure. So either:

- **(a)** put the check after `const getUser = await User.findOne(...)` and its
  `if (!getUser)` guard, and use `getUser.site_uuid` — **recommended**, it is a
  few lines lower and needs no new query; or
- **(b)** keep it at the destructure and refuse on the field's mere presence.
  Simpler, but it would break any caller that echoes the whole record back
  unchanged — and this codebase has eight places that hand-roll exactly that
  echo, so (b) will refuse saves that are not moves.

**Take (a).** The placeholder above marks the one substitution.

## How to know it worked

- The same request that today returns `success: true` with
  `"User details updated successfully"` and no change must return **422** with
  the new sentence.
- **Control:** a request with **no** `site_uuid`, and a request whose `site_uuid`
  equals the person's current office, must both still save normally. Without
  that control the change is indistinguishable from breaking the edit drawer.
- Measured before you start: how many callers send `site_uuid` to this route, so
  the blast radius is a number rather than a guess.

## Frontend, when somebody picks this up

`src/pages/admin-settings/people/update-forwarding/index.tsx` should stop putting
`site_uuid` in the `/api/user/update` body and call the transfer endpoint
instead. The pure module the screen needs is already built and tested:
`src/lib/person-transfer.ts` — `planTransfer` for the dialog,
`decideOfficeTransfer` for what the server will say, `previewTransfer` for the
dry run, and `buildTransferRequest` for the body.
