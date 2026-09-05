"""Expose the AI Call Recap routes.

Applied to the COMPILED dist/routers/aiRoute.js on api2, alongside
dist/services/ai/AiCallRecapService.js. Anchors on the reply-suggestions
require, so patch_ai_reply_suggestions_route.py must be applied first.

Patched rather than replaced wholesale: production's aiRoute.js carries other
hand-applied fixes, and overwriting it with a source build would silently drop
any that never made it back into the repository.
"""

import io
import sys

TARGET_DEFAULT = "/var/www/prod/default-api/dist/routers/aiRoute.js"

ANCHOR = 'const AiReplySuggestionsService_1 = require("../services/ai/AiReplySuggestionsService");'

SERVICE_REQUIRE = (
    'const AiReplySuggestionsService_1 = require("../services/ai/AiReplySuggestionsService");\n'
    'const AiCallRecapService_1 = require("../services/ai/AiCallRecapService");\n'
)

ROUTE = '''
/* AI Call Recap - summary, action items, purpose and outcome for a finished
   call, read from the transcript the switch produced. Unlike the composer
   features the result is STORED, so it reads back instantly and can be
   edited. The company always comes from the session: it decides both whose AI
   budget is spent and whose call may be read. */
aiRoute.post("/call/recap", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (req, res) => {
    const auth = req.auth || {};
    try {
        const result = await AiCallRecapService_1.generateRecap({
            companyUuid: String(auth.company_uuid || "").trim(),
            websiteUuid: String(auth.website_uuid || "").trim(),
            callUuid: String(req.body?.call_uuid || "").trim(),
            transcriptFile: req.body?.transcript_file,
            force: Boolean(req.body?.force),
        });
        return res.status(200).json({ success: true, data: { message: "Success", result } });
    } catch (error) {
        return res.status(422).json({
            success: false,
            message: error?.message || "The recap could not be generated.",
            error: { code: "AI_CALL_RECAP_FAILED" },
        });
    }
}));

/* Reads a stored recap without ever calling the model, so a call history list
   can show what already exists for free. Answers 200 with recap:null when
   there is none - "not generated yet" is a normal state, not an error. */
aiRoute.post("/call/recap/get", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (req, res) => {
    const auth = req.auth || {};
    const companyUuid = String(auth.company_uuid || "").trim();
    const callUuid = String(req.body?.call_uuid || "").trim();
    try {
        const recap = (companyUuid && callUuid)
            ? await AiCallRecapService_1.getStoredRecap(companyUuid, callUuid)
            : null;
        return res.status(200).json({ success: true, data: { message: "Success", result: { recap } } });
    } catch (error) {
        return res.status(422).json({
            success: false,
            message: error?.message || "The recap could not be read.",
            error: { code: "AI_CALL_RECAP_READ_FAILED" },
        });
    }
}));

/* Saves a person's edits, and flags the recap as edited so a later
   regeneration cannot silently discard them. */
aiRoute.post("/call/recap/update", AuthMiddleware_1.default, (0, responseHelper_1.catchErrors)(async (req, res) => {
    const auth = req.auth || {};
    try {
        const result = await AiCallRecapService_1.updateRecap({
            companyUuid: String(auth.company_uuid || "").trim(),
            callUuid: String(req.body?.call_uuid || "").trim(),
            summary: req.body?.summary,
            action_items: Array.isArray(req.body?.action_items) ? req.body.action_items : undefined,
            purpose: req.body?.purpose,
            outcome: req.body?.outcome,
        });
        return res.status(200).json({ success: true, data: { message: "Success", result } });
    } catch (error) {
        return res.status(422).json({
            success: false,
            message: error?.message || "The recap could not be saved.",
            error: { code: "AI_CALL_RECAP_UPDATE_FAILED" },
        });
    }
}));
'''


def main() -> None:
    target = sys.argv[1] if len(sys.argv) > 1 else TARGET_DEFAULT
    text = io.open(target, encoding="utf-8").read()

    if "AiCallRecapService" in text:
        raise SystemExit("already applied - AiCallRecapService is referenced")

    if text.count(ANCHOR) != 1:
        raise SystemExit("anchor matched %d times, expected 1" % text.count(ANCHOR))
    text = text.replace(ANCHOR, SERVICE_REQUIRE)

    marker = "exports.default = aiRoute;"
    if marker not in text:
        marker = "exports.default ="
    at = text.rindex(marker)
    text = text[:at] + ROUTE + "\n" + text[at:]

    io.open(target, "w", encoding="utf-8").write(text)
    print("patched %s" % target)


if __name__ == "__main__":
    main()
