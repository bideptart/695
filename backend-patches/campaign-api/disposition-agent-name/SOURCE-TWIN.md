# Source twin for `mcm:disposition-agent-name:v1`

A dist patch with no source twin is how this project lost its source in the first
place. This file is the twin's instructions, deliberately **not** applied yet.

## Why it is not applied

The file that needs the change,
`/home/ucaas/UCAAS/mcm-repos/campaign-api/src/repositories/CallNotesWithDispositionRepository.ts`,
is **already modified and uncommitted** in that checkout — one of 24 uncommitted
files carrying another builder's in-flight dialler work. The rule is one builder
per file. Folding this twin in is a joint step with that builder, not something
to do around them.

It is also not a straight copy: that checkout is **behind** what runs. Its copy
of this very method has no `script_answers` merge, which is live on 181 today.
Anyone reconciling source with production (board P0-16) should carry this twin
along with that job rather than pretend it is done.

## What to add, when that happens

In `src/repositories/CallNotesWithDispositionRepository.ts`, inside
`callNoteDispositionSave`, immediately **before**:

```ts
let notesDispositionUpdate: any = {
    company_uuid: userData.company_uuid,
    disposition: requestData.disposition,
```

insert:

```ts
/* mcm:disposition-agent-name:v1 - CC-13: who chose the wrap-up code.

   `disposition` is cast through AgentDispositionSchema, which declares
   `fullName` and `user_uuid`. Every client sends `name` and `uuid`, so
   mongoose dropped both on the way in and only the extension was stored.

   Mapped here, at the single writer, so every client is fixed at once.
   Nothing is renamed, so nothing already stored is orphaned. The wire
   contract is unchanged: notesDispositionSaveValidation requires `name`
   and `uuid` and rejects unknown keys, so asking clients for the schema's
   names would 422 every save.

   `campaign_number.disposition` further down is deliberately NOT touched:
   it is an untyped Object whose readers expect `name`. */
const textOf = (value: unknown): string => (typeof value === "string" ? value.trim() : "");
const callerFullName =
    [textOf(userData?.first_name), textOf(userData?.last_name)]
        .filter(Boolean)
        .join(" ")
        .trim() || textOf(userData?.username) || textOf(userData?.email);
const namedDisposition = (() => {
    const given: any = requestData?.disposition;
    if (!given || typeof given !== "object" || Array.isArray(given)) return given;
    const out: any = { ...given };
    const agentName = textOf(out.fullName) || textOf(given.name) || callerFullName;
    const agentUuid = textOf(out.user_uuid) || textOf(given.uuid) || textOf(userData?.user_uuid);
    if (agentName) out.fullName = agentName;
    if (agentUuid) out.user_uuid = agentUuid;
    return out;
})();
```

and change the one field:

```ts
    disposition: namedDisposition,
```

That is the whole change. The compiled form the dist patch inserts is
`NEW_CODE_PLAIN` in `patch_disposition_agent_name.py`; the only differences are
the two TypeScript annotations above (`: unknown`, `: any`), which the compiler
erases.

## What must NOT be changed at the same time

| File | Leave alone because |
|---|---|
| `src/schemas/note.ts` (`notesDispositionSaveValidation`) | It is the published wire contract. `name`/`uuid` stay required; adding `fullName`/`user_uuid` as *optional* alternatives would be harmless but is not needed, and changing them from required would let a client save an unattributable label. |
| `src/models/CallNotesWithDispositionModel.ts` | Renaming `fullName` orphans stored rows and breaks `CallScriptRepository.aggregateScriptAnswers`. |
| The `campaign_number` write later in the same method | Untyped `Object`; its readers expect `name`. |
| `src/hooks/use-disposition-save.ts` in the frontend repo | Sending the schema's names is rejected 422 by the validator above. The browser is correct as it stands. |
