{
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.SkillCategorySchema = void 0;
const mongoose_1 = __webpack_require__(/*! mongoose */ "mongoose");
/* A heading skills sit under: Language, Customer service, Sales, Flight
   booking - whatever the business calls its work. A queue asks for one
   skill from each category it names (any one inside the category, all of
   the categories). `language` is the one kind the product treats
   specially, and only for wording and menu languages. */
exports.SkillCategorySchema = new mongoose_1.Schema({
    company_uuid: { type: String, required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 50 },
    kind: { type: String, enum: ["language", "general"], default: "general" },
    description: { type: String, default: "", trim: true, maxlength: 200 },
    sort: { type: Number, default: 0 },
    /* Where a skill lands when no category is chosen. One per company;
       it cannot be deleted. */
    is_default: { type: Boolean, default: false },
    createdById: { type: String, default: null },
    createdByName: { type: String, default: null },
    updatedById: { type: String, default: null },
    updatedByName: { type: String, default: null },
}, {
    timestamps: true,
    collection: "skill_categories",
});
exports.SkillCategorySchema.index({ company_uuid: 1, name: 1 }, { unique: true });


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/models/SkillCategoryModel.ts?
}