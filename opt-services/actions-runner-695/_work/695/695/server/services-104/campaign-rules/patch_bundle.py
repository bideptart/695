#!/usr/bin/env python3
"""MCM_CAMPAIGN_RULES_V1 - outcome rules, do-not-call details, a secured
registry sync and template scope, in campaign-api's bundle.

    python3 patch_bundle.py <bundle> <helper-path> --check    # say what would change
    python3 patch_bundle.py <bundle> <helper-path> --apply    # write it
    python3 patch_bundle.py <bundle> <helper-path> --revert   # take exactly these edits out again

The bundle is webpack's "eval" output: each module's code is a JSON string
inside eval("..."). The anchors below are written as the DECODED module code
and encoded the way webpack does (JSON.stringify: newline -> backslash-n,
quote -> backslash-quote), so what is searched for in the file is exactly what
is in it. Every inserted text is plain ASCII without double quotes or
backslashes, so it reads the same in both forms.

24 edits in 9 modules, all anchored on original campaign-api code (none on
another patch's text), so this applies with or without MCM_DIALER_LIVE_PHONE_V1,
MCM_CAMPAIGN_CALLBACKS_V1, MCM_SCRIPT_ANSWERS_V1, MCM_SCRIPT_ANSWERS_REPORT_V1,
MCM_DIALER_READY_AGENTS_V1, MCM_CAMPAIGN_TARGETED_V1, MCM_ANALYTICS_WIRING_V1
and MCM_SIP_CONTACT_V1, and their rollbacks by edit do not touch it.

Each anchor must occur exactly once in the file, and inside the module it
belongs to, or nothing is written. After patching, every module string that
carries the marker is decoded and compiled by Node (vm.Script).

--revert replaces each inserted text with its original anchor (each must
occur exactly once), so it does not depend on the order other patches were
applied in.
"""
import json
import subprocess
import sys

MARK = "MCM_CAMPAIGN_RULES_V1"


def raw(s):
    """Decoded module code -> the text as it stands in the bundle file."""
    return json.dumps(s, ensure_ascii=False)[1:-1]


