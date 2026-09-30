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
Object.defineProperty(exports, "__esModule", { value: true });
const TenantApiService_1 = require("../../services/TenantApiService");
/* Gateway pass-through for coaching teams and agent screen recordings (10 Sep 2026).
   tenant-api owns the coaching_teams and screen_recordings tables; TenantApiService
   adds the tenant headers from the signed-in session, so a browser can never name
   another company's database. Same shape as voicemailActionUpsert in TenantController. */
const forward = (path, method) => (req, res) => __awaiter(void 0, void 0, void 0, function* () {
    const auth = req.auth;
    const target = typeof path === "function" ? path(req) : path;
    try {
        const out = yield TenantApiService_1.TenantApiService.callTenantApi(auth.db_name, target, method, method === "GET" || method === "DELETE" ? undefined : req.body, auth);
        return res.status(200).json(out.data);
    }
    catch (error) {
        if (error instanceof TenantApiService_1.TenantApiError) {
            return res.status(error.statusCode).json({ message: error.message, service: error === null || error === void 0 ? void 0 : error.service });
        }
        return res.status(500).json({ message: "Something went wrong" });
    }
});
const seg = (v) => encodeURIComponent(String(v || ""));
class TenantCoachingController {
    constructor() {
        this.coachingList = forward("coaching-team/list", "POST");
        this.coachingMine = forward("coaching-team/mine", "GET");
        this.coachingGet = forward((req) => { var _a; return `coaching-team/${seg((_a = req.params) === null || _a === void 0 ? void 0 : _a.uuid)}`; }, "GET");
        this.coachingSave = forward("coaching-team/save", "POST");
        this.coachingDelete = forward((req) => { var _a; return `coaching-team/${seg((_a = req.params) === null || _a === void 0 ? void 0 : _a.uuid)}`; }, "DELETE");
        this.screenSave = forward("screen-recording/save", "POST");
        this.screenList = forward("screen-recording/list", "POST");
    }
}
exports.default = TenantCoachingController;
