{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.UserSkillSchema = void 0;
const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
exports.UserSkillSchema = new mongoose_1.Schema({
    company_uuid: { type: String, required: true },
    user_uuid: { type: String, required: true },
    skills: {
        type: [
            new mongoose_1.Schema({
                skill_id: { type: mongoose_1.Schema.Types.ObjectId, ref: "Skill", required: true },
                stars: { type: Number, required: true, min: 1, max: 5 },
            }, { _id: false }),
        ],
        default: [],
    },
    updatedById: { type: String, default: null },
    updatedByName: { type: String, default: null },
}, {
    timestamps: true,
    collection: "user_skills",
});
exports.UserSkillSchema.index({ company_uuid: 1, user_uuid: 1 }, { unique: true });


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/models/UserSkillModel.ts?
}