def edits(helper):
    H = "require('" + helper + "')"
    M = "/* " + MARK + " */"
    E = []

    def add(name, module, anchor, replacement):
        E.append((name, module, anchor, replacement))

    # ── models ──────────────────────────────────────────────────────────
    a = 'exports.DispositionSchema.index({ company_uuid: 1 });'
    add("disposition schema", "./src/models/DispositionModel.ts", a, a + (
        "\n/* " + MARK + ": an outcome's rules and the outcome it belongs to (no default: an outcome saved without them stays as it was). */"
        "\nexports.DispositionSchema.add({ disposition: { parent: { type: String, default: undefined } }, outcome: { type: Object, default: undefined } });"))

    a = 'exports.DncNumberSchema.index({ company_uuid: 1, phone: 1 }, { unique: true, name: "uniq_dnc_company_phone" });'
    add("dnc schema", "./src/models/DncNumberModel.ts", a, a + (
        "\n/* " + MARK + ": why, how and until when a number is blocked, and who put it there. */"
        "\nexports.DncNumberSchema.add({"
        " reason: { type: String, default: undefined },"
        " origin: { type: String, enum: ['manual', 'agent', 'upload', 'registry', 'sms', 'outcome'], default: undefined },"
        " expiresAt: { type: Date, default: undefined },"
        " createdByName: { type: String, default: undefined },"
        " expiryTenant: { type: String, default: undefined },"
        " expiryCleared: { type: Boolean, default: undefined } });"))

    # ── validation ──────────────────────────────────────────────────────
    a = '\n\n\n//# sourceURL=webpack://mycountrymobile-campaign-api/./src/schemas/Disposition.ts?'
    add("disposition validation", "./src/schemas/Disposition.ts", a, (
        "\n/* " + MARK + ": the outcome editor's rules (outcome {...} or flat endsLead / retryPeriod / retryUnit ...) and disposition.parent are accepted. */"
        "\nexports.createDispositionValidation = " + H + ".extendDispositionValidation(exports.createDispositionValidation, joi_1.default);") + a)

    a = '\n\n\n//# sourceURL=webpack://mycountrymobile-campaign-api/./src/schemas/Dnc.ts?'
    add("dnc validation", "./src/schemas/Dnc.ts", a, (
        "\n/* " + MARK + ": add takes reason / origin / expiresAt (expires_at), list takes origin / expiringWithinDays, remove takes reason, sync-ftc defaults its window. */"
        "\n" + H + ".extendDncValidation(exports, joi_1.default);") + a)

    # ── dispositions ────────────────────────────────────────────────────
    a = ('                        disposition: requestData?.disposition || null,\n'
         '                        dispositionType: requestData?.dispositionType || null,\n')
    add("disposition upsert $set", "./src/repositories/DispositionRepository.ts", a,
        a + '                        ...' + H + '.dispositionSetFields(requestData), ' + M + '\n')

    a = ('                    disposition: requestData?.disposition,\n'
         '                    dispositionType: requestData?.dispositionType || null,\n')
    add("disposition create", "./src/repositories/DispositionRepository.ts", a,
        a + '                    ...' + H + '.dispositionCreateFields(requestData), ' + M + '\n')

    a = ('                                    dispositionType: 1,\n'
         '                                    disposition: 1,\n')
    add("disposition list projection", "./src/repositories/DispositionRepository.ts", a,
        a + '                                    outcome: 1, ' + M + '\n')

    # ── the wrap-up save ────────────────────────────────────────────────
    a = ('            const trimmedNoteText = requestData?.note?.note?.trim();\n'
         '            const hasValidNote = Boolean(trimmedNoteText);\n')
    add("note save: rules first", "./src/repositories/CallNotesWithDispositionRepository.ts", a, a + (
        "            /* " + MARK + ": the picked outcome's rules; 'a note is required' refuses here, before anything is saved. */\n"
        "            const mcmRules = await " + H + ".beforeNoteSave(requestData, userData, { tenantDB, hasValidNote });\n"))

    # Inserted BEFORE the serviceDetail lines: MCM_SCRIPT_ANSWERS_V1 appends its own
    # text right after them, and its edit must stay one contiguous piece.
    a = ('            if (requestData?.serviceDetail?.uuid)\n'
         '                notesDispositionUpdate.serviceDetail = requestData?.serviceDetail;')
    add("note save: report fields", "./src/repositories/CallNotesWithDispositionRepository.ts", a,
        '            ' + H + '.noteFields(mcmRules, notesDispositionUpdate); ' + M + '\n' + a)

    a = ('            NatsController_1.NatsController.publishEvent("callcenter.events", {\n'
         '                type: "agent-wrapup-ended",')
    add("note save: act on the outcome", "./src/repositories/CallNotesWithDispositionRepository.ts", a, (
        "            /* " + MARK + ": act on the outcome (finish / stop / retry / do-not-call); a failure is logged, the save stands. */\n"
        "            await " + H + ".afterNoteSave(mcmRules, requestData, userData, { tenantDB, DncRepository: () => __webpack_require__('./src/repositories/DncRepository.ts').DncRepository });\n") + a)

    # ── do-not-call ─────────────────────────────────────────────────────
    a = ('            const digits10 = CommonHelper_1.default.normalizePhoneForDuplicateCheck(normalizedContactNumber);\n'
         '            const existing = await DncNumberModel.findOne({\n')
    first, second = a.split('\n', 1)[0] + '\n', a.split('\n', 1)[1]
    add("dnc add: details, lapsed entry", "./src/repositories/DncRepository.ts", a, first + (
        "            /* " + MARK + ": who, why, until when; this company's lapsed entry for the number makes way (logged). */\n"
        "            const mcmDncFields = " + H + ".dncAddFields(request, userData);\n"
        "            await " + H + ".purgeExpired(DncNumberModel, digits10, company_uuid);\n") + second)

    a = ('                    email: email?.trim().toLowerCase() || null,\n'
         '                    phone: normalizedContactNumber,\n')
    add("dnc add: create", "./src/repositories/DncRepository.ts", a,
        a + '                    ...mcmDncFields, ' + M + '\n')

    a = ('            if (Object.keys(createdAtDateFilter).length) {\n'
         '                matchStage.$and.push({\n'
         '                    createdAt: createdAtDateFilter,\n'
         '                });\n'
         '            }')
    add("dnc list: filters", "./src/repositories/DncRepository.ts", a,
        a + '\n            ' + H + '.dncListFilters(requestData, matchStage); ' + M)

    a = '_id: 1, name: 1, email: 1, phone: 1, type: 1, source: 1, createdAt: 1'
    add("dnc list: projection", "./src/repositories/DncRepository.ts", a, a + (
        ",\n                                    " + M + " reason: 1,"
        " origin: { $ifNull: ['$origin', { $cond: [{ $eq: ['$createdById', 'system-ftc-sync'] }, 'registry', null] }] },"
        " expiresAt: { $ifNull: ['$expiresAt', null] }, expires_at: { $ifNull: ['$expiresAt', null] },"
        " createdById: 1, createdByName: 1"))

    a = '            const deletedDnc = await DncNumberModel.findOneAndDelete({\n'
    add("dnc remove: log first", "./src/repositories/DncRepository.ts", a, (
        "            await " + H + ".logRemoval(DncNumberModel, isContactUuIdExist, requestData, userData); /* " + MARK + ": the removal is kept before the row goes */\n") + a)

    a = ('                        company_uuid: userData.company_uuid,\n'
         '                        createdById: userData.user_uuid,\n'
         '                    });')
    add("dnc upload: create", "./src/repositories/DncRepository.ts", a, (
        '                        company_uuid: userData.company_uuid,\n'
        '                        createdById: userData.user_uuid,\n'
        '                        ...' + H + '.dncUploadFields(userData), ' + M + '\n'
        '                    });'))

    a = ('                const existing = await DncNumberModel.findOne({\n'
         '                    phone: { $regex: new RegExp(`${row.duplicateKey}$`) },\n')
    add("dnc upload: lapsed entry", "./src/repositories/DncRepository.ts", a,
        '                await ' + H + '.purgeExpired(DncNumberModel, row.duplicateKey, userData?.company_uuid); ' + M + '\n' + a)

    a = ('                                    type: "SYSTEM",\n'
         '                                    createdById: this.FTC_DNC_CREATED_BY,\n')
    add("registry sync: origin", "./src/repositories/DncRepository.ts", a,
        a + "                                    origin: 'registry', createdByName: 'National registry (FTC)', " + M + "\n")

    # ── the dialler's do-not-call checks ────────────────────────────────
    a = ('            phone: { $regex: new RegExp(`${separatorTolerantSuffix}$`) },\n'
         '            $or: this.buildDncCompanyScope(companyUuid),\n'
         '        }).lean();')
    add("isNumberInDnc: lapsed entries", "./src/repositories/CampaignRepository.ts", a, (
        '            phone: { $regex: new RegExp(`${separatorTolerantSuffix}$`) },\n'
        '            $or: this.buildDncCompanyScope(companyUuid),\n'
        '            $and: [' + H + '.activeDncFilter()], /* ' + MARK + ': a lapsed entry no longer blocks */\n'
        '        }).lean();'))

    a = ('        const dncEntries = await DncNumberModel.find({\n'
         '            $or: this.buildDncCompanyScope(companyUuid),\n')
    add("DNC phone set: lapsed entries", "./src/repositories/CampaignRepository.ts", a,
        a + '            $and: [' + H + '.activeDncFilter()], /* ' + MARK + ': a lapsed entry no longer blocks */\n')

    # ── template scope ──────────────────────────────────────────────────
    a = ('        const checkCampaignExist = await CampaignTemplateModel.findOne({\n'
         '            _id: new mongoose_1.default.Types.ObjectId(campaignId),\n')
    add("template detail: company", "./src/repositories/CampaignRepository.ts", a,
        a + '            company_uuid: String(userData?.company_uuid), /* ' + MARK + ': only a template of the caller company */\n')

    a = ('        const campaignDetail = await CampaignTemplateModel.aggregate([\n'
         '            {\n'
         '                $match: {\n'
         '                    _id: new mongoose_1.default.Types.ObjectId(campaignId),\n')
    add("template detail: company (read)", "./src/repositories/CampaignRepository.ts", a,
        a + '                    company_uuid: String(userData?.company_uuid), ' + M + '\n')

    a = ('                const templateExists = await CampaignTemplateModel.exists({\n'
         '                    _id: campaignId,\n')
    add("template delete: company", "./src/repositories/CampaignRepository.ts", a,
        a + '                    company_uuid: String(userData.company_uuid), ' + M + '\n')

    # ── routes ──────────────────────────────────────────────────────────
    a = "        this.router.post(`${this.path}dnc/sync-ftc`, (0, Validator_1.default)(Dnc_1.syncFtcDncValidation, 'body'), (0, exports.asyncHandler)(this.dnc.syncFtcDnc));"
    add("routes: sync-ftc secured, removal log, stats", "./src/routes/api.ts", a, (
        "        /* " + MARK + ": dnc/sync-ftc (was open: no Auth) now needs a signed-in owner or supervisor; plus dnc/removal-log/list and dnc/stats. */\n"
        "        " + H + ".register(this.router, this.path, {\n"
        "            Auth: Auth_1.Auth,\n"
        "            Validator: Validator_1.default,\n"
        "            schemas: Dnc_1,\n"
        "            roleColumn: __webpack_require__('./src/constants/workdayPermissions.ts').workdayColumnForRole,\n"
        "            getMainDB: () => __webpack_require__('./src/config/DatabaseManager.ts').default.getInstance().getMainDB(),\n"
        "            getTenantDB: (user) => __webpack_require__('./src/repositories/BaseTenantRepository.ts').BaseTenantRepository.getTenantDBFromUser(user),\n"
        "            DncRepository: () => __webpack_require__('./src/repositories/DncRepository.ts').DncRepository,\n"
        "        });"))
    return E


