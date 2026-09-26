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
const database_1 = require("../config/database");
const Company_1 = __importDefault(require("../models/Company"));
const CREDIT_SCALE = 10000;
const WALLET_SCALE = 1000;
const normalizeValue = (value, scale) => {
    const parsedValue = Number(value);
    if (!Number.isFinite(parsedValue)) {
        return 0;
    }
    return Math.round((parsedValue + Number.EPSILON) * scale) / scale;
};
const normalizeCredits = (value) => normalizeValue(value, CREDIT_SCALE);
const normalizeWallet = (value) => normalizeValue(value, WALLET_SCALE);
class CompanyUsageBillingError extends Error {
    constructor(message, statusCode = 422) {
        super(message);
        this.name = "CompanyUsageBillingError";
        this.statusCode = statusCode;
    }
}
class CompanyUsageBillingHelper {
    static normalizeCharge(value) {
        return Math.max(normalizeCredits(value), 0);
    }
    static reserve(companyUuid_1, requestedCharge_1, serviceName_1) {
        return __awaiter(this, arguments, void 0, function* (companyUuid, requestedCharge, serviceName, allowCredits = true) {
            const totalCharge = this.normalizeCharge(requestedCharge);
            if (totalCharge <= 0) {
                throw new CompanyUsageBillingError(`A valid ${serviceName} rate is required.`);
            }
            return database_1.sequelize.transaction((transaction) => __awaiter(this, void 0, void 0, function* () {
                const company = yield Company_1.default.findOne({
                    where: { uuid: companyUuid },
                    attributes: ["uuid", "credits", "amount"],
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                if (!company) {
                    throw new CompanyUsageBillingError("Company not found.", 404);
                }
                const credits = Math.max(normalizeCredits(company.credits), 0);
                const walletBalance = Math.max(normalizeWallet(company.amount), 0);
                const useCredits = allowCredits && credits >= totalCharge;
                const creditsDeducted = useCredits ? totalCharge : 0;
                const walletDeducted = useCredits ? 0 : normalizeWallet(totalCharge);
                if (walletDeducted > walletBalance) {
                    throw new CompanyUsageBillingError(allowCredits ? `Insufficient credits and wallet balance for ${serviceName}.` : `Insufficient wallet balance for ${serviceName}.`);
                }
                const creditsRemaining = normalizeCredits(credits - creditsDeducted);
                const walletRemaining = normalizeWallet(walletBalance - walletDeducted);
                yield company.update({
                    credits: creditsRemaining,
                    amount: walletRemaining,
                }, { transaction });
                return {
                    totalCharge,
                    creditsDeducted,
                    walletDeducted,
                    creditsRemaining,
                    walletRemaining,
                };
            }));
        });
    }
    static rollback(companyUuid, charge) {
        return __awaiter(this, void 0, void 0, function* () {
            const creditsToRestore = this.normalizeCharge(charge.creditsDeducted);
            const walletToRestore = Math.max(normalizeWallet(charge.walletDeducted), 0);
            if (creditsToRestore === 0 && walletToRestore === 0) {
                return;
            }
            yield database_1.sequelize.transaction((transaction) => __awaiter(this, void 0, void 0, function* () {
                const company = yield Company_1.default.findOne({
                    where: { uuid: companyUuid },
                    attributes: ["uuid", "credits", "amount"],
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                if (!company) {
                    return;
                }
                yield company.update({
                    credits: normalizeCredits(Number(company.credits || 0) + creditsToRestore),
                    amount: normalizeWallet(Number(company.amount || 0) + walletToRestore),
                }, { transaction });
            }));
        });
    }
}
exports.default = CompanyUsageBillingHelper;
