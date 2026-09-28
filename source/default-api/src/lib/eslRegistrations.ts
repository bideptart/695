/* Ask FreeSWITCH, over its event socket, who is registered right now.
 *
 * One command, `show registrations`, returns every registration on the
 * switch as CSV. We keep the rows for one realm and hand back the bare SIP
 * user, the network address and the phone's user agent. Used by the desk
 * phone list to show Registered / Offline truthfully.
 *
 * Only ever called when FS_ESL_HOST, FS_ESL_PORT and FS_ESL_PASSWORD are set;
 * a box without a local switch leaves them unset and the list falls back to
 * "last seen". Everything here is best effort with a short cap, so a slow
 * switch can never slow the portal down by more than a second and a half.
 */

import net from "net";

export interface LiveRegistration {
    user: string; // "1000" or "1000_web"
    realm: string;
    network_ip: string;
    network_port: string;
    network_proto: string;
    agent: string; // FreeSWITCH puts the user agent in the metadata column when it has it
    expires: number;
}

export function eslConfigured(env: NodeJS.ProcessEnv = process.env): boolean {
    return Boolean(env.FS_ESL_HOST && env.FS_ESL_PORT && env.FS_ESL_PASSWORD);
}

/* The CSV columns `show registrations` prints, in order. */
const COLUMNS = ["reg_user", "realm", "token", "url", "expires", "network_ip", "network_port", "network_proto", "hostname", "metadata"];

/** Is this registration still current?
 *
 * `expires` is an absolute Unix time, and `show registrations` keeps printing
 * a row after that moment has passed - FreeSWITCH only drops it when its own
 * cleanup pass comes round. Counting those rows made a phone that had been
 * unplugged carry on reporting "Registered" for minutes afterwards, which is
 * exactly the thing this list exists to tell the truth about.
 *
 * A row with no usable expiry is kept. The switch has told us it is there and
 * has not told us when it lapses; throwing it away would invent an outage.
 */
export function isCurrent(reg: Pick<LiveRegistration, "expires">, nowMs: number = Date.now()): boolean {
    const expires = Number(reg?.expires);
    if (!Number.isFinite(expires) || expires <= 0) return true;
    return expires * 1000 > nowMs;
}

/** Parse the CSV body of `show registrations`. Pure; tested. */
export function parseShowRegistrations(body: string): LiveRegistration[] {
    const lines = String(body ?? "").split(/\r?\n/);
    const out: LiveRegistration[] = [];
    for (const line of lines) {
        if (!line || line.startsWith("reg_user,") || /^\d+ total\.?$/.test(line.trim())) continue;
        const cells = line.split(",");
        if (cells.length < 8) continue;
        const row: Record<string, string> = {};
        COLUMNS.forEach((c, i) => (row[c] = cells[i] ?? ""));
        /* the url column itself contains commas in odd cases; the fixed
           columns we need are before it, and metadata is the tail */
        out.push({
            user: row.reg_user,
            realm: row.realm,
            network_ip: row.network_ip,
            network_port: row.network_port,
            network_proto: row.network_proto,
            agent: cells.slice(9).join(",").trim(),
            expires: Number(row.expires) || 0,
        });
    }
    return out;
}

/** Run one `api` command over ESL and return its body. */
export function eslApi(command: string, env: NodeJS.ProcessEnv = process.env, timeoutMs = 1500): Promise<string> {
    return new Promise((resolve, reject) => {
        const socket = net.createConnection({ host: String(env.FS_ESL_HOST), port: Number(env.FS_ESL_PORT) });
        let buffer = "";
        let stage: "auth" | "sent" = "auth";
        let done = false;
        const finish = (err: Error | null, body = "") => {
            if (done) return;
            done = true;
            clearTimeout(timer);
            socket.destroy();
            err ? reject(err) : resolve(body);
        };
        const timer = setTimeout(() => finish(new Error("esl timeout")), timeoutMs);
        socket.on("error", (e) => finish(e));
        socket.on("data", (chunk) => {
            buffer += chunk.toString("utf8");
            for (;;) {
                const headerEnd = buffer.indexOf("\n\n");
                if (headerEnd < 0) return;
                const header = buffer.slice(0, headerEnd);
                const lenMatch = header.match(/Content-Length:\s*(\d+)/i);
                const len = lenMatch ? Number(lenMatch[1]) : 0;
                if (buffer.length < headerEnd + 2 + len) return; // body not complete yet
                const body = buffer.slice(headerEnd + 2, headerEnd + 2 + len);
                buffer = buffer.slice(headerEnd + 2 + len);
                if (/Content-Type:\s*auth\/request/i.test(header)) {
                    socket.write(`auth ${env.FS_ESL_PASSWORD}\n\n`);
                } else if (stage === "auth" && /Content-Type:\s*command\/reply/i.test(header)) {
                    if (!/Reply-Text:\s*\+OK/i.test(header)) return finish(new Error("esl auth refused"));
                    stage = "sent";
                    socket.write(`api ${command}\n\n`);
                } else if (stage === "sent" && /Content-Type:\s*api\/response/i.test(header)) {
                    return finish(null, body);
                }
            }
        });
    });
}

/** Registrations for one realm, keyed by bare user. Null when the switch
 *  could not be asked, so the caller can tell "nobody" from "unknown". */
export async function liveRegistrationsFor(realm: string, env: NodeJS.ProcessEnv = process.env): Promise<Map<string, LiveRegistration> | null> {
    if (!eslConfigured(env) || !realm) return null;
    try {
        const body = await eslApi("show registrations", env);
        const want = realm.toLowerCase();
        const map = new Map<string, LiveRegistration>();
        for (const r of parseShowRegistrations(body)) {
            if (r.realm.toLowerCase() !== want) continue;
            if (!isCurrent(r)) continue;
            map.set(r.user.toLowerCase(), r);
        }
        return map;
    } catch {
        return null;
    }
}
