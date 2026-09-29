{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.SkillSchema = void 0;
const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
exports.SkillSchema = new mongoose_1.Schema({
    company_uuid: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 50 },
    description: { type: String, default: "", trim: true, maxlength: 200 },
    category_id: { type: mongoose_1.Schema.Types.ObjectId, ref: "SkillCategory", default: null, index: true },
    code: { type: String, default: "", trim: true, maxlength: 16 },
    createdById: { type: String, default: null },
    createdByName: { type: String, default: null },
    updatedById: { type: String, default: null },
    updatedByName: { type: String, default: null },
}, {
    timestamps: true,
    collection: "skills",
});
exports.SkillSchema.index({ company_uuid: 1, name: 1 }, { unique: true });


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/models/SkillModel.ts?
}