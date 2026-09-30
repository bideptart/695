# `mcm:disposition-agent-name:v1` — CC-13

Keep **who** chose a wrap-up code.

| | |
|---|---|
| Service | `campaign-api` only |
| File | `/var/www/prod/campaign-api/dist/src/index.js` on **104.194.8.181** |
| Module changed | `./src/repositories/CallNotesWithDispositionRepository.ts`, method `callNoteDispositionSave` |
| Marker | `mcm:disposition-agent-name:v1` |
| md5 written against | `b3638aed96c30ddef3a8bd8ba9a29397` |
| md5 after patch | `2d160752c889ca949276b69f3b1078c9` (predicted; the script prints both) |
| Backup name | `index.js.bak-dispositionagentname-<stamp>`, written in the same operation |
| Default mode | **`--check`** — writes nothing (board P0-21) |
| Deploy status | **PREPARED, NOT DEPLOYED.** Nothing has been written to 181. |

## The defect

`call_notes_with_disposition.disposition` is a single nested subdocument cast
through `AgentDispositionSchema`, which declares `fullName` and `user_uuid`.
Every client sends `name` and `uuid`. Mongoose removes both, so only `extension`
is stored and a supervisor reading back who labelled a call sees a number.

## Why the fix is on the server and not in the browser or the schema

**Not the browser.** The live Joi validator in front of the route,
`notesDispositionSaveValidation`, declares the disposition object with `name` and
`uuid` **required** and rejects unknown keys. A browser sending
`fullName`/`user_uuid` gets a 422 and every wrap-up save on the platform stops.
Proved on 181 against the running joi 17.13.4, with two controls.

**Not the schema.** Renaming `fullName` → `name` renames a stored field, orphans
anything already written under the old name, and breaks the live reader in
`CallScriptRepository.aggregateScriptAnswers`, which reads
`row.disposition?.fullName` today.

**Here.** `callNoteDispositionSave` is the only writer of this field anywhere on
the platform — searched across `/var/www/prod/*/dist`, with a control. Mapping
wire names to storage names here fixes the browser and the separate mobile app at
once, renames nothing, and is a no-op for any client that already sends the
schema's names.

`campaign_number.disposition`, written further down the same method, is an
untyped `Object` whose readers expect `name`. It is left alone, and the patcher
refuses if that line's count changes.

## Files

```
patch_disposition_agent_name.py       --check is the default; idempotent; node --check before writing
rollback_disposition_agent_name.sh    --check is the default; proves its own undo
deploy.sh                             --check is the default; --apply and --reload are separate
verify-live.sh                        the behavioural proof. IT WRITES. Read its header.
count-affected.mongo.js               read-only count of how many stored rows lack the name
tests/disposition-agent-name.test.cjs 26 checks, incl. a before/after control
SOURCE-TWIN.md                        what to add to the campaign-api source, and why it is not applied yet
```

## Run the tests

```bash
cp /var/www/prod/campaign-api/dist/src/index.js /tmp/before.js        # on 181, or scp it
cp /tmp/before.js /tmp/after.js
python3 patch_disposition_agent_name.py --apply /tmp/after.js
node tests/disposition-agent-name.test.cjs /tmp/after.js /tmp/before.js
```

The second argument is the **before/after control**. Without it the suite still
runs, but a pass no longer proves the assertions can see the defect at all.

## Deploy (owner's approval required, per occasion)

```bash
bash deploy.sh                    # dry run
bash deploy.sh --apply            # write the file, restart nothing
bash deploy.sh --apply --reload   # write it, then restart campaign-api
```

**Restarting `campaign-api` is customer-visible** — it runs the outbound dialler
and campaign live state. Quiet window, owner's approval, and not while another
agent is deploying.

## Rollback

```bash
bash rollback_disposition_agent_name.sh              # say what would happen
bash rollback_disposition_agent_name.sh --apply --reload
```

Proven on a copy of the live bundle: restores to md5
`b3638aed96c30ddef3a8bd8ba9a29397`, marker gone, control
`notes-disposition/save` still found 3 times.

Rolling back returns the platform to dropping the agent's name. It does not lose
anything stored while the patch was on.

## While this is only a dist patch

Anyone who rebuilds `campaign-api` from source removes it, and wrap-up saves go
back to losing the name. That is true of the other dist patches in this
repository too. It is the standing cost of board P0-16. See `SOURCE-TWIN.md`.
