/* Desk phone provisioning: the files a phone asks for, and how to build them.
 *
 * A phone points at ONE address, PROVISIONING_URL (…/prov/), and asks for
 * files by well-known names. Which names depends on the maker:
 *
 *   Yealink   y000000000000.boot          optional boot file      -> we 404, phone falls back
 *             y0000000000XX.cfg           model-common settings    -> harmless defaults, no secrets
 *             <mac>.cfg                   THIS phone's settings    -> needs the phone's own login
 *   Poly      000000000000.cfg            generic master           -> points at <mac>-phone.cfg
 *             <mac>.cfg                   THIS phone's master      -> needs login
 *             <mac>-phone.cfg             THIS phone's settings    -> needs login
 *   Cisco     spa<model>.cfg, <model>.xml model-common (SPA / MPP)  -> points at the MAC file, no secrets
 *             spa<mac>.cfg, <mac>.cfg, <mac>.xml   THIS phone      -> needs login (flat profile XML)
 *   Grandstream cfg.xml, cfg<model>.xml   model-common             -> points at us, no secrets
 *             cfg<mac>.xml                THIS phone's settings    -> needs login (P-value XML)
 *   Poly OBi  obi<mac>.xml                THIS phone's settings    -> needs login (OBi ParameterList XML)
 *
 * Everything with a MAC in the name carries the SIP password and is served only
 * to a request that presents that phone's provisioning login (Basic auth). An
 * unknown MAC and a wrong password both get the same 401, so nobody can learn
 * which MACs exist by guessing. Pure functions; tested in
 * backend-patches/desk-phones/tests/provisioning-test.cjs.
 */

import { normaliseMac, normaliseModel } from "./sipDeviceLogic";

export type ProvisioningFile =
    | { kind: "ignore"; name: string }
    | { kind: "yealink-common"; name: string; model_code: string }
    | { kind: "poly-common"; name: string }
    | { kind: "cisco-common"; name: string }
    | { kind: "grandstream-common"; name: string }
    | { kind: "mac-master"; name: string; mac: string }
    | { kind: "poly-phone"; name: string; mac: string }
    | { kind: "unknown"; name: string };

/** Which file is being asked for. Only the last path segment matters. */
export function parseProvisioningPath(path: unknown): ProvisioningFile {
    const raw = String(path ?? "").split("?")[0].split("/").filter(Boolean).pop() ?? "";
    const name = raw.toLowerCase();
    if (!name) return { kind: "unknown", name };
    if (name === "y000000000000.boot") return { kind: "ignore", name };
    let m = name.match(/^y0000000000([0-9a-f]{2})\.cfg$/);
    if (m) return { kind: "yealink-common", name, model_code: m[1] };
    if (name === "000000000000.cfg") return { kind: "poly-common", name };
    m = name.match(/^([0-9a-f]{12})-phone\.cfg$/);
    if (m) return { kind: "poly-phone", name, mac: m[1] };
    /* Poly OBi Edition: the phone is told to fetch obi<mac>.xml. */
    m = name.match(/^obi([0-9a-f]{12})\.xml$/);
    if (m) return { kind: "mac-master", name, mac: m[1] };
    /* Grandstream: cfg<mac>.xml is the phone, cfg.xml / cfg<model>.xml are common. */
    m = name.match(/^cfg([0-9a-f]{12})\.xml$/);
    if (m) return { kind: "mac-master", name, mac: m[1] };
    if (/^cfg[a-z0-9]*\.xml$/.test(name)) return { kind: "grandstream-common", name };
    /* Cisco SPA: spa<mac>.cfg is the phone, spa<model>.cfg (spa504g.cfg) is common.
       Cisco MPP: <mac>.cfg / <mac>.xml the phone, <model>.xml common. */
    m = name.match(/^spa([0-9a-f]{12})\.cfg$/);
    if (m) return { kind: "mac-master", name, mac: m[1] };
    if (/^spa[a-z0-9]+\.cfg$/.test(name)) return { kind: "cisco-common", name };
    m = name.match(/^([0-9a-f]{12})\.(cfg|xml)$/);
    if (m) return { kind: "mac-master", name, mac: m[1] };
    if (/^[a-z0-9\-]+\.xml$/.test(name) && !/^[0-9a-f]{12}\.xml$/.test(name)) return { kind: "cisco-common", name };
    return { kind: "unknown", name };
}