def module_spans(text):
    """[(name, start, end)] of every module's eval string in the file."""
    spans = []
    pos = 0
    head = '/***/ "'
    while True:
        h = text.find(head, pos)
        if h < 0:
            break
        name_end = text.find('"', h + len(head))
        name = text[h + len(head):name_end]
        nxt = text.find(head, name_end)
        limit = nxt if nxt >= 0 else len(text)
        e = text.find('eval("', name_end, limit)
        if e >= 0:
            i = e + len('eval(')
            j = i + 1
            while j < len(text):
                if text[j] == '\\':
                    j += 2
                    continue
                if text[j] == '"':
                    break
                j += 1
            spans.append((name, i, j + 1))
        pos = name_end
    return spans


def module_of(spans, at):
    for name, s, e in spans:
        if s <= at < e:
            return name
    return None


def modules_compile(text):
    probe = "new (require('vm').Script)(require('fs').readFileSync(0,'utf8'))"
    names = []
    for name, s, e in module_spans(text):
        chunk = text[s:e]
        if MARK not in chunk:
            continue
        try:
            code = json.loads(chunk)
        except ValueError as err:
            return False, "%s: module string is not decodable: %s" % (name, err), names
        res = subprocess.run(["node", "-e", probe], input=code, capture_output=True, text=True)
        if res.returncode != 0:
            return False, "%s: %s" % (name, (res.stderr or "").strip()[:400]), names
        names.append(name)
    return bool(names), "" if names else "no module carries the marker", names


