import mimeTypes from "mime-types"

export const sleep = (ms: number): Promise<void> => {
    return new Promise((resolve) => setTimeout(resolve, ms));
};

export const base64Encode = (text: any): Promise<string> => {
    return new Promise((resolve) => Buffer.from(text).toString("base64"));
}

export const base64Decode = (encodedText: string): Promise<string> => {
    return new Promise((resolve) => Buffer.from(encodedText, "base64").toString("utf-8"));
}

export function getContentTypeByFileName(fileName: string) {
    const contentType = mimeTypes.lookup(fileName);
    return contentType || 'application/octet-stream';
}

export function getMimeType(ext: string): string {
    const mimeTypes: Record<string, string> = {
        mp4: "video/mp4",
        mp3: "audio/mpeg",
        wav: "audio/wav",
        png: "image/png",
        pdf: "application/pdf",
        txt: "text/plain",
        doc: "application/msword",
        csv: "text/csv",
        json: "application/json",
        msi: "application/octet-stream",
        dmg: "application/octet-stream",
    };

    return mimeTypes[ext] || "image/jpeg";
}