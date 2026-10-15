#!/usr/bin/env python3
"""MCM_SCRIPT_ANSWERS_V1 - let campaign-api take a call's script answers.

    python3 patch_bundle.py <bundle> --check   # say what would change
    python3 patch_bundle.py <bundle> --apply   # write it

The portal's wrap-up save (POST /api/campaign/notes-disposition/save) sends
`script_answers` (answer key -> text, number or yes/no) and `scriptId` (the
call script that was open). The deployed Joi rule for that route allows
neither, so every save carrying them is refused whole with 422
'"scriptId" is not allowed'. Four insertions:

  A. schemas/note.ts - notesDispositionSaveValidation allows
       script_answers: object, at most 50 keys, each key [a-z][a-z0-9_]{0,63},
                       each value a string (<= 500), a number, a boolean or null
       scriptId:       24-hex id, or empty
  B. CallNotesWithDispositionRepository - the call's notes/disposition row
     keeps `script_answers` and `scriptId` (that schema is strict:false)
  C. same function - the campaign lead (campaign_number) gets each answer
     merged in under `script_answers.<key>`, so a later call keeps earlier
     answers to other questions
  D. models/CampaignNumberModel - declares `script_answers` (that schema is
     strict, an undeclared field would be dropped without a word)

The bundle is webpack's "eval" output: each module is a JS string inside
eval("..."), so anchors are written exactly as they appear in the file
(backslash-n and backslash-quote included). Each anchor must occur exactly
once or nothing is written. Every module touched is decoded and compiled by
Node (vm.Script) before anything is written.
"""
import json
import subprocess
import sys

MARK = "MCM_SCRIPT_ANSWERS_V1"

ANCHOR_A = r'''    userDetail: userDetailSchema\n}).options({ abortEarly: false });'''
ANCHOR_B = r'''            if (requestData?.serviceDetail?.uuid)\n                notesDispositionUpdate.serviceDetail = requestData?.serviceDetail;'''
ANCHOR_C = r'''                if (requestData?.disposition) {\n                    campaignSavePayload.disposition = requestData?.disposition || null;\n                }'''
ANCHOR_D = r'''exports.CampaignNumberSchema.index({ company_uuid: 1 });'''

NEW_A = (
    r'''    /* ''' + MARK + r''': the script's answers and which script was open. */\n'''
    r'''    script_answers: joi_1.default.object().pattern(/^[a-z][a-z0-9_]{0,63}$/, joi_1.default.alternatives().try(joi_1.default.string().max(500).allow(\"\"), joi_1.default.number(), joi_1.default.boolean()).allow(null)).max(50).allow(null).optional(),\n'''
    r'''    scriptId: joi_1.default.string().hex().length(24).allow(null, \"\").optional(),\n'''
    + ANCHOR_A
)
NEW_B = (
    ANCHOR_B
    + r'''\n            /* ''' + MARK + r''': kept on the call. */'''
    r'''\n            const mcmScriptAnswers = (requestData?.script_answers && typeof requestData.script_answers === \"object\" && !Array.isArray(requestData.script_answers)) ? requestData.script_answers : null;'''
    r'''\n            if (mcmScriptAnswers)\n                notesDispositionUpdate.script_answers = mcmScriptAnswers;'''
    r'''\n            if (requestData?.scriptId)\n                notesDispositionUpdate.scriptId = String(requestData.scriptId);'''
)
NEW_C = (
    ANCHOR_C
    + r'''\n                /* ''' + MARK + r''': merged onto the lead, one key at a time. */'''
    r'''\n                if (mcmScriptAnswers) {\n                    Object.keys(mcmScriptAnswers).forEach((key) => { campaignSavePayload[\"script_answers.\" + key] = mcmScriptAnswers[key]; });\n                }'''
)
NEW_D = (
    r'''/* ''' + MARK + r''': declared, because this schema is strict. */\n'''
    r'''exports.CampaignNumberSchema.add({ script_answers: { type: Object, default: undefined } });\n'''
    + ANCHOR_D
)

EDITS = (
    ("A (notes-disposition Joi)", ANCHOR_A, NEW_A),
    ("B (call row)", ANCHOR_B, NEW_B),
    ("C (lead merge)", ANCHOR_C, NEW_C),
    ("D (lead schema)", ANCHOR_D, NEW_D),
)


def eval_string_at(text, pos):
    """The (start, end) of the eval("...") JS string literal holding pos."""
    start = text.rfind('eval("', 0, pos)
    if start < 0:
        return None
    i = start + len('eval(')
    j = i + 1
    while j < len(text):
        if text[j] == '\\':
            j += 2
            continue
        if text[j] == '"':
            break
        j += 1
    return i, j + 1


def module_compiles(text, pos):
    span = eval_string_at(text, pos)
    if not span:
        return False, "could not find the module's eval string"
    try:
        code = json.loads(text[span[0]:span[1]])
    except ValueError as err:
        return False, "module string is not decodable: %s" % err
    probe = "new (require('vm').Script)(require('fs').readFileSync(0,'utf8'))"
    res = subprocess.run(["node", "-e", probe], input=code, capture_output=True, text=True)
    return res.returncode == 0, (res.stderr or "").strip()[:400]


def main():
    if len(sys.argv) != 3 or sys.argv[2] not in ("--check", "--apply"):
        print(__doc__)
        return 2
    bundle, mode = sys.argv[1], sys.argv[2]
    text = open(bundle, encoding="utf-8").read()
    if MARK in text:
        print("already patched (%s present)" % MARK)
        return 0
    for name, anchor, _new in EDITS:
        n = text.count(anchor)
        if n != 1:
            print("STOPPING: anchor %s found %d times, expected 1 - the bundle is not the one this patch was written for" % (name, n))
            return 1
    # B and C are in the same function, B first: C uses B's variable.
    if not (text.find(ANCHOR_B) < text.find(ANCHOR_C)):
        print("STOPPING: anchors B and C are not in the expected order")
        return 1
    if eval_string_at(text, text.find(ANCHOR_B)) != eval_string_at(text, text.find(ANCHOR_C)):
        print("STOPPING: anchors B and C are not in the same module")
        return 1
    new = text
    for _name, anchor, replacement in EDITS:
        new = new.replace(anchor, replacement, 1)
    for name, _anchor, replacement in EDITS:
        ok, err = module_compiles(new, new.find(replacement))
        if not ok:
            print("STOPPING: the module patched by %s does not compile: %s" % (name, err))
            return 1
    if mode == "--check":
        print("would patch %s: 4 insertions, every patched module compiles" % bundle)
        return 0
    with open(bundle, "w", encoding="utf-8") as fh:
        fh.write(new)
    print("patched %s (4 insertions, every patched module compiles)" % bundle)
    return 0


if __name__ == "__main__":
    sys.exit(main())
