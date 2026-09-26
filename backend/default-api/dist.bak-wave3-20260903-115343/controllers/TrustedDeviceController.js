"use strict";
/* Your own trusted devices and the two-step sign-in status.
 *
 *   POST /api/security/devices/list
 *   POST /api/security/devices/revoke      { id }
 *   POST /api/security/devices/revoke-all
 *
 * Own rows only. The user and email come from the session (req.auth), never
 * from the body, so there is no way to list or revoke somebody else's devices
 * through here; an administrator ending another person's session is a
 * different act and lives on the People screens.
 *
 * Why this is separate from /api/user/device-securities: that endpoint lists
 * sessions. A trusted device is a different thing (see trustedDeviceLogic.ts)
 * and revoking one has to reach the `otp` rows the login path reads, which
 * the session endpoints never touch. */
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
const BaseController_1 = __importDefault(require("./BaseController"));
const responseHelper_1 = require("../helpers/responseHelper");
const trustedDeviceLogic_1 = require("../services/trustedDeviceLogic");
const TrustedDeviceService_1 = require("../services/TrustedDeviceService");
class TrustedDeviceController extends BaseController_1.default {
    list(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid, email, current_device_uuid } = req.auth;
            const devices = yield (0, TrustedDeviceService_1.listTrustedDevices)({
                userUuid: uuid,
                email,
                currentSessionUuid: current_device_uuid !== null && current_device_uuid !== void 0 ? current_device_uuid : null,
            });
            return (0, responseHelper_1.sendSuccess)(res, "Success", {
                two_step: (0, trustedDeviceLogic_1.describeTwoStep)((0, TrustedDeviceService_1.trustDays)(), email),
                current_session_uuid: current_device_uuid !== null && current_device_uuid !== void 0 ? current_device_uuid : null,
                devices,
            });
        });
    }
    revoke(req, res) {
        const _super = Object.create(null, {
            sendError: { get: () => super.sendError }
        });
        return __awaiter(this, void 0, void 0, function* () {
            var _a, _b;
            const { uuid, email, current_device_uuid } = req.auth;
            const target = (0, trustedDeviceLogic_1.parseRevokeId)((_a = req.body) === null || _a === void 0 ? void 0 : _a.id);
            if (target.kind === "invalid") {
                return _super.sendError.call(this, res, target.reason, null, 422);
            }
            const result = target.kind === "device"
                ? yield (0, TrustedDeviceService_1.revokeDevice)({
                    userUuid: uuid,
                    email,
                    deviceId: target.deviceId,
                    currentSessionUuid: current_device_uuid !== null && current_device_uuid !== void 0 ? current_device_uuid : null,
                })
                : yield (0, TrustedDeviceService_1.revokeSession)({
                    userUuid: uuid,
                    sessionUuid: target.sessionUuid,
                    currentSessionUuid: current_device_uuid !== null && current_device_uuid !== void 0 ? current_device_uuid : null,
                });
            const message = result.trust_removed || result.sessions_ended
                ? "That device will be asked for a code next time."
                : "Nothing to revoke for that device.";
            return (0, responseHelper_1.sendSuccess)(res, message, Object.assign({ id: String((_b = req.body) === null || _b === void 0 ? void 0 : _b.id) }, result));
        });
    }
    revokeAll(req, res) {
        return __awaiter(this, void 0, void 0, function* () {
            const { uuid, email, current_device_uuid } = req.auth;
            const result = yield (0, TrustedDeviceService_1.revokeAllDevices)({
                userUuid: uuid,
                email,
                currentSessionUuid: current_device_uuid !== null && current_device_uuid !== void 0 ? current_device_uuid : null,
            });
            return (0, responseHelper_1.sendSuccess)(res, "Every other device is signed out and will be asked for a code next time.", result);
        });
    }
}
exports.default = TrustedDeviceController;
