"use strict";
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
exports.eslConfigured = eslConfigured;
exports.isCurrent = isCurrent;
exports.parseShowRegistrations = parseShowRegistrations;
exports.eslApi = eslApi;
exports.liveRegistrationsFor = liveRegistrationsFor;
const net_1 = __importDefault(require("net"));
function eslConfigured(env = process.env) {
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
function isCurrent(reg, nowMs = Date.now()) {
    const expires = Number(reg === null || reg === void 0 ? void 0 : reg.expires);
    if (!Number.isFinite(expires) || expires <= 0)
        return true;
    return expires * 1000 > nowMs;
}
/** Parse the CSV body of `show registrations`. Pure; tested. */
function parseShowRegistrations(body) {
    const lines = String(body !== null && body !== void 0 ? body : "").split(/\r?\n/);
    const out = [];
    for (const line of lines) {
        if (!line || line.startsWith("reg_user,") || /^\d+ total\.?$/.test(line.trim()))
            continue;
        const cells = line.split(",");
        if (cells.length < 8)
            continue;
        const row = {};
        COLUMNS.forEach((c, i) => { var _a; return (row[c] = (_a = cells[i]) !== null && _a !== void 0 ? _a : ""); });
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
function eslApi(command, env = process.env, timeoutMs = 1500) {
    return new Promise((resolve, reject) => {
        const socket = net_1.default.createConnection({ host: String(env.FS_ESL_HOST), port: Number(env.FS_ESL_PORT) });
        let buffer = "";
        let stage = "auth";
        let done = false;
        const finish = (err, body = "") => {
            if (done)
                return;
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
                if (headerEnd < 0)
                    return;
                const header = buffer.slice(0, headerEnd);
                const lenMatch = header.match(/Content-Length:\s*(\d+)/i);
                const len = lenMatch ? Number(lenMatch[1]) : 0;
                if (buffer.length < headerEnd + 2 + len)
                    return; // body not complete yet
                const body = buffer.slice(headerEnd + 2, headerEnd + 2 + len);
                buffer = buffer.slice(headerEnd + 2 + len);
                if (/Content-Type:\s*auth\/request/i.test(header)) {
                    socket.write(`auth ${env.FS_ESL_PASSWORD}\n\n`);
                }
                else if (stage === "auth" && /Content-Type:\s*command\/reply/i.test(header)) {
                    if (!/Reply-Text:\s*\+OK/i.test(header))
                        return finish(new Error("esl auth refused"));
                    stage = "sent";
                    socket.write(`api ${command}\n\n`);
                }
                else if (stage === "sent" && /Content-Type:\s*api\/response/i.test(header)) {
                    return finish(null, body);
                }
            }
        });
    });
}
/** Registrations for one realm, keyed by bare user. Null when the switch
 *  could not be asked, so the caller can tell "nobody" from "unknown". */
function liveRegistrationsFor(realm_1) {
    return __awaiter(this, arguments, void 0, function* (realm, env = process.env) {
        if (!eslConfigured(env) || !realm)
            return null;
        try {
            const body = yield eslApi("show registrations", env);
            const want = realm.toLowerCase();
            const map = new Map();
            for (const r of parseShowRegistrations(body)) {
                if (r.realm.toLowerCase() !== want)
                    continue;
                if (!isCurrent(r))
                    continue;
                map.set(r.user.toLowerCase(), r);
            }
            return map;
        }
        catch (_a) {
            return null;
        }
    });
}
