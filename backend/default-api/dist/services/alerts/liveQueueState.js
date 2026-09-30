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
exports.readLiveQueueState = exports.liveQueueReading = exports.waitingCallerFromDump = exports.parseUuidDump = exports.parseShowChannelsJson = exports.MAX_CHANNELS_TO_INSPECT = void 0;
/* MCM_LIVE_QUEUE_V1: the callers waiting in a queue right now, read off the switch.
 *
 * The two "right now" alert metrics - calls waiting and longest wait - cannot
 * come from call_history: a call is only written there once it has ended, so a
 * wait in progress is invisible. The switch, on the other hand, knows exactly
 * who is waiting: every caller a queue holds is a FreeSWITCH channel running
 * callcenter-queue.lua, and that script stamps the channel with
 *
 *   cc_queue_call          "true"           set the moment the script starts
 *   cc_queue_id            <queue uuid>     the queue the caller is in
 *   cc_agent_bridged       "true"/"false"   flips to true when an agent answers
 *   cc_queue_joined_epoch  <unix seconds>   when the caller joined the queue
 *
 * (see /etc/freeswitch/scripts/callcenter-queue.lua, lines 55-56 and 180-184).
 * A waiting caller is therefore: a live channel with cc_queue_call true and
 * cc_agent_bridged not true. The event feed the switch also publishes
 * (CUSTOM callcenter::queue) goes through esl-manager -> NATS -> socket-api
 * and the store it lands in has no writer today, so it is not used here; the
 * switch itself is asked, over the same ESL link lib/eslRegistrations already
 * uses for "show registrations".
 *
 * Two ESL commands: `show channels as json` for the list, then one `uuid_dump`
 * per channel for its variables. The parsing is pure and tested; only
 * readLiveQueueState talks to the switch. It answers null - never an empty
 * list - when the switch is not configured or could not be asked, so a rule
 * says "not measured" rather than "0 waiting" on a bad day.
 */
const eslRegistrations_1 = require("../../lib/eslRegistrations");
/* Beyond this many live channels the per-channel lookups are not attempted:
   the cron runs every five minutes and must not sit on the switch. A switch
   that busy is not one this box serves today (two channels on 15 Sep 2026). */
exports.MAX_CHANNELS_TO_INSPECT = 500;
/* `show channels as json` -> the channels worth asking about. Anything that is
   not the JSON the switch prints (an -ERR line, an empty body) is an empty
   list; the caller decides whether that means "nobody" or "unknown". */
const parseShowChannelsJson = (body) => {
    const text = String(body || "").trim();
    if (!text.startsWith("{"))
        return [];
    let parsed;
    try {
        parsed = JSON.parse(text);
    }
    catch (e) {
        return [];
    }
    const rows = Array.isArray(parsed === null || parsed === void 0 ? void 0 : parsed.rows) ? parsed.rows : [];
    const out = [];
    for (const row of rows) {
        const uuid = String((row === null || row === void 0 ? void 0 : row.uuid) || "").trim();
        if (!/^[0-9a-f-]{32,36}$/i.test(uuid))
            continue;
        const created = Number(row === null || row === void 0 ? void 0 : row.created_epoch);
        out.push({ uuid, created_epoch: Number.isFinite(created) && created > 0 ? created : 0 });
    }
    return out;
};
exports.parseShowChannelsJson = parseShowChannelsJson;
const decode = (value) => {
    try {
        return decodeURIComponent(value);
    }
    catch (e) {
        return value;
    }
};
/* `uuid_dump <uuid>` -> its variables. The switch prints one `Name: value` per
   line with values URL-encoded; channel variables carry a `variable_` prefix,
   which is kept so a caller reads `variable_cc_queue_id` exactly as the
   switch names it. An -ERR body (the channel hung up between the two
   commands) is an empty map. */
const parseUuidDump = (body) => {
    const vars = {};
    const text = String(body || "");
    if (text.trim().startsWith("-ERR"))
        return vars;
    for (const raw of text.split("\n")) {
        const line = raw.replace(/\r$/, "");
        const at = line.indexOf(": ");
        if (at <= 0)
            continue;
        const key = line.slice(0, at).trim();
        if (!key)
            continue;
        vars[key] = decode(line.slice(at + 2));
    }
    return vars;
};
exports.parseUuidDump = parseUuidDump;
const isTrue = (value) => String(value !== null && value !== void 0 ? value : "").trim().toLowerCase() === "true";
/* One channel's variables -> a waiting caller, or null when the channel is
   not a queue caller or has already been answered. */
const waitingCallerFromDump = (channel, vars) => {
    if (!isTrue(vars["variable_cc_queue_call"]))
        return null;
    const queue = String(vars["variable_cc_queue_id"] || "").trim();
    if (!queue)
        return null;
    if (isTrue(vars["variable_cc_agent_bridged"]))
        return null;
    const joined = Number(vars["variable_cc_queue_joined_epoch"]);
    const joined_epoch = Number.isFinite(joined) && joined > 0 ? joined : channel.created_epoch;
    return { uuid: channel.uuid, queue_uuid: queue, joined_epoch };
};
exports.waitingCallerFromDump = waitingCallerFromDump;
/**
 * The two numbers a rule is judged on, for the queues in scope.
 *
 * @param callers   every waiting caller on the switch, all companies
 * @param queueUuids the rule's scope (always explicit by the time it gets here)
 * @param now       the clock the cron runs on
 */
const liveQueueReading = (callers, queueUuids, now) => {
    const scope = new Set((queueUuids || []).map(String));
    const nowEpoch = Math.floor(now.getTime() / 1000);
    let waiting = 0;
    let longest = 0;
    for (const caller of callers || []) {
        if (!scope.has(String(caller.queue_uuid)))
            continue;
        waiting += 1;
        const waited = caller.joined_epoch > 0 ? Math.max(0, nowEpoch - caller.joined_epoch) : 0;
        if (waited > longest)
            longest = waited;
    }
    return { waiting, longest_wait_seconds: longest };
};
exports.liveQueueReading = liveQueueReading;
/**
 * Ask the switch who is waiting. Null when it cannot be asked (not configured,
 * unreachable, refused, or more channels than the cap) - the caller must treat
 * null as "unknown", never as "nobody waiting".
 */
const readLiveQueueState = (...args_1) => __awaiter(void 0, [...args_1], void 0, function* (env = process.env, api = eslRegistrations_1.eslApi) {
    if (!(0, eslRegistrations_1.eslConfigured)(env))
        return null;
    let channels;
    try {
        const body = yield api("show channels as json", env, 3000);
        if (String(body || "").trim().startsWith("-ERR"))
            return null;
        channels = (0, exports.parseShowChannelsJson)(body);
    }
    catch (e) {
        return null;
    }
    if (channels.length > exports.MAX_CHANNELS_TO_INSPECT)
        return null;
    const callers = [];
    for (const channel of channels) {
        let vars;
        try {
            vars = (0, exports.parseUuidDump)(yield api(`uuid_dump ${channel.uuid}`, env, 1500));
        }
        catch (e) {
            /* One channel that would not answer must not blank the reading;
               a channel that hung up mid-way is simply not waiting. */
            continue;
        }
        const caller = (0, exports.waitingCallerFromDump)(channel, vars);
        if (caller)
            callers.push(caller);
    }
    return callers;
});
exports.readLiveQueueState = readLiveQueueState;
