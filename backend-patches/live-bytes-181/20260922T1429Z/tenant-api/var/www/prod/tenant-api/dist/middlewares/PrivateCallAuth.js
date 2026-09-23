"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrivateCallAuth = void 0;
const PrivateCallAuth = async (req, res, next) => {
    var _a;
    const token = (_a = req.headers.authorization) === null || _a === void 0 ? void 0 : _a.split(" ")[1];
    if (process.env.PRIVATE_CALL_SECRET && process.env.PRIVATE_CALL_SECRET === token) {
        return next();
    }
    return res.status(401).json({
        error: {
            message: "Unauthorized Access",
        },
    });
};
exports.PrivateCallAuth = PrivateCallAuth;
//# sourceMappingURL=PrivateCallAuth.js.map