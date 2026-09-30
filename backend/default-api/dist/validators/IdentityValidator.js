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
exports.identityAddressAddValidation = exports.identityCreateValidation = void 0;
const IdentityModel_1 = __importDefault(require("../models/Identity/IdentityModel"));
const joi_1 = __importDefault(require("joi"));
exports.identityCreateValidation = joi_1.default.object({
    type: joi_1.default.string().required().messages({
        "any.required": "The type field is required."
    }),
    firstname: joi_1.default.string().required().messages({
        "any.required": "The firstname field is required."
    }),
    lastname: joi_1.default.string().required().messages({
        "any.required": "The lastname field is required."
    }),
    email: joi_1.default.string().required().messages({
        "any.required": "The email field is required."
    }),
    prefix: joi_1.default.string().required().messages({
        "any.required": "The prefix field is required."
    }),
    phone: joi_1.default.string().required().messages({
        "any.required": "The phone field is required."
    }),
    country: joi_1.default.string().required().messages({
        "any.required": "The country field is required."
    }),
    tax_id: joi_1.default.string().required().messages({
        "any.required": "The tax_id field is required."
    }),
    id_number: joi_1.default.string().required().messages({
        "any.required": "The id_number field is required."
    }),
    birth_place: joi_1.default.string().required().messages({
        "any.required": "The birth_place field is required."
    }),
    birth_date: joi_1.default.string().required().messages({
        "any.required": "The birth_date field is required."
    }),
    description: joi_1.default.string().required().messages({
        "any.required": "The description field is required."
    }),
    // -----------------------------
    // 👇 Conditional Business Fields
    // -----------------------------
    company_name: joi_1.default.string()
        .allow("", null) // allow empty when not required
        .when("type", {
        is: "business",
        then: joi_1.default.string().required().messages({
            "any.required": "company_name is required when type is business."
        })
    }),
    website: joi_1.default.string()
        .allow("", null)
        .when("type", {
        is: "business",
        then: joi_1.default.string().required().messages({
            "any.required": "website is required when type is business."
        })
    }),
    vat_number: joi_1.default.string()
        .allow("", null)
        .when("type", {
        is: "business",
        then: joi_1.default.string().required().messages({
            "any.required": "vat_number is required when type is business."
        })
    }),
    company_registration_number: joi_1.default.string()
        .allow("", null)
        .when("type", {
        is: "business",
        then: joi_1.default.string().required().messages({
            "any.required": "company_registration_number is required when type is business."
        })
    })
}).unknown(true); // 👈 allow any extra fields;
exports.identityAddressAddValidation = joi_1.default.object({
    identity_id: joi_1.default.string()
        .required()
        .external((value) => __awaiter(void 0, void 0, void 0, function* () {
        const result = yield IdentityModel_1.default.findOne({
            where: { identity_id: value }
        });
        if (!result) {
            throw new Error("The selected identity_id does not exist.");
        }
        // return internal numeric ID (same as customSanitizer)
        return result.identity_id;
    }))
        .messages({
        "any.required": "The identity_id field is required."
    }),
    country: joi_1.default.string()
        .required()
        .messages({
        "any.required": "The country field is required."
    }),
    state: joi_1.default.string()
        .required()
        .messages({
        "any.required": "The state field is required."
    }),
    city: joi_1.default.string()
        .required()
        .messages({
        "any.required": "The city field is required."
    }),
    zipcode: joi_1.default.string()
        .required()
        .messages({
        "any.required": "The zipcode field is required."
    }),
    address: joi_1.default.string()
        .required()
        .messages({
        "any.required": "The address field is required."
    }),
    description: joi_1.default.string()
        .required()
        .messages({
        "any.required": "The description field is required."
    })
});
