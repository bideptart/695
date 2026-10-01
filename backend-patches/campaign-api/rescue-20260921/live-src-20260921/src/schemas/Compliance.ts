{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.complianceReportValidation = void 0;
const joi_1 = __importDefault(__webpack_require__(/*! joi */ "joi"));
exports.complianceReportValidation = joi_1.default.object({
    from: joi_1.default.string().pattern(/^\d{4}-\d{2}-\d{2}$/).allow("", null),
    to: joi_1.default.string().pattern(/^\d{4}-\d{2}-\d{2}$/).allow("", null),
    timezone: joi_1.default.string().max(64).allow("", null),
    campaignId: joi_1.default.string().allow("", null),
    abandonCapPercent: joi_1.default.number().min(0).max(100).allow(null),
}).unknown(true);


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/schemas/Compliance.ts?
}