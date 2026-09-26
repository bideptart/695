"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.validateQuery = exports.validate = void 0;
const validate = (schema) => (req, res, next) => {
    const { error, value } = schema.validate(req.body, { abortEarly: false });
    if (error) {
        res.status(422).json({
            status: false,
            message: error.details[0].message,
            errors: error.details[0].message,
        });
        return;
    }
    req.body = value;
    next();
};
exports.validate = validate;
const validateQuery = (schema) => (req, res, next) => {
    const { error, value } = schema.validate(req.query, { abortEarly: false });
    if (error) {
        res.status(422).json({
            status: false,
            message: error.details[0].message,
            errors: error.details[0].message,
        });
        return;
    }
    req.query = value;
    next();
};
exports.validateQuery = validateQuery;