def main():
    if len(sys.argv) != 4 or sys.argv[3] not in ("--check", "--apply", "--revert"):
        print(__doc__)
        return 2
    bundle, helper, mode = sys.argv[1], sys.argv[2], sys.argv[3]
    text = open(bundle, encoding="utf-8").read()
    plan = edits(helper)
    for name, _, anchor, replacement in plan:
        for part in (replacement.replace(anchor, ""),):
            if '"' in part or '\\' in part:
                print("BUG: edit %s inserts a double quote or backslash" % name)
                return 1

    if mode == "--revert":
        if MARK not in text:
            print("not patched (%s absent) - nothing to revert" % MARK)
            return 0
        new = text
        for name, _, anchor, replacement in plan:
            n = new.count(raw(replacement))
            if n != 1:
                print("STOPPING: edit '%s' found %d times, expected 1 - cannot take it out exactly" % (name, n))
                return 1
            new = new.replace(raw(replacement), raw(anchor), 1)
        if MARK in new:
            print("STOPPING: the marker is still present after taking the edits out")
            return 1
        with open(bundle, "w", encoding="utf-8") as fh:
            fh.write(new)
        print("reverted %s (%d edits taken out)" % (bundle, len(plan)))
        return 0

    if MARK in text:
        print("already patched (%s present)" % MARK)
        return 0
    spans = module_spans(text)
    for name, module, anchor, _ in plan:
        r = raw(anchor)
        n = text.count(r)
        if n != 1:
            print("STOPPING: anchor '%s' found %d times, expected 1 - the bundle is not the one this patch was written for" % (name, n))
            return 1
        where = module_of(spans, text.find(r))
        if where != module:
            print("STOPPING: anchor '%s' is in %s, expected %s" % (name, where, module))
            return 1
    for route in ("dnc/removal-log/list`", "dnc/stats`"):
        if route in text:
            print("STOPPING: a %s route is already registered by something else" % route.rstrip("`"))
            return 1
    new = text
    for _, _, anchor, replacement in plan:
        new = new.replace(raw(anchor), raw(replacement), 1)
    ok, err, names = modules_compile(new)
    expected = sorted(set(m for _, m, _, _ in plan))
    if not ok or sorted(names) != expected:
        print("STOPPING: the patched modules do not compile (%d of %d checked): %s" % (len(names), len(expected), err))
        return 1
    if mode == "--check":
        print("would patch %s: %d edits in %d modules, all compile" % (bundle, len(plan), len(names)))
        return 0
    with open(bundle, "w", encoding="utf-8") as fh:
        fh.write(new)
    print("patched %s (%d edits, %d modules compile)" % (bundle, len(plan), len(names)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
