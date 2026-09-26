"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
const Validator = (schema, property) => {
    return async (req, res, next) => {
        var _a;
        try {
            await schema.validateAsync(req[property], { abortEarly: false });
            next();
        }
        catch (error) {
            const errors = error.details ? error.details[0].message : (_a = error === null || error === void 0 ? void 0 : error.message) === null || _a === void 0 ? void 0 : _a.replace(/\s?\(.*\)/g, ''); // replace(/\s?\(.*\)/g, '') used for remove parentheses of DB validations word 
            res.status(422).json({ error: { message: errors } });
        }
    };
};
exports.default = Validator;
//# sourceMappingURL=TenantValidator.js.map