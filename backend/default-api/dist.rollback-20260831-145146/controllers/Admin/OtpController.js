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
const sequelize_1 = require("sequelize");
const BaseController_1 = __importDefault(require("../../controllers/BaseController"));
const Otp_1 = __importDefault(require("../../models/Otp"));
const OtpCountryService_1 = require("../../services/OtpCountryService");
class OtpController extends BaseController_1.default {
    constructor() {
        super(...arguments);
        this.list = (request, response) => __awaiter(this, void 0, void 0, function* () {
            var _a, _b, _c, _d, _e, _f, _g;
            const page = Math.max(Number((_a = request.body) === null || _a === void 0 ? void 0 : _a.page) || 1, 1);
            const limit = Math.min(Math.max(Number((_b = request.body) === null || _b === void 0 ? void 0 : _b.limit) || 10, 1), 100);
            const offset = (page - 1) * limit;
            const sort = ((_c = request.body) === null || _c === void 0 ? void 0 : _c.sort) || { key: "id", desc: true };
            const allowedSortKeys = new Set([
                "id",
                "otp_receiver",
                "device_id",
                "otp",
                "verified",
                "login_attempt",
                "expiry_time",
                "blocked_until",
                "last_attempt_at",
            ]);
            const sortBy = allowedSortKeys.has(sort === null || sort === void 0 ? void 0 : sort.key) ? sort.key : "id";
            const sortOrder = (sort === null || sort === void 0 ? void 0 : sort.desc) === false ? "ASC" : "DESC";
            const search = String(((_d = request.body) === null || _d === void 0 ? void 0 : _d.search) || "").trim();
            const verifiedFilter = String(((_e = request.body) === null || _e === void 0 ? void 0 : _e.verified) || "").trim();
            const dateFrom = String(((_f = request.body) === null || _f === void 0 ? void 0 : _f.date_from) || "").trim();
            const dateTo = String(((_g = request.body) === null || _g === void 0 ? void 0 : _g.date_to) || "").trim();
            const where = {};
            if (verifiedFilter === "true" || verifiedFilter === "false") {
                where.verified = verifiedFilter === "true" ? 1 : 0;
            }
            if (dateFrom || dateTo) {
                where.expiry_time = {};
                if (dateFrom) {
                    where.expiry_time[sequelize_1.Op.gte] = new Date(`${dateFrom}T00:00:00`);
                }
                if (dateTo) {
                    where.expiry_time[sequelize_1.Op.lte] = new Date(`${dateTo}T23:59:59.999`);
                }
            }
            if (search) {
                const searchLike = { [sequelize_1.Op.like]: `%${search}%` };
                where[sequelize_1.Op.or] = [
                    { otp_receiver: searchLike },
                    { device_id: searchLike },
                    { otp: searchLike },
                ];
            }
            const { count, rows } = yield Otp_1.default.findAndCountAll({
                attributes: [
                    "id",
                    "otp_receiver",
                    "device_id",
                    "otp",
                    "verified",
                    "login_attempt",
                    "expiry_time",
                    "blocked_until",
                    "last_attempt_at",
                ],
                where,
                limit,
                offset,
                order: [[sortBy, sortOrder]],
            });
            return this.sendSuccess(response, "Success", {
                limit,
                currentPage: page,
                totalItems: count,
                totalPages: Math.ceil(count / limit),
                rows,
            });
        });
        this.countries = (_request, response) => __awaiter(this, void 0, void 0, function* () {
            const result = yield OtpCountryService_1.OtpCountryService.listCountries();
            return this.sendSuccess(response, "Success", result);
        });
        this.saveCountries = (request, response) => __awaiter(this, void 0, void 0, function* () {
            const admin = request.auth;
            const result = yield OtpCountryService_1.OtpCountryService.saveCountries(request.body, admin === null || admin === void 0 ? void 0 : admin.uuid);
            return this.sendSuccess(response, "OTP countries updated successfully", result);
        });
    }
}
exports.default = OtpController;
