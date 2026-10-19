#!/usr/bin/env python3
"""MCM_CAMPAIGN_TEAM_LEADS_V1 - team changes without a re-save, lead actions,
import history and compliance counts, in campaign-api's bundle.

    python3 patch_bundle.py <bundle> <helper-path> --check    # say what would change
    python3 patch_bundle.py <bundle> <helper-path> --apply    # write it
    python3 patch_bundle.py <bundle> <helper-path> --revert   # take exactly these edits out again

The bundle is webpack's "eval" output: each module's code is a JSON string
inside eval("..."). The anchors below are written as the DECODED module code
and encoded the way webpack does (JSON.stringify), so what is searched for in
the file is exactly what is in it. Every inserted text is plain ASCII without
double quotes or backslashes, so it reads the same in both forms.

12 edits in 5 modules, all anchored on original campaign-api code: none on
another patch's text, and none on (or inside) an anchor of
MCM_CAMPAIGN_RULES_V1 (apply-campaign-rules.sh, not applied when this was
written). So this applies with or without MCM_CAMPAIGN_RULES_V1,
MCM_DIALER_LIVE_PHONE_V1, MCM_CAMPAIGN_CALLBACKS_V1, MCM_SCRIPT_ANSWERS_V1,
MCM_SCRIPT_ANSWERS_REPORT_V1, MCM_DIALER_READY_AGENTS_V1,
MCM_CAMPAIGN_TARGETED_V1, MCM_ANALYTICS_WIRING_V1 and MCM_SIP_CONTACT_V1, and
their rollbacks by edit do not touch it (proved in test/orders.test.cjs for
the rules kit, both ways round).

Each anchor must occur exactly once in the file, inside the module it belongs
to, and must not contain another patch's marker, or nothing is written. After
patching, every module string that carries the marker is decoded and compiled
by Node (vm.Script).

--revert replaces each inserted text with its original anchor (each must
occur exactly once), so it does not depend on the order other patches were
applied in.
"""
import json
import subprocess
import sys

MARK = "MCM_CAMPAIGN_TEAM_LEADS_V1"
ROUTES = ("members/update`", "members/move`", "members/join-self`", "lead/reset-attempts`", "lead/assign`",
          "lead/callback`", "lead/call-now`", "lead/campaign-state`", "import/list`", "dnc/prevented-today`")


def raw(s):
    """Decoded module code -> the text as it stands in the bundle file."""
    return json.dumps(s, ensure_ascii=False)[1:-1]


