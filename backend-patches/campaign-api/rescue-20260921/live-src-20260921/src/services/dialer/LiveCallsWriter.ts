{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.LiveCallsWriter = void 0;
/**
 * Keeps `live_calls` (main database) true to what the switch is doing.
 *
 * Every monitoring screen, and every queue wait/talk/SLA figure, reads this
 * collection through LiveCallRepository.liveCallList. Since the legacy campaign
 * stack was retired nothing wrote to it - zero documents in every database -
 * so every one of those screens showed an empty table over a switch full of
 * calls, and every SLA number was a zero produced by joining an empty set.
 *
 * esl-manager already publishes the whole life of a call on NATS
 * (callcenter.call-start / call-ringing / call-answered / call-bridge /
 * queue-call-bridge / call-hold / call-waiting / call-end). This subscriber
 * turns that stream into one row per live call: written on the first event,
 * updated on each change of state, removed at hangup. A row is also aged out
 * by a TTL on `updated_at`, so a crash between events cannot leave a phantom
 * call on the board for ever. The mapping itself is in liveCallWrite.ts.
 */
const DatabaseManager_1 = __importDefault(__webpack_require__(/*! @/config/DatabaseManager */ "./src/config/DatabaseManager.ts"));
const NatsController_1 = __webpack_require__(/*! @/nats/NatsController */ "./src/nats/NatsController.ts");
const liveCallWrite_1 = __webpack_require__(/*! ./liveCallWrite */ "./src/services/dialer/liveCallWrite.ts");
class LiveCallsWriter {
    static started = false;
    static indexed = false;
    static async start() {
        if (this.started)
            return;
        this.started = true;
        await NatsController_1.NatsController.subscribe("callcenter.>", (subject, payload) => {
            void this.onEvent(subject, payload);
        });
        console.log("[live-calls] writer started: live_calls follows callcenter.* events");
    }
    static async model() {
        const mainDB = await DatabaseManager_1.default.getInstance().getMainDB();
        const model = mainDB?.models?.LiveCall;
        if (!model)
            return null;
        if (!this.indexed) {
            this.indexed = true;
            try {
                await model.collection.createIndex({ call_uuid: 1 }, { unique: true, name: "call_uuid_unique" });
                await model.collection.createIndex({ updated_at: 1 }, { expireAfterSeconds: liveCallWrite_1.LIVE_CALL_TTL_SECONDS, name: "updated_at_ttl" });
            }
            catch (error) {
                console.warn("[live-calls] index setup:", error?.message || error);
            }
        }
        return model;
    }
    static async onEvent(subject, payload) {
        const write = (0, liveCallWrite_1.buildLiveCallWrite)(subject, payload);
        if (write.op === "ignore")
            return;
        try {
            const model = await this.model();
            if (!model)
                return;
            if (write.op === "remove") {
                await model.deleteOne({ call_uuid: write.callUuid });
                return;
            }
            await model.updateOne({ call_uuid: write.callUuid }, { $set: write.set, $setOnInsert: write.setOnInsert }, { upsert: true });
        }
        catch (error) {
            console.warn(`[live-calls] ${write.op} ${write.callUuid} failed:`, error?.message || error);
        }
    }
}
exports.LiveCallsWriter = LiveCallsWriter;


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/services/dialer/LiveCallsWriter.ts?
}