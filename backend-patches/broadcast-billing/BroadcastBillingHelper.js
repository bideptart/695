"use strict";
/* Wallet charging for a broadcast. inbox-api takes the money before it sends and
 * gives back whatever it could not deliver, so both directions are keyed on the
 * broadcast's own `reference`: a retry after a timeout must not charge twice, and
 * a repeated refund must not pay the same money back twice.
 *
 * Follows AiChatReplyBillingHelper: one locked row, one transaction, one event row.
 */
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
const BroadcastBillingEvent_1 = __importDefault(require("../models/BroadcastBillingEvent"));

const WALLET_SCALE = 10000;
const asFinite = (value) => {
    const n = Number(value);
    return Number.isFinite(n) ? n : 0;
};
const normalizeWallet = (value) => Math.round((Math.max(asFinite(value), 0) + Number.EPSILON) * WALLET_SCALE) / WALLET_SCALE;
const deny = (status, message, extra = {}) => Object.assign({ allowed: false, status, message }, extra);

class BroadcastBillingHelper {
    /* Money off the wallet before the broadcast goes out. */
    static charge(request) {
        return __awaiter(this, void 0, void 0, function* () {
            const uuid = String((request === null || request === void 0 ? void 0 : request.company_uuid) || "").trim();
            const reference = String((request === null || request === void 0 ? void 0 : request.reference) || "").trim();
            const amount = normalizeWallet(request === null || request === void 0 ? void 0 : request.amount);
            if (!uuid)
                return deny(422, "company_uuid is required");
            if (!reference)
                return deny(422, "reference is required");
            if (amount <= 0)
                return deny(422, "amount must be greater than zero");

            return database_1.sequelize.transaction((transaction) => __awaiter(this, void 0, void 0, function* () {
                /* Already charged for this broadcast: say yes again with the same
                   numbers rather than taking the money a second time. */
                const already = yield BroadcastBillingEvent_1.default.findOne({
                    where: { reference, direction: "charge" },
                    transaction,
                });
                if (already) {
                    return {
                        allowed: true,
                        status: 200,
                        message: "Already charged for this broadcast",
                        chargedAmount: Number(asFinite(already.amount).toFixed(4)),
                        remainingBalance: normalizeWallet(already.balance_after),
                        duplicate: true,
                    };
                }

                const company = yield Company_1.default.findOne({
                    where: { uuid },
                    attributes: ["uuid", "amount"],
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                if (!company)
                    return deny(404, "Company not found");

                const remainingBalance = normalizeWallet(company.amount);
                if (remainingBalance < amount) {
                    return deny(402, "Insufficient balance for this broadcast", {
                        requiredAmount: amount,
                        remainingBalance,
                    });
                }

                const nextBalance = normalizeWallet(remainingBalance - amount);
                yield company.update({ amount: nextBalance }, { transaction });
                yield BroadcastBillingEvent_1.default.create({
                    company_uuid: uuid,
                    reference,
                    direction: "charge",
                    amount: Number(amount.toFixed(4)),
                    balance_after: nextBalance,
                }, { transaction });

                return {
                    allowed: true,
                    status: 200,
                    message: "Broadcast charged",
                    chargedAmount: Number(amount.toFixed(4)),
                    remainingBalance: nextBalance,
                };
            }));
        });
    }

    /* Money back for the part of a broadcast that never went out. */
    static refund(request) {
        return __awaiter(this, void 0, void 0, function* () {
            const uuid = String((request === null || request === void 0 ? void 0 : request.company_uuid) || "").trim();
            const reference = String((request === null || request === void 0 ? void 0 : request.reference) || "").trim();
            const amount = normalizeWallet(request === null || request === void 0 ? void 0 : request.amount);
            if (!uuid)
                return deny(422, "company_uuid is required");
            if (!reference)
                return deny(422, "reference is required");
            if (amount <= 0)
                return deny(422, "amount must be greater than zero");

            return database_1.sequelize.transaction((transaction) => __awaiter(this, void 0, void 0, function* () {
                const already = yield BroadcastBillingEvent_1.default.findOne({
                    where: { reference, direction: "refund" },
                    transaction,
                });
                if (already) {
                    return {
                        allowed: true,
                        status: 200,
                        message: "Already refunded for this broadcast",
                        refundedAmount: Number(asFinite(already.amount).toFixed(4)),
                        remainingBalance: normalizeWallet(already.balance_after),
                        duplicate: true,
                    };
                }

                /* Never give back more than was taken. Without this, a bug in the
                   caller's arithmetic would pay the company money it never spent. */
                const charged = yield BroadcastBillingEvent_1.default.findOne({
                    where: { reference, direction: "charge" },
                    transaction,
                });
                if (!charged)
                    return deny(422, "Nothing was charged against this reference");
                const chargedAmount = normalizeWallet(charged.amount);
                const refundAmount = Math.min(amount, chargedAmount);

                const company = yield Company_1.default.findOne({
                    where: { uuid },
                    attributes: ["uuid", "amount"],
                    transaction,
                    lock: transaction.LOCK.UPDATE,
                });
                if (!company)
                    return deny(404, "Company not found");

                const nextBalance = normalizeWallet(normalizeWallet(company.amount) + refundAmount);
                yield company.update({ amount: nextBalance }, { transaction });
                yield BroadcastBillingEvent_1.default.create({
                    company_uuid: uuid,
                    reference,
                    direction: "refund",
                    amount: Number(refundAmount.toFixed(4)),
                    balance_after: nextBalance,
                }, { transaction });

                return {
                    allowed: true,
                    status: 200,
                    message: "Broadcast refunded",
                    refundedAmount: Number(refundAmount.toFixed(4)),
                    cappedToCharge: refundAmount < amount,
                    remainingBalance: nextBalance,
                };
            }));
        });
    }
}
exports.default = BroadcastBillingHelper;
