/* mcm:queue-callbacks:v1 — in-queue callbacks, list and cancel.
 *
 *   queue/callbacks/list    who is holding a place to be called back (Call Queue > Callbacks)
 *   queue/callbacks/cancel  a supervisor withdrawing one
 *
 * This file is the readable source. The patcher escapes it into the webpack
 * module wrapper the running bundle uses; it is never shipped as-is.
 *
 * Ported, logic unchanged, from the campaign-api that ran on 104.194.8.181
 * (rescued live source, backend-patches/campaign-api/rescue-20260921/live-src-20260921:
 * config/ModelLoader.ts QueueCallbackModel, repositories/QueueRepository.ts
 * listCallbacks/cancelCallback, controllers/QueueController.ts, schemas/queue.ts
 * queueCallbackCancelValidation). 104.131.68.96 came up without any of it.
 *
 * The one structural difference: 181 registered the model in loadMainModels.
 * Here the model is registered on first use, on the same main connection, so
 * ModelLoader is not touched and nothing else in the bundle changes.
 *
 * The queue picker (queue-agent-service) writes these rows and owns their shape;
 * this side only lists them and closes them.
 */
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.cancelCallback = exports.listCallbacks = exports.queueCallbackCancelValidation = exports.QueueCallbackSchema = void 0;

const __importDefault = (mod) => (mod && mod.__esModule) ? mod : { "default": mod };
const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
const joi_1 = __importDefault(__webpack_require__(/*! joi */ "joi"));
const DatabaseManager_1 = __importDefault(__webpack_require__(/*! @/config/DatabaseManager */ "./src/config/DatabaseManager.ts"));
const HttpException_1 = __webpack_require__(/*! @/utils/HttpException */ "./src/utils/HttpException.ts");
const ResponseModel_1 = __webpack_require__(/*! @/base/ResponseModel */ "./src/base/ResponseModel.ts");
const BaseController_1 = __webpack_require__(/*! @/base/BaseController */ "./src/base/BaseController.ts");
const ApiErrors_1 = __webpack_require__(/*! @/constants/ApiErrors */ "./src/constants/ApiErrors.ts");

/* strict:false keeps any field a newer picker adds, and there is no version
   key because the picker never expects one. (181, QueueCallbackModel) */
exports.QueueCallbackSchema = new mongoose_1.Schema({
    _id: { type: String, required: true },
    queue_id: { type: String, required: true, index: true },
    queue_name: { type: String, default: '' },
    queue_exten: { type: String, default: '' },
    domain: { type: String, default: '' },
    company_uuid: { type: String, default: '', index: true },
    number: { type: String, default: '' },
    caller_name: { type: String, default: '' },
    caller_number: { type: String, default: '' },
    did: { type: String, default: '' },
    requested_at: { type: Number, default: 0 },
    first_seen: { type: Number, default: 0 },
    position_at_request: { type: Number, default: 0 },
    wait_so_far: { type: Number, default: 0 },
    skills: { type: [String], default: [] },
    priority: { type: Number, default: 5 },
    status: { type: String, default: 'pending', index: true },
    attempts: { type: Number, default: 0 },
    max_attempts: { type: Number, default: 3 },
    retry_after_seconds: { type: Number, default: 900 },
    expires_at: { type: Number, default: 0 },
    next_attempt_at: { type: Number, default: 0 },
    last_attempt_at: { type: Number, default: 0 },
    dial_deadline: { type: Number, default: 0 },
    original_call_uuid: { type: String, default: '' },
    return_call_uuid: { type: String, default: '' },
    return_sip_call_id: { type: String, default: '' },
    agent: { type: String, default: '' },
    outcome: { type: String, default: '' },
    by: { type: String, default: '' },
    updated_at: { type: Number, default: 0 },
}, { strict: false, versionKey: false, collection: 'queue_callbacks', autoIndex: false });
exports.QueueCallbackSchema.index({ company_uuid: 1, status: 1, first_seen: 1 });

/* Withdrawing an in-queue callback by its id (the picker's own uuid). (181, schemas/queue.ts) */
exports.queueCallbackCancelValidation = joi_1.default.object().options({ abortEarly: false }).keys({
    id: joi_1.default.string().trim().min(8).max(64).required(),
});

