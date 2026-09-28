import multer from "multer";

const csvExcelMimeTypes = new Set([
    "text/csv",
    "application/csv",
    "application/vnd.ms-excel",
    "application/xls",
    "application/x-xls",
    "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
]);

const csvExcelFileFilter: multer.Options["fileFilter"] = (req, file, cb) => {
    const originalName = file?.originalname || "";
    const mimeType = (file?.mimetype || "").toLowerCase();
    const hasValidExtension = /\.(csv|xls|xlsx)$/i.test(originalName);
    const hasValidMimeType = csvExcelMimeTypes.has(mimeType);

    if (hasValidExtension || hasValidMimeType) {
        return cb(null, true);
    }

    (req as any).fileValidationError = "Only CSV and Excel files are allowed.";
    return cb(null, false);
};

export const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 10 * 1024 * 1024, // 10 MB
        files: 5,
    },
});

export const uploadCsvExcelOnly = multer({
    storage: multer.memoryStorage(),
    fileFilter: csvExcelFileFilter,
    limits: {
        fileSize: 10 * 1024 * 1024,
        files: 1,
    },
});
