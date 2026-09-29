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
const BaseController_1 = __importDefault(require("./BaseController"));
const BroadcastBillingHelper_1 = __importDefault(require("../helpers/BroadcastBillingHelper"));
/**
 * Broadcast billing, for inbox-api's BroadcastBillingService.
 *
 * Charge is asked before a broadcast goes out and may refuse it; refund is told
 * about the part that never got delivered. Both are behind the same internal
 * Bearer secret as the rest of /api/internal.
 */
class BroadcastBillingController extends BaseController_1.default {
    constructor() {
        super(...arguments);
        /* A refusal here stops the broadcast, so the wallet check is the whole point. */
        this.charge = (request, response) => __awaiter(this, void 0, void 0, function* () {
            const body = request.body || {};
            const result = yield BroadcastBillingHelper_1.default.charge({
                company_uuid: body.company_uuid,
                amount: body.amount,
                reference: body.reference,
            });
            if (!result.allowed) {
                return this.sendError(response, result.message, { result }, result.status);
            }
            return this.sendSuccess(response, result.message, result);
        });
        /* Giving money back must never be the thing that breaks: inbox-api only
           logs a failure here, so a refusal is silent. It is still reported
           properly rather than swallowed. */
        this.refund = (request, response) => __awaiter(this, void 0, void 0, function* () {
            const body = request.body || {};
            const result = yield BroadcastBillingHelper_1.default.refund({
                company_uuid: body.company_uuid,
                amount: body.amount,
                reference: body.reference,
            });
            if (!result.allowed) {
                return this.sendError(response, result.message, { result }, result.status);
            }
            return this.sendSuccess(response, result.message, result);
        });
    }
}
exports.default = BroadcastBillingController;
