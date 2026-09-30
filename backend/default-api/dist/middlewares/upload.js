"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.uploadCsvExcelOnly = exports.upload = void 0;
const multer_1 = __importDefault(require("multer"));
const csvExcelMimeTypes = new Set([
    "text/csv",
    "application/csv",
    "application/vnd.ms-excel",
    "application/xls",
    "application/x-xls",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);
const csvExcelFileFilter = (req, file, cb) => {
    const originalName = (file === null || file === void 0 ? void 0 : file.originalname) || "";
    const mimeType = ((file === null || file === void 0 ? void 0 : file.mimetype) || "").toLowerCase();
    const hasValidExtension = /\.(csv|xls|xlsx)$/i.test(originalName);
    const hasValidMimeType = csvExcelMimeTypes.has(mimeType);
    if (hasValidExtension || hasValidMimeType) {
        return cb(null, true);
    }
    req.fileValidationError = "Only CSV and Excel files are allowed.";
    return cb(null, false);
};
exports.upload = (0, multer_1.default)({
    storage: multer_1.default.memoryStorage(),
    limits: {
        fileSize: 10 * 1024 * 1024, // 10 MB
        files: 5,
    },
});
exports.uploadCsvExcelOnly = (0, multer_1.default)({
    storage: multer_1.default.memoryStorage(),
    fileFilter: csvExcelFileFilter,
    limits: {
        fileSize: 10 * 1024 * 1024,
        files: 1,
    },
});
