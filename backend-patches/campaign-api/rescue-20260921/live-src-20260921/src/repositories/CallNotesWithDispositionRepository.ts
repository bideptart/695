{
var __createBinding = (this && this.__createBinding) || (Object.create ? (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    var desc = Object.getOwnPropertyDescriptor(m, k);
    if (!desc || ("get" in desc ? !m.__esModule : desc.writable || desc.configurable)) {
      desc = { enumerable: true, get: function() { return m[k]; } };
    }
    Object.defineProperty(o, k2, desc);
}) : (function(o, m, k, k2) {
    if (k2 === undefined) k2 = k;
    o[k2] = m[k];
}));
var __setModuleDefault = (this && this.__setModuleDefault) || (Object.create ? (function(o, v) {
    Object.defineProperty(o, "default", { enumerable: true, value: v });
}) : function(o, v) {
    o["default"] = v;
});
var __importStar = (this && this.__importStar) || function (mod) {
    if (mod && mod.__esModule) return mod;
    var result = {};
    if (mod != null) for (var k in mod) if (k !== "default" && Object.prototype.hasOwnProperty.call(mod, k)) __createBinding(result, mod, k);
    __setModuleDefault(result, mod);
    return result;
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.CallNotesWithDispositionRepository = void 0;
const DatabaseManager_1 = __importDefault(__webpack_require__(/*! @/config/DatabaseManager */ "./src/config/DatabaseManager.ts"));
const HttpException_1 = __webpack_require__(/*! @/exceptions/HttpException */ "./src/exceptions/HttpException.ts");
const mongoose_1 = __importStar(__webpack_require__(/*! mongoose */ "mongoose"));
const BaseTenantRepository_1 = __webpack_require__(/*! ./BaseTenantRepository */ "./src/repositories/BaseTenantRepository.ts");
const NatsController_1 = __webpack_require__(/*! @/nats/NatsController */ "./src/nats/NatsController.ts");
/* helpers/ScriptAnswers (tsc output, inlined: the bundle has no module for it) */
const ScriptAnswers_1 = (() => {
    const exports = {};
/* Script answers: what the agent filled into a call script's questions.
 *
 * The web app sends them with the disposition as `script_answers`, an object
 * of question key -> answer. They are kept on the call's notes/disposition
 * row and, on a campaign call, on the campaign lead as well. Both writes
 * MERGE: each key becomes its own dotted $set path, so a second call for the
 * same lead adds its answers to the record and never wipes an earlier call's.
 *
 * Pure functions, no I/O, so the bundle-smoke test can prove them on the
 * exact text that ships. */
Object.defineProperty(exports, "__esModule", { value: true });
exports.scriptAnswersSetFields = exports.cleanScriptAnswers = exports.SCRIPT_ANSWER_MAX_TEXT = exports.SCRIPT_ANSWER_MAX_KEYS = exports.SCRIPT_ANSWER_KEY = void 0;
exports.SCRIPT_ANSWER_KEY = /^[a-z][a-z0-9_]{0,63}$/;
exports.SCRIPT_ANSWER_MAX_KEYS = 50;
exports.SCRIPT_ANSWER_MAX_TEXT = 500;
/* The answers as the record should hold them: known-shaped keys only, text
   trimmed and capped, numbers finite, booleans as booleans, null kept (an
   agent may clear an earlier answer). Anything else is dropped. Returns null
   when nothing usable was sent, so the caller writes nothing at all. */
const cleanScriptAnswers = (raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw))
        return null;
    const out = {};
    let count = 0;
    for (const [key, value] of Object.entries(raw)) {
        if (!exports.SCRIPT_ANSWER_KEY.test(key))
            continue;
        if (count >= exports.SCRIPT_ANSWER_MAX_KEYS)
            break;
        let cleaned;
        if (value === null || value === undefined)
            cleaned = null;
        else if (typeof value === "boolean")
            cleaned = value;
        else if (typeof value === "number") {
            if (!Number.isFinite(value))
                continue;
            cleaned = value;
        }
        else if (typeof value === "string")
            cleaned = value.trim().slice(0, exports.SCRIPT_ANSWER_MAX_TEXT);
        else
            continue;
        out[key] = cleaned;
        count += 1;
    }
    return count > 0 ? out : null;
};
exports.cleanScriptAnswers = cleanScriptAnswers;
/* The $set fragment that merges these answers into a document's
   `script_answers` field: {"script_answers.consent": true, ...}. Spread it
   into an existing $set; no $unset, no replacement of the whole object. */
const scriptAnswersSetFields = (answers) => {
    const fields = {};
    if (!answers)
        return fields;
    for (const [key, value] of Object.entries(answers)) {
        fields[`script_answers.${key}`] = value;
    }
    return fields;
};
exports.scriptAnswersSetFields = scriptAnswersSetFields;

    return exports;
})();
class CallNotesWithDispositionRepository extends BaseTenantRepository_1.BaseTenantRepository {
    static async callNoteList(requestData, userData) {
        try {
            const tenantDB = await this.getTenantDBFromUser(userData);
            const CallNotesWithDispositionModel = tenantDB.models.call_notes_with_disposition;
            const page = requestData.page ?? 1;
            const limit = requestData.limit ?? 10;
            const skip = (page - 1) * limit;
            const sort = requestData.sort ?? { key: "created_at", desc: true };
            const sortKey = sort.key || "created_at";
            const sortOrder = sort.desc ? -1 : 1;
            const phone = requestData?.phone ?? "all";
            const search = requestData?.search ?? null;
            /* A row is worth listing when it carries a note, or when a call
               script's answers were saved with it and nothing else. */
            const match = {
                $or: [
                    { "notes.0": { $exists: true } },
                    { "script_answers": { $exists: true, $nin: [null, {}] } },
                ]
            };
            match.contactPhone = phone;
            if (search) {
                match.name = {
                    $regex: search,
                    $options: "i",
                };
            }
            const totalItems = await CallNotesWithDispositionModel.countDocuments(match);
            const rows = await CallNotesWithDispositionModel.find(match)
                .sort({ [sortKey]: sortOrder })
                .skip(skip)
                .limit(limit)
                .lean();
            const totalPages = Math.ceil(totalItems / limit);
            return {
                limit,
                currentPage: page,
                totalItems,
                totalPages,
                rows,
            };
        }
        catch (error) {
            throw new HttpException_1.HttpException(422, error.message);
        }
    }
    static async callNoteDispositionSave(requestData, userData) {
        const tenantDB = await this.getTenantDBFromUser(userData);
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const CallNotesWithDispositionModel = tenantDB.models.call_notes_with_disposition;
        const UserSessionModel = mainDB.models.user_session;
        const LiveCallModel = mainDB.models.LiveCall;
        try {
            const trimmedContactName = typeof requestData?.contactName === "string" ? requestData.contactName.trim() : null;
            const hasUsableContactName = Boolean(trimmedContactName && !/^\+?[\d\s().-]+$/.test(trimmedContactName));
            const safeContactName = hasUsableContactName ? trimmedContactName : null;
            const trimmedContactEmail = requestData?.contactEmail?.trim() || null;
            const trimmedNoteText = requestData?.note?.note?.trim();
            const hasValidNote = Boolean(trimmedNoteText);
            if (requestData?.contactId && requestData?.contactId !== '') {
                if (!mongoose_1.Types.ObjectId.isValid(requestData?.contactId) && requestData?.contactId) {
                    throw new HttpException_1.HttpException(422, `The provided Contact ID is invalid.`);
                }
            }
            if (requestData?.campaignNumberId && requestData?.campaignNumberId !== '') {
                if (!mongoose_1.Types.ObjectId.isValid(requestData?.campaignNumberId) && requestData?.campaignNumberId) {
                    throw new HttpException_1.HttpException(422, `The provided Campaign number Id is invalid.`);
                }
            }
            const filter = {
                contactPhone: requestData.contactPhone
            };
            if (requestData.sipCallId) {
                filter.sipCallId = requestData.sipCallId;
            }
            /* mcm:disposition-agent-name:v1 - CC-13: who chose the wrap-up code.

               `disposition` is cast through AgentDispositionSchema, which
               declares `fullName` and `user_uuid`. Every client sends `name`
               and `uuid`, so mongoose dropped both on the way in and only the
               extension was stored: a supervisor reading back who labelled a
               call saw a number, not a person, and for a reassigned extension
               not reliably even that.

               Mapped here, at the single writer, so every client is fixed at
               once. Nothing is renamed, so nothing already stored is orphaned.
               The wire contract is unchanged: the Joi schema in front of this
               route requires `name` and `uuid` and rejects unknown keys, so
               asking clients for the schema's names would 422 every save.

               Order of preference: what the payload already calls by the
               schema's names, then what it calls by the wire's names, then the
               authenticated caller from the gateway headers - which a client
               cannot get wrong or leave out. A payload that already uses
               fullName/user_uuid passes through untouched.

               `campaign_number.disposition` further down is deliberately NOT
               touched: it is an untyped Object whose readers expect `name`. */
            const textOf = (value) => (typeof value === "string" ? value.trim() : "");
            const callerFullName = [textOf(userData?.first_name), textOf(userData?.last_name)]
                .filter(Boolean)
                .join(" ")
                .trim() || textOf(userData?.username) || textOf(userData?.email);
            const namedDisposition = (() => {
                const given = requestData?.disposition;
                if (!given || typeof given !== "object" || Array.isArray(given))
                    return given;
                const out = { ...given };
                const agentName = textOf(out.fullName) || textOf(given.name) || callerFullName;
                const agentUuid = textOf(out.user_uuid) || textOf(given.uuid) || textOf(userData?.user_uuid);
                if (agentName)
                    out.fullName = agentName;
                if (agentUuid)
                    out.user_uuid = agentUuid;
                return out;
            })();
            let notesDispositionUpdate = {
                company_uuid: userData.company_uuid,
                disposition: namedDisposition,
                source: requestData.source,
                contactId: requestData?.contactId || null,
                queueUuid: requestData?.queueUuid || null,
                campaignNumberId: requestData?.campaignNumberId || null,
                callbackScheduledDate: requestData?.callbackScheduledDate || null,
                client_uuid: requestData?.client_uuid || null,
                wrap_up_start_time: requestData?.wrap_up_start || null,
                wrap_up_end_time: requestData?.wrap_up_end || null,
                contactName: safeContactName,
                contactPhone: requestData?.contactPhone || null,
                contactEmail: trimmedContactEmail,
            };
            if (requestData?.serviceDetail?.uuid)
                notesDispositionUpdate.serviceDetail = requestData?.serviceDetail;
            /* script-answers-report:scriptId:begin */
            /* The script the agent had open, when the screen says so. Never
               cleared by a later save that does not name one. */
            const scriptIdGiven = String(requestData?.scriptId ?? "").trim();
            if (/^[0-9a-fA-F]{24}$/.test(scriptIdGiven))
                notesDispositionUpdate.scriptId = scriptIdGiven;
            /* script-answers-report:scriptId:end */
            /* Script answers merge key by key into what the row already
               holds; a save without answers leaves earlier ones alone. */
            const scriptAnswers = (0, ScriptAnswers_1.cleanScriptAnswers)(requestData?.script_answers);
            const update = {
                $set: { ...notesDispositionUpdate, ...(0, ScriptAnswers_1.scriptAnswersSetFields)(scriptAnswers) }
            };
            if (hasValidNote) {
                update.$push = {
                    notes: {
                        $each: [{
                                ...requestData.note,
                                note: trimmedNoteText
                            }]
                    }
                };
            }
            if (["PREVIEW", "PROGRESSIVE", "PREDICTIVE", "QUEUE"].includes(requestData?.serviceDetail?.type)) {
                await LiveCallModel.updateOne({
                    $or: [
                        { call_uuid: requestData.sipCallId },
                        { b_leg_uuid: requestData.sipCallId }
                    ]
                }, { $set: { wrap_time_sec: (requestData?.wrap_up_end) ? requestData?.wrap_up_end : requestData?.wrap_time_sec || 0 } }, { runValidators: true });
            }
            const options = {
                upsert: true,
                returnDocument: "after",
                setDefaultsOnInsert: true
            };
            await CallNotesWithDispositionModel.findOneAndUpdate(filter, update, options);
            if (requestData?.campaignNumberId && requestData?.campaignNumberId !== '') {
                const tenantDB = await this.getTenantDBFromUser(userData);
                const CampaignNumberModel = tenantDB.models.campaign_number;
                const filter = {
                    _id: new mongoose_1.default.Types.ObjectId(requestData?.campaignNumberId)
                };
                let campaignSavePayload = {
                    company_uuid: String(userData.company_uuid),
                    //_id: new mongoose.Types.ObjectId(requestData?.campaignNumberId) || null,
                    contactEmail: String(trimmedContactEmail),
                };
                // Do not overwrite the campaign contact name with a phone number
                // or with the string "null" when the request has no usable name.
                if (safeContactName) {
                    campaignSavePayload.contactName = safeContactName;
                }
                if (requestData?.callbackScheduledDate) {
                    campaignSavePayload.startExecutionDate = requestData?.callbackScheduledDate;
                    campaignSavePayload.requestStatus = "CALLBACK_SCHEDULED";
                    /* "Call me back" belongs to this agent; "anyone on the
                       team" belongs to nobody. Only a booking says so. */
                    const callbackOwner = String(requestData?.callbackOwner || "").toUpperCase();
                    if (callbackOwner === "ME") {
                        campaignSavePayload.ownerExtension = String(userData?.extension || "").trim() || null;
                    }
                    else if (callbackOwner === "ANYONE") {
                        campaignSavePayload.ownerExtension = null;
                    }
                }
                if (requestData?.disposition) {
                    campaignSavePayload.disposition = requestData?.disposition || null;
                }
                /* The same answers land on the lead, merged the same way, so
                   the lead record shows everything ever answered for it. */
                const update = {
                    $set: { ...campaignSavePayload, ...(0, ScriptAnswers_1.scriptAnswersSetFields)(scriptAnswers) }
                };
                if (hasValidNote) {
                    update.$push = {
                        notes: {
                            $each: [{
                                    ...requestData.note,
                                    note: trimmedNoteText
                                }]
                        }
                    };
                }
                const options = {
                    upsert: true,
                    returnDocument: "after",
                    setDefaultsOnInsert: true
                };
                await CampaignNumberModel.findOneAndUpdate(filter, update, options);
            }
            NatsController_1.NatsController.publishEvent("callcenter.events", {
                type: "agent-wrapup-ended",
                source: "ui",
                call_uuid: requestData?.sipCallId || "",
                sip_call_id: requestData?.sipCallId || "",
                agent_name: `${userData.extension}@${userData.domain}`,
                agent_extension: userData.extension,
                domain: userData.domain,
                queue: requestData?.queueUuid || "",
                wrapUpEndDate: requestData?.wrap_up_end,
            });
            /* 8.3: the duty row must learn the wrap-up ended too. The picker owns
               wrapup_ended_at; nobody relayed the event above to it. Fire and
               forget - a picker outage never makes a note fail to save. */
            try {
                void fetch("http://127.0.0.1:9006/api/callcenter/agents/wrapup-end", {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ extension: userData.extension, domain: userData.domain, queue_id: requestData?.queueUuid || "" }),
                    signal: AbortSignal.timeout(2000),
                }).catch((e) => console.warn("[wrapup-end] picker not told:", e?.message || e));
            }
            catch (e) {
                console.warn("[wrapup-end] picker not told:", e?.message || e);
            }
            return { messages: "Note saved successfully." };
        }
        catch (error) {
            console.error(error);
            throw new HttpException_1.HttpException(422, error.message);
        }
    }
}
exports.CallNotesWithDispositionRepository = CallNotesWithDispositionRepository;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/repositories/CallNotesWithDispositionRepository.ts?
}