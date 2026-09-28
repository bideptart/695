import crypto from 'crypto';

const generatePassword = (username: string, secret: string): string => {
    const hmac = crypto.createHmac('sha1', secret); // Create HMAC using 'sha1' algorithm and the secret
    hmac.update(username); // Update the HMAC with the username
    const hash = hmac.digest(); // Get the raw binary hash
    return hash.toString('base64'); // Convert the hash to a Base64 string
}

/**
 * Every way the browser is allowed to reach the relay, best first.
 *
 * One UDP address is not enough. A browser on a network that blocks outbound
 * UDP gathers no relay candidate at all and fails silently - the call still
 * dials and still rings, then the carrier hangs up about fifteen seconds later
 * because no audio ever reached it. The extra TCP and TLS entries are the
 * fallback for exactly that case.
 *
 * TURN_URLS is a comma-separated list. TURN_URL is left alone and still
 * returned on its own, because older frontend builds read only that field.
 */
const readTurnUrls = (): string[] => {
    const configured: string[] = (process.env.TURN_URLS ?? "")
        .split(",")
        .map((value: string) => value.trim())
        .filter((value: string) => value.length > 0);

    if (configured.length > 0) {
        return configured;
    }

    const single: string = (process.env.TURN_URL ?? "").trim();
    return single.length > 0 ? [single] : [];
}

export const createCredentials = (extension: number): { turn_username: string, turn_password: string, stun_url: string, turn_url: string, turn_urls: string[], wss_url: string } => {
    let secret: string = process.env.TURN_PASSWORD ?? "";
    let validity: number = parseInt(process.env.TURN_VALIDITY ?? "") * 3600;
    let timestamp: number = Math.floor(Date.now() / 1000) + validity;
    let turn_username: string = timestamp + ":" + extension;
    let turn_password: string = generatePassword(turn_username, secret);

    let stun_url: string = process.env.STUN_URL ?? "";
    let turn_url: string = process.env.TURN_URL ?? "";
    let turn_urls: string[] = readTurnUrls();
    let wss_url: string = process.env.WSS_URL ?? "";

    return { turn_username, turn_password, stun_url, turn_url, turn_urls, wss_url }
}