def edits(helper):
    H = "require('" + helper + "')"
    M = "/* " + MARK + " */"
    GM = "() => __webpack_require__('./src/config/DatabaseManager.ts').default.getInstance().getMainDB()"
    E = []

    def add(name, module, anchor, replacement):
        E.append((name, module, anchor, replacement))

    def skip(indent, reason, campaign, company, tz, lead):
        tzpart = (", timezone: " + tz) if tz else ""
        return (indent + "try { " + H + ".noteSkip('" + reason + "', { campaignId: String(" + campaign + "), company_uuid: String(" + company + ")"
                + tzpart + ", leadId: String(" + lead + ") }, " + GM + "); } catch (mcmError) { } " + M + "\n")

    # ── routes ──────────────────────────────────────────────────────────
    a = ("        this.router.post(`${this.path}compliance/report`, (0, Validator_1.default)(Compliance_1.complianceReportValidation, 'body'), "
         "Auth_1.Auth, (0, exports.asyncHandler)(this.statistics.complianceReport));\n")
    add("routes: team, leads, import history, prevented today", "./src/routes/api.ts", a, a + (
        "        /* " + MARK + ": members/update|move|join-self, lead/reset-attempts|assign|callback|call-now|campaign-state, import/list, dnc/prevented-today. */\n"
        "        try {\n"
        "            " + H + ".register(this.router, this.path, {\n"
        "                Auth: Auth_1.Auth,\n"
        "                mongoose: __webpack_require__('mongoose'),\n"
        "                roleColumn: __webpack_require__('./src/constants/workdayPermissions.ts').workdayColumnForRole,\n"
        "                getMainDB: " + GM + ",\n"
        "                getTenantDB: (user) => __webpack_require__('./src/repositories/BaseTenantRepository.ts').BaseTenantRepository.getTenantDBFromUser(user),\n"
        "                CampaignRepository: () => __webpack_require__('./src/repositories/CampaignRepository.ts').CampaignRepository,\n"
        "                pacing: () => __webpack_require__('./src/services/dialer/pacing.ts'),\n"
        "                jurisdictions: () => __webpack_require__('./src/services/dialer/jurisdictions.ts'),\n"
        "                publish: (subject, payload) => __webpack_require__('./src/nats/NatsController.ts').NatsController.publishEvent(subject, payload),\n"
        "            });\n"
        "        }\n"
        "        catch (mcmError) {\n"
        "            console.error('[" + MARK + "] routes not registered:', mcmError && mcmError.message);\n"
        "        }\n"))

    # ── compliance report ───────────────────────────────────────────────
    a = ("            daysOverCap: byDay.filter((r) => r.overCap).length,\n"
         "        };\n")
    add("compliance report: held-back counts", "./src/repositories/ComplianceRepository.ts", a, (
        "            daysOverCap: byDay.filter((r) => r.overCap).length,\n"
        "            /* " + MARK + ": leads held back (calling hours, consent, do-not-call): totals.outsideHours / heldNoConsent / dncBlocked, byCampaign, skipsByDay. */\n"
        "            ...(await (async () => { try { return await " + H + ".complianceSkips({ from: from.format('YYYY-MM-DD'), to: to.format('YYYY-MM-DD'), campaignId: request?.campaignId, totals }, userData, " + GM + "); } catch (mcmError) { return {}; } })()),\n"
        "        };\n"))

    # ── import history (campaign-api lead/upload) ───────────────────────
    a = "        const leadSuccessionObj = { success: 0, fail: 0, duplicate: 0 };\n"
    add("lead upload: started at", "./src/repositories/LeadRepository.ts", a,
        a + "        const mcmImportStartedAt = new Date(); " + M + "\n")

    a = ("        finally {\n"
         "            try {\n"
         "                if (filePath && fs.existsSync(filePath)) {\n")
    add("lead upload: import history row", "./src/repositories/LeadRepository.ts", a, (
        "        finally {\n"
        "            /* " + MARK + ": one row in the import history (never throws). */\n"
        "            try { await " + H + ".logLeadImport({ filePath, userData, groupId, stats: leadSuccessionObj, startedAt: mcmImportStartedAt }, "
        "{ getMainDB: " + GM + ", getTenantDB: () => this.getTenantDBFromUser(userData), ObjectId: mongoose_1.default.Types.ObjectId }); } catch (mcmError) { }\n"
        "            try {\n"
        "                if (filePath && fs.existsSync(filePath)) {\n"))

    # ── the server dialler (progressive / predictive) ───────────────────
    a = ("            if (isDnc) {\n"
         "                await campaignNumberModel.updateOne({ _id: candidate._id }, { $set: { isDnc: true } });\n")
    add("engine: do-not-call hold", "./src/services/dialer/DialerEngine.ts", a,
        a + skip("                ", "dnc", "campaign._id", "campaign.company_uuid", "campaign.timezone", "candidate._id"))

    a = '                await campaignNumberModel.updateOne({ _id: candidate._id, requestStatus: candidate.requestStatus }, { $set: { requestStatus: "NO_CONSENT", dialerHeldReason: "No consent on file" } });\n'
    add("engine: no-consent hold", "./src/services/dialer/DialerEngine.ts", a,
        a + skip("                ", "consent", "campaign._id", "campaign.company_uuid", "campaign.timezone", "candidate._id"))

    a = "                await campaignNumberModel.updateOne({ _id: candidate._id, requestStatus: candidate.requestStatus }, { $set: { startExecutionDate: heldUntil, dialerHeldReason: window.reason } });\n"
    add("engine: calling-hours hold", "./src/services/dialer/DialerEngine.ts", a,
        a + skip("                ", "hours", "campaign._id", "campaign.company_uuid", "campaign.timezone", "candidate._id"))

    # ── the Preview hand-out ────────────────────────────────────────────
    a = ("                    if (isDnc) {\n"
         "                        // Persist the DNC flag for future reads and skip this lead.\n"
         "                        await CampaignNumberModel.updateOne({ _id: candidateLead._id }, { $set: { isDnc: true } });\n")
    add("preview: do-not-call hold", "./src/repositories/CampaignRepository.ts", a,
        a + skip("                        ", "dnc", "campaignObjectId", "userData?.company_uuid", "previewCampaign?.timezone", "candidateLead._id"))

    a = ("                        await CampaignNumberModel.updateOne({ _id: candidateLead._id }, {\n"
         "                            $set: {\n"
         "                                startExecutionDate: heldUntil,\n"
         "                                dialerHeldReason: contactWindow.reason,\n"
         "                            },\n"
         "                        });\n")
    add("preview: calling-hours hold", "./src/repositories/CampaignRepository.ts", a,
        a + skip("                        ", "hours", "campaignObjectId", "userData?.company_uuid", "previewCampaign?.timezone", "candidateLead._id"))

    a = "        const [eligibleLeadCount, activeAgentCount] = await Promise.all([\n"
    add("preview: no-consent holds (sampled)", "./src/repositories/CampaignRepository.ts", a, (
        "        /* " + MARK + ": the due leads this campaign's consent rule keeps from agents, counted (sampled; never throws). */\n"
        "        if (previewCampaign?.require_consent === true) { try { " + H + ".noteConsentHeld(CampaignNumberModel, { campaignId: String(campaignObjectId), campaignObjectId, "
        "company_uuid: String(userData?.company_uuid), timezone: previewCampaign?.timezone }, " + GM + "); } catch (mcmError) { } }\n") + a)

    a = ("                    await CampaignNumberModel.updateOne({ _id: candidateRow?._id }, {\n"
         "                        $set: {\n"
         "                            isDnc: true,\n"
         "                            reservedTo: null,\n"
         "                            reservedAt: null,\n"
         "                            reservationExpiresAt: null,\n"
         "                        },\n"
         "                    });\n")
    add("preview: held lead turned do-not-call", "./src/repositories/CampaignRepository.ts", a,
        a + skip("                    ", "dnc", "candidateRow?.campaignId", "companyUuid", None, "candidateRow?._id"))

    a = "                await CampaignNumberModel.updateOne({ _id: candidateContact?._id }, { $set: { isDnc: true } });\n"
    add("random leads: do-not-call hold", "./src/repositories/CampaignRepository.ts", a,
        a + skip("                ", "dnc", "campaignId", "userData?.company_uuid", None, "candidateContact?._id"))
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
        part = replacement.replace(anchor, "")
        if '"' in part or '\\' in part:
            print("BUG: edit %s inserts a double quote or backslash" % name)
            return 1
        if "MCM_" in anchor:
            print("BUG: edit %s is anchored on another patch's text" % name)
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
    for route in ROUTES:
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
