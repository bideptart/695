import multer from 'multer';

const storage = multer.memoryStorage();

export const upload = multer({
    storage: multer.memoryStorage(),
    limits: {
        fileSize: 50 * 1024 * 1024, // 50 MB
    },
});