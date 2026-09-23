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
Object.defineProperty(exports, "__esModule", { value: true });
exports.PrivateCallAuth = void 0;
const crypto_1 = require("crypto");
/* Constant-time comparison: both sides are hashed to a fixed length first, so
   neither the content nor the length of a guess changes how long it takes. */
const sameSecret = (expected, given) => {
    const a = crypto_1.createHash("sha256").update(String(expected), "utf8").digest();
    const b = crypto_1.createHash("sha256").update(String(given), "utf8").digest();
    return crypto_1.timingSafeEqual(a, b);
};
const PrivateCallAuth = (req, res, next) => __awaiter(void 0, void 0, void 0, function* () {
    var _a, _b;
    const expectedSecret = (_a = process.env.PRIVATE_CALL_SECRET) === null || _a === void 0 ? void 0 : _a.trim();
    const authorization = (_b = req.headers.authorization) === null || _b === void 0 ? void 0 : _b.trim();
    // Fail closed when the internal-call secret is not configured or the
    // request does not contain a valid Bearer token.
    if (!expectedSecret || !authorization) {
        return res.status(401).json({
            error: {
                message: "Unauthorized Access #1",
            },
        });
    }
    const [scheme, token, ...extraParts] = authorization.split(/\s+/);
    if (scheme.toLowerCase() === "bearer" && token && extraParts.length === 0 && sameSecret(expectedSecret, token)) {
        next();
    }
    else {
        return res.status(401).json({
            error: {
                message: "Unauthorized Access #2",
            },
        });
    }
});
exports.PrivateCallAuth = PrivateCallAuth;
