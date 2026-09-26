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
const dotenv_1 = __importDefault(require("dotenv"));
const jsonwebtoken_1 = __importDefault(require("jsonwebtoken"));
const Admin_1 = __importDefault(require("../models/Admin/Admin"));
dotenv_1.default.config();
const adminAuth = (req, res, next) => __awaiter(void 0, void 0, void 0, function* () {
    const jwtSecret = process.env.JWT_SECRET;
    try {
        const authHeader = req.headers.authorization;
        const orgHeader = (req.headers['x-org-id']) ? (req.headers['x-org-id']) : null;
        if (authHeader == null) {
            return res.status(401).json({ message: "Authorization header missing" });
        }
        const parts = authHeader.split(" ");
        if (parts.length !== 2 || parts[0] !== "Bearer") {
            return res.status(401).json({ message: "Token format is Bearer <token>" });
        }
        const token = parts[1];
        // Verify the token
        jsonwebtoken_1.default.verify(token, jwtSecret, (err, decoded) => __awaiter(void 0, void 0, void 0, function* () {
            if (err) {
                return res.status(401).json({ message: `Unauthorized #1: ${err === null || err === void 0 ? void 0 : err.message}` });
            }
            try {
                const { uuid } = decoded;
                const response = yield Admin_1.default.findOne({
                    where: { uuid }
                });
                if (!response) {
                    return res.status(401).json({ message: `Unauthorized #2: Un-authenticate or deleted User` });
                }
                req.auth = orgHeader ? Object.assign(Object.assign({}, response.toJSON()), { org_id: orgHeader }) : response;
                next();
            }
            catch (dbErr) {
                console.error("Database error:", dbErr);
                return res.status(500).json({ message: `Unauthorized #4: ${dbErr === null || dbErr === void 0 ? void 0 : dbErr.message}` });
            }
        }));
    }
    catch (err) {
        return res.status(401).json({ message: `Unauthorized #3: ${err === null || err === void 0 ? void 0 : err.message}` });
    }
});
exports.default = adminAuth;
