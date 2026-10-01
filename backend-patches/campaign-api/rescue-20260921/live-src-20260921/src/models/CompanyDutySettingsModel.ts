{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.CompanyDutySettingsSchema = void 0;
const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
exports.CompanyDutySettingsSchema = new mongoose_1.Schema({
    company_uuid: { type: String, required: true, unique: true, index: true },
    idle_signout_minutes: { type: Number, default: 0 },
    updated_at: { type: Date, default: Date.now },
}, { collection: "company_duty_settings" });


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/models/CompanyDutySettingsModel.ts?
}