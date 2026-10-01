{
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", ({ value: true }));
exports.skillPeopleSetValidation = exports.skillPeopleGetValidation = exports.usersSkillsGetValidation = exports.userSkillsSetValidation = exports.userSkillsGetValidation = exports.SkillPaginationSchema = exports.skillUuidValidation = exports.skillCategoryListValidation = exports.skillCategoryUpsertValidation = exports.createSkillValidation = void 0;
const joi_1 = __importDefault(__webpack_require__(/*! joi */ "joi"));
const userDetailSchema = joi_1.default.object().unknown(true).optional();
exports.createSkillValidation = joi_1.default.object({
    name: joi_1.default.string().trim().min(2).max(50).required().messages({
        "any.required": "Skill name is required",
        "string.empty": "Skill name is required",
        "string.min": "Skill name needs at least 2 characters",
        "string.max": "Skill name can be at most 50 characters",
    }),
    description: joi_1.default.string().trim().max(200).allow(null, "").messages({
        "string.max": "Description can be at most 200 characters",
    }),
    category_id: joi_1.default.string().trim().allow(null, ""),
    code: joi_1.default.string().trim().max(16).allow(null, "").messages({
        "string.max": "A language code can be at most 16 characters",
    }),
    uuid: joi_1.default.string().allow(null, ""),
    userDetail: userDetailSchema,
});
exports.skillCategoryUpsertValidation = joi_1.default.object({
    name: joi_1.default.string().trim().min(2).max(50).required().messages({
        "any.required": "Category name is required",
        "string.empty": "Category name is required",
        "string.min": "Category name needs at least 2 characters",
        "string.max": "Category name can be at most 50 characters",
    }),
    kind: joi_1.default.string().valid("language", "general").allow(null, ""),
    description: joi_1.default.string().trim().max(200).allow(null, "").messages({
        "string.max": "Description can be at most 200 characters",
    }),
    sort: joi_1.default.number().integer().min(0).max(1000).allow(null),
    uuid: joi_1.default.string().allow(null, ""),
    userDetail: userDetailSchema,
});
exports.skillCategoryListValidation = joi_1.default.object({
    userDetail: userDetailSchema,
}).unknown(true);
exports.skillUuidValidation = joi_1.default.object().options({ abortEarly: false }).keys({
    uuid: joi_1.default.string().empty().required().trim(true).messages({
        "string.base": "Skill uuid is required.",
        "string.empty": "Skill uuid is required.",
        "any.required": "Skill uuid is required.",
    }),
    userDetail: userDetailSchema,
});
exports.SkillPaginationSchema = joi_1.default.object({
    page: joi_1.default.number().integer().min(1).default(1),
    limit: joi_1.default.number().integer().min(1).max(500).default(25),
    search: joi_1.default.string().allow("").trim().optional(),
    sort: joi_1.default.object({
        key: joi_1.default.string().required(),
        desc: joi_1.default.boolean().required(),
    }).optional(),
    userDetail: userDetailSchema,
}).unknown(false);
exports.userSkillsGetValidation = joi_1.default.object({
    user_uuid: joi_1.default.string().trim().required().messages({
        "any.required": "user_uuid is required",
        "string.empty": "user_uuid is required",
    }),
    userDetail: userDetailSchema,
});
exports.userSkillsSetValidation = joi_1.default.object({
    user_uuid: joi_1.default.string().trim().required().messages({
        "any.required": "user_uuid is required",
        "string.empty": "user_uuid is required",
    }),
    skills: joi_1.default.array()
        .items(joi_1.default.object({
        skill_id: joi_1.default.string().trim().required(),
        stars: joi_1.default.number().integer().min(1).max(5).required().messages({
            "number.min": "Stars go from 1 to 5",
            "number.max": "Stars go from 1 to 5",
        }),
    }))
        .required(),
    userDetail: userDetailSchema,
});
exports.usersSkillsGetValidation = joi_1.default.object({
    user_uuids: joi_1.default.array().items(joi_1.default.string().trim()).max(500).required(),
    userDetail: userDetailSchema,
});
exports.skillPeopleGetValidation = joi_1.default.object({
    skill_id: joi_1.default.string().trim().required().messages({
        "any.required": "skill_id is required",
        "string.empty": "skill_id is required",
    }),
    userDetail: userDetailSchema,
});
exports.skillPeopleSetValidation = joi_1.default.object({
    skill_id: joi_1.default.string().trim().required().messages({
        "any.required": "skill_id is required",
        "string.empty": "skill_id is required",
    }),
    /* The complete roster. An empty array takes everybody off the skill,
       which is a real thing an admin may want to do. */
    people: joi_1.default.array()
        .items(joi_1.default.object({
        user_uuid: joi_1.default.string().trim().required(),
        stars: joi_1.default.number().integer().min(1).max(5).required().messages({
            "number.min": "Stars go from 1 to 5",
            "number.max": "Stars go from 1 to 5",
        }),
    }))
        .max(1000)
        .required(),
    userDetail: userDetailSchema,
});


//# sourceURL=webpack://mycountrymobile-campaign-api/./src/schemas/Skill.ts?
}