/** "Basic base64(user:pass)" -> { user, password }, or null. */
export function parseBasicAuth(header: unknown): { user: string; password: string } | null {
    const h = String(header ?? "");
    const m = h.match(/^\s*Basic\s+([A-Za-z0-9+/=]+)\s*$/i);
    if (!m) return null;
    let decoded = "";
    try {
        decoded = Buffer.from(m[1], "base64").toString("utf8");
    } catch {
        return null;
    }
    const idx = decoded.indexOf(":");
    if (idx < 0) return null;
    return { user: decoded.slice(0, idx), password: decoded.slice(idx + 1) };
}

/** True when the login names this MAC and the secret matches, compared in
 *  constant time so a wrong guess takes as long as a right one. */
export function basicAuthMatches(auth: { user: string; password: string } | null, mac: string, secret: string): boolean {
    if (!auth) return false;
    const wantMac = normaliseMac(mac);
    const gotMac = normaliseMac(auth.user);
    if (!wantMac || !gotMac || wantMac !== gotMac) return false;
    const a = Buffer.from(auth.password, "utf8");
    const b = Buffer.from(secret, "utf8");
    if (a.length !== b.length) return false;
    let diff = 0;
    for (let i = 0; i < a.length; i += 1) diff |= a[i] ^ b[i];
    return diff === 0;
}

export type SipTransport = "udp" | "tcp" | "tls";

export function normaliseTransport(raw: unknown): SipTransport {
    const s = String(raw ?? "").trim().toLowerCase();
    return s === "udp" || s === "tls" ? s : "tcp";
}

export function sipPortFor(transport: SipTransport): number {
    return transport === "tls" ? 5061 : 5060;
}

/** PROVISIONING_URL with exactly one trailing slash, or "" when unset. */
export function provisioningUrl(env: NodeJS.ProcessEnv = process.env): string {
    const raw = String(env.PROVISIONING_URL ?? "").trim();
    if (!raw) return "";
    return raw.endsWith("/") ? raw : `${raw}/`;
}

/** SIP_PHONE_TRANSPORT (udp|tcp|tls, default tcp) and the port that goes with it. */
export function phoneTransport(env: NodeJS.ProcessEnv = process.env): { transport: SipTransport; port: number } {
    const transport = normaliseTransport(env.SIP_PHONE_TRANSPORT);
    return { transport, port: sipPortFor(transport) };
}

/** The transport THIS handset is told to use: the company default, unless the
 *  model cannot follow it. The Linksys-era Cisco SPA900 phones speak TLS 1.0
 *  only, which nothing on our side accepts any more, and their firmware is
 *  UDP-only besides; pointed at 5061 they would simply fall off. They stay on
 *  UDP/5060, which is also what the Credentials screen shows for them. Every
 *  other supported model has done TLS 1.2 for years. */
export function phoneTransportFor(vendor: unknown, model: unknown, env: NodeJS.ProcessEnv = process.env): { transport: SipTransport; port: number } {
    const m = normaliseModel(model);
    if (String(vendor ?? "").toLowerCase() === "cisco" && /^SPA9\d\d/.test(m)) {
        return { transport: "udp", port: sipPortFor("udp") };
    }
    return phoneTransport(env);
}

export interface PhoneConfigContext {
    mac: string;
    vendor: string;
    model: string;
    username: string;
    password: string;
    display_name: string;
    label: string;
    realm: string;
    proxy_host: string;
    transport: SipTransport;
    port: number;
    prov_url: string;
    prov_user: string;
    prov_password: string;
    admin_password: string | null;
    resync_minutes: number;
}

/* Yealink's config format is one key per line; a value must not contain a
   newline, and the label is what the person sees on the screen. */
const line = (v: unknown, max = 99) => String(v ?? "").replace(/[\r\n]+/g, " ").trim().slice(0, max);

/* What the Message key on a handset dials to hear the person's own messages.
   The switch answers this code by playing back that extension's unread
   voicemail; *97 is the long-standing convention for "my own mailbox" and it
   is what the router is listening for. Keep the two in step. */
export const VOICEMAIL_CODE = "*97";

