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
exports.synthesizeAzureTtsSpeech = void 0;
const axios_1 = __importDefault(require("axios"));
const AZURE_SPEECH_SERVICE = "AZURE_SPEECH";
const escapeXml = (value) => {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
};
const createAzureTtsError = (message, statusCode, data = {}) => {
    const error = new Error(message);
    error.statusCode = statusCode;
    error.data = Object.assign({ service: AZURE_SPEECH_SERVICE }, data);
    return error;
};
const synthesizeAzureTtsSpeech = (_a) => __awaiter(void 0, [_a], void 0, function* ({ text, shortName, locale, speechKey, speechRegion }) {
    var _b, _c, _d;
    const configuredSpeechKey = String((_b = speechKey !== null && speechKey !== void 0 ? speechKey : process.env.AZURE_GLOBAL_SPEECH_KEY) !== null && _b !== void 0 ? _b : "").trim();
    const configuredSpeechRegion = String((_c = speechRegion !== null && speechRegion !== void 0 ? speechRegion : process.env.AZURE_GLOBAL_SPEECH_REGION) !== null && _c !== void 0 ? _c : "").trim();
    const normalizedSpeechKey = String(configuredSpeechKey !== null && configuredSpeechKey !== void 0 ? configuredSpeechKey : "").trim();
    const normalizedSpeechRegion = String(configuredSpeechRegion !== null && configuredSpeechRegion !== void 0 ? configuredSpeechRegion : "").trim();
    const outputFormat = "audio-16khz-128kbitrate-mono-mp3";
    if (!normalizedSpeechKey || !normalizedSpeechRegion) {
        throw createAzureTtsError("Azure Speech credentials are not configured", 422, {
            missing: [
                ...(!normalizedSpeechKey ? ["AZURE_GLOBAL_SPEECH_KEY"] : []),
                ...(!normalizedSpeechRegion ? ["AZURE_GLOBAL_SPEECH_REGION"] : []),
            ],
        });
    }
    const ssml = `<speak version='1.0' xml:lang='${escapeXml(locale)}' xmlns='http://www.w3.org/2001/10/synthesis'><voice name='${escapeXml(shortName)}'>${escapeXml(text)}</voice></speak>`;
    try {
        const endpoint = `https://${normalizedSpeechRegion}.tts.speech.microsoft.com/cognitiveservices/v1`;
        const response = yield axios_1.default.post(endpoint, ssml, {
            headers: {
                "Ocp-Apim-Subscription-Key": normalizedSpeechKey,
                "Content-Type": "application/ssml+xml",
                "X-Microsoft-OutputFormat": outputFormat,
                "User-Agent": "mycountrymobile-api",
            },
            responseType: "arraybuffer",
            timeout: 30000,
        });
        return Buffer.from(response.data);
    }
    catch (error) {
        console.error("synthesizeAzureTtsSpeech ~ error:", error);
        if (axios_1.default.isAxiosError(error)) {
            const azureStatus = Number((_d = error.response) === null || _d === void 0 ? void 0 : _d.status);
            const isAzureAuthError = [401, 403].includes(azureStatus);
            throw createAzureTtsError(isAzureAuthError ? "Azure Speech authentication failed" : "Unable to synthesize speech", isAzureAuthError ? 502 : (azureStatus || 500));
        }
        throw error;
    }
});
exports.synthesizeAzureTtsSpeech = synthesizeAzureTtsSpeech;