const OPEN = ["pending", "dialing", "answered"];

/* The same main connection every other repository uses; the model is added to
   it once, the first time it is needed. */
const callbackModel = async () => {
    const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
    return mainDB.models.queue_callbacks || mainDB.model("queue_callbacks", exports.QueueCallbackSchema);
};

/**
 * Callers who asked to be called back and are still holding a place on
 * this company's queues, oldest place first. Read from the ledger the
 * queue picker keeps (queue_callbacks): pending, being rung, or answered
 * and back in the queue. `queue_uuid` narrows it to one queue.
 */
const listCallbacksData = async (request, userData) => {
    try {
        const model = await callbackModel();
        const query = {
            company_uuid: userData?.company_uuid,
            status: { $in: OPEN },
        };
        const queueUuid = String(request?.queue_uuid || "").trim();
        if (queueUuid)
            query.queue_id = queueUuid;
        const rows = await model.find(query).sort({ first_seen: 1, _id: 1 }).limit(500).lean();
        const now = Math.floor(Date.now() / 1000);
        const list = rows.map((row) => ({
            id: String(row._id),
            queue_uuid: String(row.queue_id || ""),
            queue_name: String(row.queue_name || ""),
            number: String(row.number || ""),
            caller_name: String(row.caller_name || ""),
            status: String(row.status || ""),
            requested_at: Number(row.requested_at) || 0,
            first_seen: Number(row.first_seen) || 0,
            position_at_request: Number(row.position_at_request) || 0,
            wait_so_far: Number(row.wait_so_far) || 0,
            /* Seconds since the original call joined: what a live caller in
               the same place would show as their wait. */
            holding_for: Math.max(0, now - (Number(row.first_seen) || Number(row.requested_at) || now)),
            attempts: Number(row.attempts) || 0,
            max_attempts: Number(row.max_attempts) || 0,
            next_attempt_at: Number(row.next_attempt_at) || 0,
            expires_at: Number(row.expires_at) || 0,
            outcome: String(row.outcome || ""),
        }));
        const by_queue = {};
        list.forEach((row) => {
            by_queue[row.queue_uuid] = (by_queue[row.queue_uuid] || 0) + 1;
        });
        return { count: list.length, by_queue, rows: list };
    }
    catch (error) {
        throw new HttpException_1.HttpException(422, `${error?.message}`);
    }
};

/**
 * A supervisor withdraws a callback: the picker never rings it. Only this
 * company's own, and only while it is still open; the row is kept, marked
 * cancelled, so the report can still count the request.
 */
const cancelCallbackData = async (request, userData) => {
    try {
        const id = String(request?.id || "").trim();
        if (!id)
            throw new HttpException_1.HttpException(422, "A callback id is required.");
        const model = await callbackModel();
        const now = Math.floor(Date.now() / 1000);
        const result = await model.updateOne({ _id: id, company_uuid: userData?.company_uuid, status: { $in: OPEN } }, { $set: { status: "cancelled", outcome: "cancelled", by: String(userData?.user_uuid || ""), dial_deadline: 0, updated_at: now } });
        if (!result?.matchedCount)
            throw new HttpException_1.HttpException(404, "No open callback with that id.");
        return { id, status: "cancelled" };
    }
    catch (error) {
        throw new HttpException_1.HttpException(error?.status || 422, `${error?.message}`);
    }
};

/* Response and error shapes exactly as QueueController answered on 181:
   200 ResponseModel{success,data:{message,result}}; errors through
   BaseController.handleError, ServerError when no status is attached. */
const base = new BaseController_1.BaseController();
const handler = (work) => async (request, response) => {
    try {
        const result = await work(request?.body, request?.user);
        return response.status(200).send(new ResponseModel_1.ResponseModel({
            success: true,
            data: {
                message: "Success",
                result
            }
        }));
    }
    catch (error) {
        if (base.isNull(error.status)) {
            return base.handleError(ApiErrors_1.ApiErrors.ServerError, error, response);
        }
        else {
            return base.handleError(error, error, response);
        }
    }
};

exports.listCallbacks = handler(listCallbacksData);
exports.cancelCallback = handler(cancelCallbackData);
