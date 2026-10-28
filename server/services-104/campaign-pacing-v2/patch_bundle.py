#!/usr/bin/env python3
"""MCM_CAMPAIGN_PACING_V2 - lead order, fixed / adaptive predictive ratio and
the hold-an-agent switch, in campaign-api's bundle.

    python3 patch_bundle.py <bundle> <helper-path> --check    # say what would change
    python3 patch_bundle.py <bundle> <helper-path> --apply    # write it
    python3 patch_bundle.py <bundle> <helper-path> --revert   # take exactly these edits out again

The bundle is webpack's "eval" output: each module's code is a JSON string
inside eval("..."). Anchors are written as DECODED module code and encoded the
way webpack does (JSON.stringify), so what is searched for is exactly what is
in the file. Inserted text has no double quotes or backslashes, so it reads
the same in both forms.

11 edits in 5 modules, every anchor on original campaign-api code (none on
another patch's text), so this applies with or without the earlier
MCM_* campaign-api patches, and their rollbacks by edit do not touch it.
Each anchor must occur exactly once in the file, inside the module it belongs
to, or nothing is written. After patching, every module string carrying the
marker is decoded and compiled by Node (vm.Script).

--revert replaces each inserted text with its original anchor (each must occur
exactly once), so it does not depend on the order other patches went in.
"""
import json
import os
import subprocess
import sys

MARK = "MCM_CAMPAIGN_PACING_V2"


def raw(s):
    """Decoded module code -> the text as it stands in the bundle file."""
    return json.dumps(s, ensure_ascii=False)[1:-1]


def edits(helper):
    H = "require('" + helper + "')"
    M = "/* " + MARK + " */"
    E = []

    def add(name, module, anchor, replacement):
        E.append((name, module, anchor, replacement))

    ENGINE = "./src/services/dialer/DialerEngine.ts"
    REPO = "./src/repositories/CampaignRepository.ts"

    # -- the campaign model keeps the three settings (its dialerSetting is strict) --
    a = "\n\n\n//# sourceURL=webpack://mycountrymobile-campaign-api/./src/models/CampaignModel.ts?"
    add("campaign model", "./src/models/CampaignModel.ts", a,
        "\n/* " + MARK + ": lead_order, pacing_mode, reserve_agent_before_dial kept on save (no default: a campaign saved without them dials as before). */"
        "\n" + H + ".addDialerSettingPaths(exports.CampaignSchema);" + a)
    a = "\n\n\n//# sourceURL=webpack://mycountrymobile-campaign-api/./src/models/CampaignTemplateModel.ts?"
    add("template model", "./src/models/CampaignTemplateModel.ts", a,
        "\n/* " + MARK + ": the same three settings on a campaign template. */"
        "\n" + H + ".addDialerSettingPaths(exports.CampaignTemplateSchema);" + a)

    # -- the website is told this server honours them --
    a = '        complianceNote: hours.confirmed ? rules.note || "" : "",\n    };'
    add("calling rules: features", "./src/services/dialer/jurisdictions.ts", a,
        "        dialerFeatures: " + H + ".features(), " + M + "\n" + a)

    # -- lead order: the dialer engine --
    a = "            .sort({ startExecutionDate: 1, createdAt: 1, _id: 1 })\n            .limit(wanted * 3)"
    add("engine: lead order", ENGINE, a,
        "            .sort(" + H + ".leadSort(campaign?.dialerSetting, String(campaign?._id))) " + M + "\n            .limit(wanted * 3)")

    # -- lead order: an agent's lead buffer (Preview, Progressive by hand) --
    a = "                .sort({ startExecutionDate: 1, createdAt: 1, _id: 1 })\n                .skip(scannedCount)\n                .limit(candidateBatchSize)"
    add("agent buffer: lead order", REPO, a,
        "                .sort(" + H + ".leadSort(campaignDetail?.dialerSetting, requestData?.campaignId)) " + M + "\n                .skip(scannedCount)\n                .limit(candidateBatchSize)")
    a = "const reservedRows = await this.getNextNonDncReservedCampaignRows(CampaignNumberModel, DncNumberModel, userData?.company_uuid, reservedRowsMatch, limit);"
    add("agent buffer: pass the order", REPO, a,
        a[:-2] + ", dialerSetting); " + M)
    a = "static async getNextNonDncReservedCampaignRows(CampaignNumberModel, DncNumberModel, companyUuid, reservedRowsMatch, limit) {"
    add("agent buffer: take the order", REPO, a,
        a[:-3] + ", mcmDialerSetting) { " + M)
    a = "                .sort({ reservedAt: 1, _id: 1 })\n                .skip(scannedCount)\n                .limit(batchSize)"
    add("agent buffer: hand out in order", REPO, a,
        "                .sort(" + H + ".reservedSort(mcmDialerSetting)) " + M + "\n                .skip(scannedCount)\n                .limit(batchSize)")

    # -- fixed or adaptive predictive ratio --
    a = "            const pacing = (0, pacing_1.computeCallsPerAgent)(state.counters, settings, state.adjustment);"
    add("engine: ratio", ENGINE, a,
        "            const pacing = " + H + ".callsPerAgent(campaign?.dialerSetting, state.counters, settings, state.adjustment, pacing_1.computeCallsPerAgent, state.campaignId); " + M)
    a = "        state.belowPredictiveFloor = (0, pacing_1.predictiveFloorReached)(mode, activeAgents, settings);"
    add("engine: no floor on a fixed ratio", ENGINE, a,
        "        state.belowPredictiveFloor = " + H + ".belowFloor(campaign?.dialerSetting, (0, pacing_1.predictiveFloorReached)(mode, activeAgents, settings)); " + M)
    a = "                soonFreeAgents: state.soonFreeAgents,\n                activeAgents,\n"
    add("engine: pacing input", ENGINE, a,
        "                soonFreeAgents: state.soonFreeAgents,\n                activeAgents: " + H + ".floorAgents(campaign?.dialerSetting, activeAgents), " + M + "\n")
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
        # what this edit ADDS: the replacement minus the anchor (or minus the
        # anchor's leading part, for an edit that rewrites the anchor's end)
        added = replacement.replace(anchor, "", 1) if anchor in replacement else replacement[len(os.path.commonprefix([anchor, replacement])):]
        for part in (added,):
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