/* SRTP_OFFER_NOTE - why every make is set to REQUIRE encryption rather than
   prefer it, measured on the live switch 11 Sep 2026.
 *
 * Every vendor's "optional" setting produces the same illegal offer: the
 * crypto keys inside a plain `m=audio ... RTP/AVP` line. RFC 3711 does not
 * allow that, and it fails twice over.
 *
 *   - Left alone, FreeSWITCH refuses the whole call with 488 and the handset
 *     cannot dial at all.
 *   - Told to accept it (`rtp_allow_crypto_in_avp`), FreeSWITCH sets up the
 *     encryption, answers 200 OK, and then puts `m=audio 0` in that answer -
 *     media switched off. The phone rings off a third of a second later. To
 *     the person holding it, both look like "call rejected".
 *
 * Offer `RTP/SAVP` instead and the same switch answers with a real port and a
 * real codec. Requiring encryption is what produces that offer. It costs
 * nothing here: the leg this governs always terminates on our own switch,
 * which does SRTP, and the far half of the call is negotiated separately. */

const YEALINK_TRANSPORT: Record<SipTransport, string> = { udp: "0", tcp: "1", tls: "2" };

/** The whole configuration for one Yealink handset. */
export function buildYealinkConfig(c: PhoneConfigContext): string {
    const out: string[] = ["#!version:1.0.0.1", ""];
    const add = (k: string, v: unknown) => out.push(`${k} = ${line(v)}`);
    add("account.1.enable", "1");
    add("account.1.label", c.label || c.display_name || c.username);
    add("account.1.display_name", c.display_name || c.label || c.username);
    add("account.1.auth_name", c.username);
    add("account.1.user_name", c.username);
    add("account.1.password", c.password);
    add("account.1.sip_server.1.address", c.realm);
    add("account.1.sip_server.1.port", c.port);
    add("account.1.sip_server.1.transport_type", YEALINK_TRANSPORT[c.transport]);
    add("account.1.sip_server.1.expires", "300");
    add("account.1.sip_server.1.retry_counts", "3");
    add("account.1.outbound_proxy_enable", "1");
    add("account.1.outbound_proxy.1.address", c.proxy_host);
    add("account.1.outbound_proxy.1.port", c.port);
    /* 2 = every call is encrypted, not 1 = "optional". Optional is the one
       setting that does not work: see SRTP_OFFER_NOTE. */
    add("account.1.srtp_encryption", c.transport === "tls" ? "2" : "0");
    add("account.1.dtmf.type", "1"); // RFC 2833
    /* The message waiting light. The phone has to ASK before it can be told:
       it subscribes to "message-summary" for its own account, and the switch
       answers with the unread count. Without this key the phone never asks,
       and the lamp stays dark however many messages are waiting.
       `subscribe_mwi_to_vm = 0` means it subscribes for its own account rather
       than to a separate voicemail number, which is what our switch answers. */
    add("account.1.subscribe_mwi", "1");
    add("account.1.subscribe_mwi_expires", "3600");
    add("account.1.subscribe_mwi_to_vm", "0");
    add("voice_mail.number.1", VOICEMAIL_CODE);
    out.push("");
    /* Keep coming back here for changes: label, password rotation, new keys. */
    add("static.auto_provision.server.url", c.prov_url);
    add("static.auto_provision.server.username", c.prov_user);
    add("static.auto_provision.server.password", c.prov_password);
    add("static.auto_provision.power_on", "1");
    add("static.auto_provision.repeat.enable", "1");
    add("static.auto_provision.repeat.minutes", String(c.resync_minutes));
    add("static.auto_provision.dhcp_option.enable", "0");
    add("static.auto_provision.pnp_enable", "0");
    out.push("");
    add("local_time.ntp_server1", "time.google.com");
    add("local_time.ntp_server2", "pool.ntp.org");
    if (c.admin_password) {
        out.push("");
        add("static.security.user_password", `admin:${c.admin_password}`);
    }
    out.push("");
    return out.join("\n");
}

/** Model-common Yealink file: nothing secret, just the habit of checking back. */
export function buildYealinkCommon(prov_url: string, resync_minutes: number): string {
    return [
        "#!version:1.0.0.1",
        "",
        `static.auto_provision.server.url = ${line(prov_url)}`,
        "static.auto_provision.power_on = 1",
        "static.auto_provision.repeat.enable = 1",
        `static.auto_provision.repeat.minutes = ${resync_minutes}`,
        "",
    ].join("\n");
}

const xmlAttr = (v: unknown) =>
    String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/"/g, "&quot;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/[\r\n]+/g, " ");

const POLY_TRANSPORT: Record<SipTransport, string> = { udp: "UDPOnly", tcp: "TCPOnly", tls: "TLS" };

