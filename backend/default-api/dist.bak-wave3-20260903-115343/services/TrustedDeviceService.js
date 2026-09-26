"use strict";
/* Database side of trusted devices. The decisions are in trustedDeviceLogic.ts;
   this file only fetches and deletes rows, always scoped to the one signed-in
   person. Nothing here can touch another user's rows: every query carries the
   caller's user_uuid or email from req.auth, never from the body. */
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
exports.revokeAllDevices = exports.revokeSession = exports.revokeDevice = exports.listTrustedDevices = exports.trustDays = void 0;
const sequelize_1 = require("sequelize");
const DeviceSecurityModel_1 = __importDefault(require("../models/DeviceSecurityModel"));
const Otp_1 = __importDefault(require("../models/Otp"));
const trustedDeviceLogic_1 = require("./trustedDeviceLogic");
const trustDays = () => (0, trustedDeviceLogic_1.readTrustDays)(process.env.TRUSTED_DEVICE_DAYS, 30);
exports.trustDays = trustDays;
const otpSequelize = () => Otp_1.default.sequelize;
/* The Otp model declares no created_at (timestamps: false) although the table
   has one, and sendOtp already reads it with raw SQL - the same is done here
   so the two agree on what "trusted" means. */
const verifiedDevicesFor = (email, days) => __awaiter(void 0, void 0, void 0, function* () {
    const emails = (0, trustedDeviceLogic_1.emailVariants)(email);
    if (!emails.length)
        return [];
    const placeholders = emails.map(() => "?").join(", ");
    const [rows] = yield otpSequelize().query(`select device_id, max(created_at) as verified_at
           from otp
          where otp_receiver in (${placeholders})
            and verified = 1
            and created_at >= (now() - interval ? day)
          group by device_id`, { replacements: [...emails, days] });
    return (rows || []).map((r) => ({ device_id: r.device_id, verified_at: r.verified_at }));
});
const sessionsFor = (userUuid) => __awaiter(void 0, void 0, void 0, function* () {
    const rows = yield DeviceSecurityModel_1.default.findAll({
        where: { user_uuid: userUuid },
        attributes: ["uuid", "device_id", "device_type", "ip_address", "user_agent", "version", "created_at", "updated_at"],
        order: [["updated_at", "DESC"]],
        raw: true,
    });
    return rows;
});
const listTrustedDevices = (input) => __awaiter(void 0, void 0, void 0, function* () {
    const days = (0, exports.trustDays)();
    const [sessions, trust] = yield Promise.all([sessionsFor(input.userUuid), verifiedDevicesFor(input.email, days)]);
    return (0, trustedDeviceLogic_1.mergeDevices)(sessions, trust, { trustDays: days, currentSessionUuid: input.currentSessionUuid });
});
exports.listTrustedDevices = listTrustedDevices;
/* Forget the trust for one device id. Both readers of "is this device
   trusted" - sendOtp's window query and login's verified-row lookup - read
   `otp` rows for this email + device_id, so deleting those rows is what makes
   the next sign-in ask for a code again. */
const forgetTrust = (email, deviceId) => __awaiter(void 0, void 0, void 0, function* () {
    const emails = (0, trustedDeviceLogic_1.emailVariants)(email);
    if (!emails.length)
        return 0;
    return Otp_1.default.destroy({
        where: Object.assign({ otp_receiver: { [sequelize_1.Op.in]: emails } }, (deviceId ? { device_id: deviceId } : {})),
    });
});
const revokeDevice = (input) => __awaiter(void 0, void 0, void 0, function* () {
    const trust_removed = yield forgetTrust(input.email, input.deviceId);
    /* The current session stays signed in: the person is using it to press the
       button. Its trust is gone all the same, so the next sign-in from it asks
       for a code. */
    const sessions_ended = yield DeviceSecurityModel_1.default.destroy({
        where: Object.assign({ user_uuid: input.userUuid, device_id: input.deviceId }, (input.currentSessionUuid ? { uuid: { [sequelize_1.Op.ne]: input.currentSessionUuid } } : {})),
    });
    return { trust_removed, sessions_ended };
});
exports.revokeDevice = revokeDevice;
/* An old session row with no device id: nothing in `otp` can point at it, so
   ending the session is all there is to do. */
const revokeSession = (input) => __awaiter(void 0, void 0, void 0, function* () {
    if (input.currentSessionUuid && input.sessionUuid === input.currentSessionUuid) {
        return { trust_removed: 0, sessions_ended: 0 };
    }
    const sessions_ended = yield DeviceSecurityModel_1.default.destroy({
        where: { user_uuid: input.userUuid, uuid: input.sessionUuid },
    });
    return { trust_removed: 0, sessions_ended };
});
exports.revokeSession = revokeSession;
const revokeAllDevices = (input) => __awaiter(void 0, void 0, void 0, function* () {
    const trust_removed = yield forgetTrust(input.email);
    const sessions_ended = yield DeviceSecurityModel_1.default.destroy({
        where: Object.assign({ user_uuid: input.userUuid }, (input.currentSessionUuid ? { uuid: { [sequelize_1.Op.ne]: input.currentSessionUuid } } : {})),
    });
    return { trust_removed, sessions_ended };
});
exports.revokeAllDevices = revokeAllDevices;
