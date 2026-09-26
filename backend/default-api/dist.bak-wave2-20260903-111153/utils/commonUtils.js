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
exports.getDidType = exports.formatToE164 = exports.subjectHandlerMap = exports.sleep = void 0;
exports.getMimeType = getMimeType;
exports.getDidTypeRequestData = getDidTypeRequestData;
const sleep = (ms) => {
    return new Promise((resolve) => setTimeout(resolve, ms));
};
exports.sleep = sleep;
const subjectHandlerMap = (subject) => __awaiter(void 0, void 0, void 0, function* () {
    const handlerMap = {
    // "main.ai.agent.data": user.mainDashAgentData,
    };
    return handlerMap[subject];
});
exports.subjectHandlerMap = subjectHandlerMap;
function getMimeType(ext) {
    const mimeTypes = {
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
;
const formatToE164 = (number, countryIso = "") => {
    if (!number)
        return "";
    // Remove non-digits
    let cleanNumber = String(number).replace(/\D/g, "");
    // If already in +E164 format
    if (String(number).startsWith("+"))
        return String(number);
    // Basic rules per country
    switch (countryIso.toUpperCase()) {
        case "US":
        case "CA":
            return `+1${cleanNumber}`;
        case "GB":
            return `+44${cleanNumber}`;
        case "AU":
            return `+61${cleanNumber}`;
        case "DE":
            return `+49${cleanNumber}`;
        case "IN":
            return `+91${cleanNumber}`;
        case "FR":
            return `+33${cleanNumber}`;
        default:
            // fallback: assume already contains correct national code
            return cleanNumber.startsWith("+") ? cleanNumber : `+${cleanNumber}`;
    }
};
exports.formatToE164 = formatToE164;
const getDidType = (didType) => {
    switch (didType.toLowerCase()) {
        case "local":
            return "L";
        case "tollfree":
            return "T";
        case "national":
            return "N";
        default:
            return "L"; // default to local if unknown
    }
};
exports.getDidType = getDidType;
function getDidTypeRequestData(input) {
    if (!input)
        return null;
    // If direct string (e.g. "Mobile")
    if (typeof input === "string") {
        return normalizeDidType(input);
    }
    // If object with value key
    if (typeof input === "object" && (input.value || input.label)) {
        return normalizeDidType(input.label);
    }
    return null;
}
// Normalize variations
function normalizeDidType(str) {
    const s = str.toString().trim().toLowerCase();
    if (["mobile"].includes(s))
        return "M";
    if (["local"].includes(s))
        return "L";
    if (["national"].includes(s))
        return "N";
    // handle toll free variations
    if (["tollfree", "toll-free", "toll free"].includes(s))
        return "T";
    return "L"; // fallback
}