/** Poly's generic master: every phone that has no file of its own reads this
 *  and is sent to its own <mac>-phone.cfg. */
export function buildPolyCommonMaster(): string {
    return (
        '<?xml version="1.0" standalone="yes"?>\n' +
        '<APPLICATION APP_FILE_PATH="sip.ld" CONFIG_FILES="[PHONE_MAC_ADDRESS]-phone.cfg" MISC_FILES="" LOG_FILE_DIRECTORY="" OVERRIDES_DIRECTORY="" CONTACTS_DIRECTORY="" LICENSE_DIRECTORY="" USER_PROFILES_DIRECTORY="" CALL_LISTS_DIRECTORY=""/>\n'
    );
}

/** Poly's per-phone master. */
export function buildPolyMaster(mac: string): string {
    const m = normaliseMac(mac) ?? "";
    return (
        '<?xml version="1.0" standalone="yes"?>\n' +
        `<APPLICATION APP_FILE_PATH="sip.ld" CONFIG_FILES="${m}-phone.cfg" MISC_FILES="" LOG_FILE_DIRECTORY="" OVERRIDES_DIRECTORY="" CONTACTS_DIRECTORY="" LICENSE_DIRECTORY="" USER_PROFILES_DIRECTORY="" CALL_LISTS_DIRECTORY=""/>\n`
    );
}

