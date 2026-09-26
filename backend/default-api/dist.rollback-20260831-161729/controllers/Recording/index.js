"use strict";
var __awaiter = (this && this.__awaiter) || function (thisArg, _arguments, P, generator) {
    function adopt(value) { return value instanceof P ? value : new P(function (resolve) { resolve(value); }); }
    return new (P || (P = Promise))(function (resolve, reject) {
        function fulfilled(value) { try { step(generator.next(value)); } catch (e) { reject(e); } }
        function rejected(value) { try { step(generator["throw"](value)); } catch (e) { reject(e); } }
        function step(result) { result.done ? resolve(result.value) : adopt(result.value).then(fulfilled, rejected); }
        step((generator = generator.apply(thisArg, _arguments || [])).next());
    });
};
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
const database_1 = require("../../config/database");
const BaseController_1 = __importDefault(require("../BaseController"));
const Company_1 = __importDefault(require("../../models/Company"));
/* Link a finished recording to the call it belongs to.
 *
 * The switch records a call to disk, uploads the file to object storage, and
 * then calls this so the row in call_history knows which file is its own.
 * Without it a recording exists in the bucket and nothing in the product can
 * find it - a file nobody can reach is the same as no file.
 *
 * WHY THIS ENDPOINT EXISTS AT ALL
 *
 * The switch already has Lua that would write this back, aimed at an endpoint
 * called fs_put_call_logs. That name is not defined anywhere, so the code is
 * dead. Call history is in fact written by call-manager-api, a compiled binary
 * with no source, which cannot be extended. This is the smallest thing that
 * closes the gap using code we can actually read.
 *
 * TRUST
 *
 * Behind PrivateCallAuth - the same shared secret the switch already uses for
 * its other internal calls. It is not reachable by a signed-in customer,
 * because it writes to any company's call history by design: the switch serves
 * every tenant and has no session.
 */
class RecordingController extends BaseController_1.default {
    attachRecording(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError },
            sendSuccess: { get: () => super.sendSuccess }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f;
            const body = req.body || {};
            const callUuid = String((_b = (_a = body.call_uuid) !== null && _a !== void 0 ? _a : body.uuid) !== null && _b !== void 0 ? _b : "").trim();
            const companyUuid = String((_c = body.company_uuid) !== null && _c !== void 0 ? _c : "").trim();
            const fileName = String((_d = body.file_name) !== null && _d !== void 0 ? _d : "").trim();
            const durationRaw = body.duration;
            if (!callUuid || !companyUuid || !fileName) {
                return _super.sendError.call(this, res, "call_uuid, company_uuid and file_name are all required.", 422);
            }
            /* A file name only. Anything with a path separator in it would be
               trying to point the row somewhere other than this company's own
               prefix, and the column is only ever joined onto that prefix when the
               file is served. */
            if (/[\\/]/.test(fileName) || fileName.includes("..")) {
                return _super.sendError.call(this, res, "file_name must be a file name, not a path.", 422);
            }
            const company = yield Company_1.default.findOne({
                where: { uuid: companyUuid },
                attributes: ["uuid", "db_name"],
            });
            if (!company || !company.db_name) {
                return _super.sendError.call(this, res, "Company not found.", 404);
            }
            /* The database name is interpolated because MySQL cannot parameterise
               an identifier. It comes from our own companies row rather than the
               request, so it is already trusted - this check is the second lock on
               the same door, and cheap. Every existing db_name matches it. */
            const dbName = String(company.db_name);
            if (!/^[A-Za-z0-9_]+$/.test(dbName)) {
                return _super.sendError.call(this, res, "That company's database name is not usable.", 422);
            }
            /* Duration is optional. A recording with no duration is still a
               recording, and refusing the whole write because a number was missing
               would lose the file for the sake of a nicety. */
            const duration = Number(durationRaw);
            const setDuration = Number.isFinite(duration) && duration >= 0;
            const [, affected] = yield database_1.sequelize.query(`UPDATE ${dbName}.call_history
                SET recording_file = :fileName
                    ${setDuration ? ", recording_duration = :duration" : ""}
              WHERE xml_cdr_uuid = :callUuid`, {
                replacements: setDuration
                    ? { fileName, callUuid, duration: Math.round(duration) }
                    : { fileName, callUuid },
            });
            /* Nothing matched. This is normal rather than exceptional: the CDR for
               a call is written by a separate service and may not have landed yet
               when the recording finishes uploading. Reported honestly so the
               caller can retry rather than assume it worked - a silent success here
               would mean recordings quietly going missing. */
            const rows = Number((_f = (_e = affected === null || affected === void 0 ? void 0 : affected.affectedRows) !== null && _e !== void 0 ? _e : affected) !== null && _f !== void 0 ? _f : 0);
            if (!rows) {
                return _super.sendError.call(this, res, "No call with that id was found yet. The call record may not have been written; try again shortly.", 404);
            }
            return _super.sendSuccess.call(this, res, "Recording attached to the call.", {
                call_uuid: callUuid,
                file_name: fileName,
            });
        });
    }
}
exports.default = RecordingController;
