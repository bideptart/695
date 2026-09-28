import axios from "axios";

type AzureTtsSynthesizeParams = {
    text: string;
    shortName: string;
    locale: string;
    speechKey?: string;
    speechRegion?: string;
};

const AZURE_SPEECH_SERVICE = "AZURE_SPEECH";

const escapeXml = (value: string): string => {
    return value
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/"/g, "&quot;")
        .replace(/'/g, "&apos;");
};

const createAzureTtsError = (message: string, statusCode: number, data: Record<string, any> = {}) => {
    const error: any = new Error(message);
    error.statusCode = statusCode;
    error.data = {
        service: AZURE_SPEECH_SERVICE,
        ...data,
    };
    return error;
};

export const synthesizeAzureTtsSpeech = async ({ text, shortName, locale, speechKey, speechRegion }: AzureTtsSynthesizeParams): Promise<Buffer> => {
    const configuredSpeechKey = String(speechKey ?? process.env.AZURE_GLOBAL_SPEECH_KEY ?? "").trim();
    const configuredSpeechRegion = String(speechRegion ?? process.env.AZURE_GLOBAL_SPEECH_REGION ?? "").trim();
    const normalizedSpeechKey = String(configuredSpeechKey ?? "").trim();
    const normalizedSpeechRegion = String(configuredSpeechRegion ?? "").trim();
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
        const response = await axios.post(endpoint, ssml, {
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
    } catch (error: any) {
        console.error("synthesizeAzureTtsSpeech ~ error:", error);
        if (axios.isAxiosError(error)) {
            const azureStatus = Number(error.response?.status);
            const isAzureAuthError = [401, 403].includes(azureStatus);

            throw createAzureTtsError(
                isAzureAuthError ? "Azure Speech authentication failed" : "Unable to synthesize speech",
                isAzureAuthError ? 502 : (azureStatus || 500),
            );
        }

        throw error;
    }
};