/** host/path form Poly wants for its provisioning server name (no scheme). */
export function polyServerName(prov_url: string): string {
    return String(prov_url ?? "").replace(/^[a-z]+:\/\//i, "").replace(/\/+$/, "");
}

/** The whole configuration for one Poly handset (UC Software and Edge E). */
export function buildPolyPhoneConfig(c: PhoneConfigContext): string {
    const t = POLY_TRANSPORT[c.transport];
    const attrs: Array<[string, unknown]> = [
        ["reg.1.address", c.username],
        ["reg.1.auth.userId", c.username],
        ["reg.1.auth.password", c.password],
        ["reg.1.label", c.label || c.display_name || c.username],
        ["reg.1.displayName", c.display_name || c.label || c.username],
        ["reg.1.server.1.address", c.realm],
        ["reg.1.server.1.port", c.port],
        ["reg.1.server.1.transport", t],
        ["reg.1.server.1.expires", "300"],
        ["reg.1.outboundProxy.address", c.proxy_host],
        ["reg.1.outboundProxy.port", c.port],
        ["reg.1.outboundProxy.transport", t],
        /* Media encryption follows the signalling: over TLS the phone offers
           SRTP and accepts plain RTP from a far end that cannot; over UDP/TCP
           a crypto offer would only be a key sent in the clear. */
        ["sec.srtp.enable", c.transport === "tls" ? "1" : "0"],
        ["sec.srtp.offer", c.transport === "tls" ? "1" : "0"],
        /* Required, not optional: see SRTP_OFFER_NOTE. */
        ["sec.srtp.require", c.transport === "tls" ? "1" : "0"],
        /* The message waiting light. Poly only sends the SUBSCRIBE when this
           carries a contact: "if non-Null, the phone will send a SUBSCRIBE
           request to this contact after boot-up" (UC Software Administrator
           Guide). It is the phone's own address, because a handset's mailbox
           subscription is named by its LOGIN, not by the extension - measured
           on the live switch 9 Sep 2026, where every subscription for
           extension 2002 read "2002_p1". `msg.mwi.1.callBackMode` is left at
           its default of "registration". */
        ["msg.mwi.1.subscribe", `sip:${c.username}@${c.realm}`],
        /* Out of the box the Messages key calls the phone's own line back,
           which reaches the person's own voicemail greeting rather than their
           messages. Point it at the retrieval code instead. */
        ["msg.mwi.1.callBackMode", "contact"],
        ["msg.mwi.1.callBack", VOICEMAIL_CODE],
        ["device.set", "1"],
        ["device.prov.serverType.set", "1"],
        ["device.prov.serverType", "HTTPS"],
        ["device.prov.serverName.set", "1"],
        ["device.prov.serverName", polyServerName(c.prov_url)],
        ["device.prov.user.set", "1"],
        ["device.prov.user", c.prov_user],
        ["device.prov.password.set", "1"],
        ["device.prov.password", c.prov_password],
        ["prov.polling.enabled", "1"],
        ["prov.polling.mode", "rel"],
        ["prov.polling.period", String(c.resync_minutes * 60)],
        ["tcpIpApp.sntp.address", "time.google.com"],
    ];
    if (c.admin_password) {
        attrs.push(["device.auth.localAdminPassword.set", "1"], ["device.auth.localAdminPassword", c.admin_password]);
    }
    const body = attrs.map(([k, v]) => `  ${k}="${xmlAttr(v)}"`).join("\n");
    return `<?xml version="1.0" encoding="utf-8" standalone="yes"?>\n<PHONE_CONFIG>\n <ALL\n${body}\n />\n</PHONE_CONFIG>\n`;
}

/* ---------- Cisco: SPA (Linksys) and MPP share the "flat profile" XML ---------- */

const xmlText = (v: unknown) =>
    String(v ?? "")
        .replace(/&/g, "&amp;")
        .replace(/</g, "&lt;")
        .replace(/>/g, "&gt;")
        .replace(/[\r\n]+/g, " ");

const CISCO_TRANSPORT: Record<SipTransport, string> = { udp: "UDP", tcp: "TCP", tls: "TLS" };

/** The resync rule a Cisco phone keeps: its own login inside the rule, so
 *  every later fetch carries it. `$MA` is expanded by the phone. */
export function ciscoProfileRule(prov_url: string, prov_user: string, prov_password: string): string {
    return `[--uid ${prov_user} --pwd ${prov_password}] ${prov_url}spa$MA.cfg`;
}

/** The whole configuration for one Cisco SPA or MPP handset. */
export function buildCiscoConfig(c: PhoneConfigContext): string {
    const t = CISCO_TRANSPORT[c.transport];
    const rows: Array<[string, unknown]> = [
        ["Line_Enable_1_", "Yes"],
        ["Display_Name_1_", c.display_name || c.label || c.username],
        ["User_ID_1_", c.username],
        ["Auth_ID_1_", c.username],
        ["Use_Auth_ID_1_", "Yes"],
        ["Password_1_", c.password],
        ["Proxy_1_", c.realm],
        ["Outbound_Proxy_1_", `${c.proxy_host}:${c.port}`],
        ["Use_Outbound_Proxy_1_", "Yes"],
        ["Use_OB_Proxy_In_Dialog_1_", "Yes"],
        ["Register_1_", "Yes"],
        ["Register_Expires_1_", "300"],
        ["SIP_Transport_1_", t],
        ["SIP_Port_1_", String(5060)],
        /* SRTP with the signalling: "Optional" offers it and still accepts a
           plain answer. SPA900-series phones never see TLS here (see
           phoneTransportFor), so they never get these keys either. */
        ["Secure_Call_Serv", c.transport === "tls" ? "Yes" : "No"],
        ["SRTP_Method", "s-descriptor"],
        ["Secure_Call_Option_1_", c.transport === "tls" ? "Required" : "Disabled"],
        ["DTMF_Tx_Method_1_", "Auto"],
        /* The message waiting light.

           `Voice_Mail_Server_1_` is what makes the phone ask. On the MPP that
           is documented outright - `Voice_Mail_Enable_1_` "enables or disables
           the subscription to the voicemail server", and the MWI setting is
           only valid once the server is configured. On the older SPA9xx the
           vendor documents no subscribe switch at all and describes the lamp
           as "toggled by a message from the SIP proxy", so that half rests on
           field descriptions rather than a stated rule.

           The server is the person's own SIP domain, not the proxy: the
           subscription is stored under the host it names, and a subscription
           filed under the proxy's name would never match the mailbox we
           publish. The mailbox is the handset's LOGIN, because that is the
           address a handset's subscription is named by - measured on the live
           switch 9 Sep 2026.

           `Message_Waiting_1_` is deliberately absent. It is the lamp's own
           state, kept in long-term memory, so writing it on every resync would
           pin the light on for good. `CFWD_Notify_Serv_1_` is left off too: it
           makes the phone subscribe to missed-call-summary, which most
           switches answer with "489 Bad Event". */
        ["Mailbox_ID_1_", c.username],                          // SPA9xx only; MPP ignores it
        ["Voice_Mail_Server_1_", c.realm],
        ["Voice_Mail_Enable_1_", "Yes"],                        // MPP only; SPA9xx ignores it
        ["Voice_Mail_Number", VOICEMAIL_CODE],                  // what the Messages key dials
        ["Profile_Rule", ciscoProfileRule(c.prov_url, c.prov_user, c.prov_password)],
        ["Resync_On_Reset", "Yes"],
        ["Resync_Periodic", String(c.resync_minutes * 60)],
        ["Resync_Error_Retry_Delay", "300"],
        ["Primary_NTP_Server", "time.google.com"],
        ["Secondary_NTP_Server", "pool.ntp.org"],
    ];
    if (c.admin_password) rows.push(["Admin_Passwd", c.admin_password]);
    const body = rows.map(([k, v]) => `  <${k}>${xmlText(v)}</${k}>`).join("\n");
    return `<?xml version="1.0" encoding="UTF-8"?>\n<flat-profile>\n${body}\n</flat-profile>\n`;
}

/** Model-common Cisco file: only where to look for the phone's own file. */
export function buildCiscoCommon(prov_url: string, resync_minutes: number): string {
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n<flat-profile>\n' +
        `  <Profile_Rule>${xmlText(prov_url)}spa$MA.cfg</Profile_Rule>\n` +
        "  <Resync_On_Reset>Yes</Resync_On_Reset>\n" +
        `  <Resync_Periodic>${resync_minutes * 60}</Resync_Periodic>\n` +
        "</flat-profile>\n"
    );
}

/* ---------- Grandstream GRP / GXP: P-value XML ---------- */

/* 0 UDP, 1 TCP, 2 TLS/TCP (P130, SIP transport). */
const GRANDSTREAM_TRANSPORT: Record<SipTransport, string> = { udp: "0", tcp: "1", tls: "2" };

/** host/path form Grandstream wants for its config server path (no scheme). */
export function grandstreamServerPath(prov_url: string): string {
    return polyServerName(prov_url);
}

/** The whole configuration for one Grandstream handset. P-codes are the
 *  documented account-1 and provisioning values (GXP21xx / GRP26xx). */
export function buildGrandstreamConfig(c: PhoneConfigContext): string {
    const rows: Array<[string, unknown]> = [
        ["P271", "1"], // account 1 active
        ["P270", c.label || c.display_name || c.username], // account name
        ["P3", c.display_name || c.label || c.username], // display name
        ["P47", c.realm], // SIP server
        ["P48", `${c.proxy_host}:${c.port}`], // outbound proxy
        ["P35", c.username], // SIP user id
        ["P36", c.username], // authenticate id
        ["P34", c.password], // authenticate password
        ["P130", GRANDSTREAM_TRANSPORT[c.transport]], // SIP transport
        ["P183", c.transport === "tls" ? "2" : "0"], // SRTP mode: 2 = forced (see SRTP_OFFER_NOTE)
        ["P32", "5"], // register expiration, minutes
        ["P57", "0"], // preferred vocoder 1: PCMU
        ["P58", "8"], // preferred vocoder 2: PCMA
        ["P237", grandstreamServerPath(c.prov_url)], // config server path
        ["P212", "2"], // upgrade/config via: 2 = HTTPS
        ["P6767", "2"], // config upgrade via on GRP26xx: 2 = HTTPS
        ["P1360", c.prov_user], // HTTP/HTTPS user name for the config server
        ["P1361", c.prov_password], // HTTP/HTTPS password
        ["P194", "1"], // automatic upgrade: check for new config
        ["P193", String(c.resync_minutes)], // check interval, minutes
        /* The message waiting light. Grandstream ships this OFF on every model
           of both series - "when set to Yes, a SUBSCRIBE for Message Waiting
           Indication will be sent periodically... the default setting is No" -
           so without this the phone never asks and the lamp never lights. */
        ["P99", "1"], // SUBSCRIBE for MWI, account 1: 0 = no, 1 = yes
        ["P33", VOICEMAIL_CODE], // voicemail access number: what the Message key dials
        ["P30", "time.google.com"], // NTP server
    ];
    if (c.admin_password) rows.push(["P2", c.admin_password]); // admin password
    const body = rows.map(([k, v]) => `    <${k}>${xmlText(v)}</${k}>`).join("\n");
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n<gs_provision version="1">\n' +
        `  <mac>${normaliseMac(c.mac) ?? ""}</mac>\n  <config version="1">\n${body}\n  </config>\n</gs_provision>\n`
    );
}

/** Model-common Grandstream file: only where to look, nothing secret. */
export function buildGrandstreamCommon(prov_url: string, resync_minutes: number): string {
    return (
        '<?xml version="1.0" encoding="UTF-8"?>\n<gs_provision version="1">\n  <config version="1">\n' +
        `    <P237>${xmlText(grandstreamServerPath(prov_url))}</P237>\n    <P212>2</P212>\n    <P6767>2</P6767>\n` +
        `    <P194>1</P194>\n    <P193>${resync_minutes}</P193>\n  </config>\n</gs_provision>\n`
    );
}

/* ---------- Poly OBi Edition (VVX x50 OBi, OBi 1000/2000): ParameterList XML ---------- */

/** The address an OBi keeps for its checks, with its login inside the address:
 *  OBi firmware has no separate provisioning username field. `$MAC` is
 *  expanded by the phone. */
export function obiConfigUrl(prov_url: string, prov_user: string, prov_password: string): string {
    const m = String(prov_url ?? "").match(/^(https?:\/\/)(.*)$/i);
    const scheme = m ? m[1] : "https://";
    const rest = m ? m[2] : String(prov_url ?? "");
    return `${scheme}${encodeURIComponent(prov_user)}:${encodeURIComponent(prov_password)}@${rest}obi$MAC.xml`;
}

const OBI_TRANSPORT: Record<SipTransport, string> = { udp: "UDP", tcp: "TCP", tls: "TLS" };

export function buildObiConfig(c: PhoneConfigContext): string {
    const t = OBI_TRANSPORT[c.transport];
    const objects: Array<[string, Array<[string, unknown]>]> = [
        ["VoiceService.1.VoiceProfile.1.SIP.", [
            ["ProxyServer", c.realm],
            ["ProxyServerPort", c.port],
            ["ProxyServerTransport", t],
            ["RegistrarServer", c.realm],
            ["RegistrarServerPort", c.port],
            ["OutboundProxy", c.proxy_host],
            ["OutboundProxyPort", c.port],
            ["RegistrationPeriod", "300"],
            ["X_UserAgentPort", "5060"],
        ]],
        ["VoiceService.1.VoiceProfile.1.Line.1.", [
            ["Enable", "1"],
            ["DirectoryNumber", c.username],
            ["X_ServProvProfile", "A"],
        ]],
        ["VoiceService.1.VoiceProfile.1.Line.1.SIP.", [
            ["AuthUserName", c.username],
            ["AuthPassword", c.password],
            ["URI", c.username],
        ]],
        ["VoiceService.1.VoiceProfile.1.Line.1.CallingFeatures.", [
            ["CallerIDName", c.display_name || c.label || c.username],
        ]],
        ["X_DeviceManagement.ITSPProvisioning.", [
            ["Method", "Periodically"],
            ["Interval", String(c.resync_minutes * 60)],
            ["ConfigURL", obiConfigUrl(c.prov_url, c.prov_user, c.prov_password)],
        ]],
        ["VoiceService.1.X_StarCode.", []],
    ];
    if (c.admin_password) {
        objects.push(["X_DeviceManagement.WebServer.", [["AdminPassword", c.admin_password]]]);
    }
    const body = objects
        .filter(([, params]) => params.length)
        .map(([name, params]) => {
            const list = params.map(([k, v]) => `      <Param><Name>${xmlText(k)}</Name><Value>${xmlText(v)}</Value></Param>`).join("\n");
            return `  <Object>\n    <Name>${xmlText(name)}</Name>\n    <ParamList>\n${list}\n    </ParamList>\n  </Object>`;
        })
        .join("\n");
    return `<?xml version="1.0" encoding="UTF-8"?>\n<ParameterList>\n${body}\n</ParameterList>\n`;
}

/** Content type each maker expects. */
export function contentTypeFor(file: ProvisioningFile, vendor: string): string {
    if (file.kind === "poly-common" || file.kind === "poly-phone" || file.kind === "grandstream-common") return "application/xml; charset=utf-8";
    if (file.kind === "cisco-common") return "text/xml; charset=utf-8";
    if (file.kind === "mac-master" && vendor === "poly") return "application/xml; charset=utf-8";
    if (file.kind === "mac-master" && vendor === "cisco") return "text/xml; charset=utf-8";
    if (file.kind === "mac-master" && vendor === "grandstream") return "application/xml; charset=utf-8";
    if (file.kind === "mac-master" && vendor === "poly-obi") return "application/xml; charset=utf-8";
    return "text/plain; charset=utf-8";
}
